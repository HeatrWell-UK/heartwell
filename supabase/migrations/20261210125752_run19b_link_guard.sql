-- Run 19B patch: an order with an enquiry already linked is refused clearly; unlink frees the enquiry.
create or replace function private.link_order_visit(p_order_id uuid, p_reference text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_ref text := nullif(upper(btrim(coalesce(p_reference, ''))), '');
  v_order public.orders%rowtype;
  v_enquiry public.whatsapp_enquiries%rowtype;
  v_arrival uuid;
  v_attr jsonb := '{}'::jsonb;
begin
  perform public.require_admin();

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if v_order.source not in ('whatsapp', 'phone') then
    raise exception 'NOT_MANUAL' using errcode = 'check_violation';
  end if;
  if exists (
    select 1 from public.conversion_outbox
    where order_id = p_order_id and platform = 'meta' and event_name = 'Purchase' and status in ('sending', 'sent')
  ) then
    raise exception 'PURCHASE_SENT' using errcode = 'check_violation';
  end if;

  if v_ref is null then
    -- Unlink: the order's enquiry becomes free again (the note below records it).
    update public.whatsapp_enquiries set converted_order_id = null, converted_at = null where converted_order_id = p_order_id;
  elsif v_ref ~ '^HW-V-[0-9]{6}-[A-Z0-9]{6}$' then
    select arrival_id into v_arrival from public.attribution_sessions where reference = v_ref;
    if not found then
      raise exception 'UNKNOWN_VISIT' using errcode = 'no_data_found';
    end if;
    v_attr := coalesce(private.visit_attribution(v_arrival), '{}'::jsonb);
  elsif v_ref ~ '^HW-WA-[0-9]{6}-[A-Z0-9]{6}$' then
    select * into v_enquiry from public.whatsapp_enquiries where reference = v_ref for update;
    if not found then
      raise exception 'UNKNOWN_VISIT' using errcode = 'no_data_found';
    end if;
    if v_enquiry.converted_order_id is not null and v_enquiry.converted_order_id <> p_order_id then
      raise exception 'ENQUIRY_TAKEN' using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.whatsapp_enquiries where converted_order_id = p_order_id and id <> v_enquiry.id) then
      raise exception 'ORDER_HAS_ENQUIRY' using errcode = 'check_violation';
    end if;
    if v_enquiry.arrival_id is not null then
      v_attr := coalesce(private.visit_attribution(v_enquiry.arrival_id), '{}'::jsonb);
    end if;
  else
    raise exception 'BAD_VISIT_REFERENCE' using errcode = 'check_violation';
  end if;

  update public.orders
  set visitor_id = coalesce(v_enquiry.visitor_id, public.try_uuid(v_attr->>'visitor_id')),
      session_id = coalesce(v_enquiry.session_id, public.try_uuid(v_attr->>'session_id')),
      arrival_id = coalesce(v_enquiry.arrival_id, public.try_uuid(v_attr->>'arrival_id')),
      gclid = coalesce(v_enquiry.gclid, v_attr->>'gclid'),
      gbraid = coalesce(v_enquiry.gbraid, v_attr->>'gbraid'),
      wbraid = coalesce(v_enquiry.wbraid, v_attr->>'wbraid'),
      fbclid = coalesce(v_enquiry.fbclid, v_attr->>'fbclid'),
      utm_source = coalesce(v_enquiry.utm_source, v_attr->>'utm_source'),
      utm_medium = coalesce(v_enquiry.utm_medium, v_attr->>'utm_medium'),
      utm_campaign = coalesce(v_enquiry.utm_campaign, v_attr->>'utm_campaign'),
      utm_content = coalesce(v_enquiry.utm_content, v_attr->>'utm_content'),
      utm_term = coalesce(v_enquiry.utm_term, v_attr->>'utm_term'),
      ga_client_id = null,
      meta_fbp = coalesce(v_enquiry.meta_fbp, v_attr->>'meta_fbp'),
      meta_fbc = coalesce(v_enquiry.meta_fbc, v_attr->>'meta_fbc'),
      whatsapp_reference = case when v_enquiry.id is not null then v_enquiry.reference else whatsapp_reference end
  where id = p_order_id;

  if v_enquiry.id is not null and v_enquiry.converted_order_id is null then
    update public.whatsapp_enquiries
    set converted_order_id = p_order_id, converted_at = now()
    where id = v_enquiry.id;
  end if;

  insert into public.order_events (order_id, kind, actor, note)
  values (p_order_id, 'note', auth.uid(),
          case when v_ref is null then 'Website visit unlinked'
               else 'Website visit linked: ' || coalesce(v_attr->>'reference', v_ref)
                    || case when coalesce((v_attr->>'from_ad')::boolean, false) then ' (from an ad)' else '' end
          end);

  return jsonb_build_object('reference', v_attr->>'reference', 'from_ad', coalesce((v_attr->>'from_ad')::boolean, false));
end;
$$;
