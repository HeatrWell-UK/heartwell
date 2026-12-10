-- Run 19B: expected-event ledger, exact-ID sending, audited source links.
--
-- 1. conversion_classify becomes a ledger of the events each real order SHOULD
--    have (Meta Purchase, GA4 purchase, Meta OrderDelivered once delivered),
--    with or without a queue row, so no order drops out of the count.
-- 2. admin_send_selected queues only the exact outbox ids staff approved,
--    re-checking each one; admin_send_eligible (send-by-kind) is withdrawn.
-- 3. admin_requeue_missing recreates a missing queue row with the order's
--    original event id; the event time still comes from the order.
-- 4. processing/shipped count as confirmed for conversions.
-- 5. WhatsApp first-contact candidates (+/- 5 minutes), an audited link that
--    refuses another order's enquiry, and a staff-confirmed link to an order's
--    own consented visit when the visit has no timed touch (HW-100150 case).
-- Nothing here sends anything or changes an event time.

-- ── Audit table for source links ───────────────────────────────────────────
create table if not exists public.order_source_links (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  kind text not null check (kind in ('whatsapp', 'own_visit', 'requeue')),
  target_reference text,
  method text not null check (method in ('exact_reference', 'first_contact_window', 'staff_confirmed_visit', 'missing_queue')),
  confidence text not null check (confidence in ('exact', 'staff_confirmed_candidate', 'staff_confirmed')),
  first_contact_at timestamptz,
  actor uuid,
  created_at timestamptz not null default now(),
  old_values jsonb not null default '{}'::jsonb,
  new_values jsonb not null default '{}'::jsonb
);
create index if not exists order_source_links_order on public.order_source_links (order_id, created_at desc);
alter table public.order_source_links enable row level security;
revoke all on public.order_source_links from anon, authenticated;

-- One enquiry, one order.
create unique index if not exists whatsapp_enquiries_one_order
  on public.whatsapp_enquiries (converted_order_id) where converted_order_id is not null;

-- ── Ledger ─────────────────────────────────────────────────────────────────
create or replace function private.conversion_classify(p_now timestamptz default now())
returns table(outbox_id uuid, order_id uuid, reference text, platform text, event_name text, row_status text, class text, reason text, expires_at timestamptz, total numeric)
language sql stable security definer set search_path = ''
as $$
  with expected as (
    select o.*, e.platform, e.event_name
    from public.orders o
    cross join (values ('meta', 'Purchase'), ('ga4', 'purchase'), ('meta', 'OrderDelivered')) e(platform, event_name)
    where not o.is_test
      and (e.event_name <> 'OrderDelivered' or o.status = 'delivered'
           or exists (select 1 from public.conversion_outbox x where x.order_id = o.id and x.event_name = 'OrderDelivered'))
  ), base as (
    select e.id order_id, e.reference, e.platform, e.event_name, e.status ostatus, e.source,
      e.held_at, e.staff_verified_at, e.tracking_consent, e.ga_client_id, e.total_amount total,
      c.id outbox_id, coalesce(c.status, 'none') row_status, c.skip_reason, c.response, c.note,
      e.status in ('confirmed', 'processing', 'shipped', 'delivered') confirmed_like,
      case
        when e.platform = 'ga4' then e.confirmed_at + interval '71 hours'
        when e.event_name = 'OrderDelivered' then e.delivered_at + interval '7 days' - interval '1 minute'
        else e.confirmed_at + interval '7 days' - interval '1 minute'
      end expires_at
    from expected e
    left join public.conversion_outbox c on c.order_id = e.id and c.platform = e.platform and c.event_name = e.event_name
  )
  select b.outbox_id, b.order_id, b.reference, b.platform, b.event_name, b.row_status, x.class, x.reason, b.expires_at, b.total
  from base b
  cross join lateral (
    select
      case
        when b.row_status = 'sent' and b.platform = 'meta' and coalesce((b.response->>'events_received')::int, 0) >= 1 then 'accepted'
        when b.row_status = 'sent' then 'sent'
        when b.row_status in ('pending', 'sending') then 'in_progress'
        when b.row_status = 'skipped' and (b.skip_reason ilike '%cancel%') then 'cancelled'
        when b.row_status = 'skipped' and b.skip_reason ilike '%consent%' then 'consent_missing'
        when b.row_status = 'skipped' and (b.skip_reason ilike '%days old%' or b.skip_reason ilike '%hours old%' or b.skip_reason ilike '%72 hours%') then 'expired'
        when b.row_status = 'skipped' then 'skipped'
        when b.ostatus = 'cancelled' then 'cancelled'
        when b.event_name = 'OrderDelivered' and b.ostatus <> 'delivered' then 'not_yet'
        when not b.confirmed_like then 'not_yet'
        when b.held_at is not null then 'on_hold'
        when b.platform = 'meta' and b.tracking_consent is distinct from 'granted' then 'consent_missing'
        when b.platform = 'ga4' and (b.ga_client_id is null or b.source <> 'website') then 'consent_missing'
        when b.expires_at is null or b.expires_at - interval '5 minutes' <= p_now then 'expired'
        when b.event_name in ('Purchase', 'purchase') and b.staff_verified_at is null then 'needs_verification'
        when b.row_status = 'failed' then 'failed'
        when b.row_status = 'held' then 'eligible'
        when b.row_status = 'none' then 'missing_queue'
        else 'skipped'
      end class,
      case
        when b.row_status = 'sent' and b.platform = 'meta' and coalesce((b.response->>'events_received')::int, 0) >= 1
          then 'Meta confirmed receipt (events_received ' || (b.response->>'events_received') || ')'
            || case when b.note = 'sent_then_cancelled' then '; order later cancelled' when b.note = 'sent_then_held' then '; order later put on hold' else '' end
        when b.row_status = 'sent' and b.platform = 'meta' then 'sent, but Meta''s reply did not confirm receipt'
        when b.row_status = 'sent' then 'sent to GA4 (GA4 gives no per-event receipt)'
            || case when b.note = 'sent_then_cancelled' then '; order later cancelled' else '' end
        when b.row_status in ('pending', 'sending') then 'queued; not accepted yet'
        when b.row_status = 'skipped' then coalesce(b.skip_reason, 'skipped')
        when b.ostatus = 'cancelled' then 'order cancelled'
        when b.event_name = 'OrderDelivered' and b.ostatus <> 'delivered' then 'not delivered yet'
        when not b.confirmed_like then 'waiting for the order to be confirmed'
        when b.held_at is not null then 'order on hold'
        when b.platform = 'meta' and b.tracking_consent = 'denied' then 'customer chose essential cookies only'
        when b.platform = 'meta' and b.tracking_consent is distinct from 'granted' then 'no cookie choice recorded at checkout'
        when b.platform = 'ga4' and b.source <> 'website' then 'manual order: no Analytics consent recorded'
        when b.platform = 'ga4' and b.ga_client_id is null then 'no Analytics consent recorded at checkout'
        when b.expires_at is null or b.expires_at - interval '5 minutes' <= p_now then
          case when b.event_name in ('Purchase', 'purchase') and b.staff_verified_at is null then 'not verified before the window closed; ' else '' end
          || case when b.platform = 'ga4' then 'past the 71-hour safety cutoff (GA4 re-dates events over 72 hours)' else 'over 7 days old for Meta' end
        when b.event_name in ('Purchase', 'purchase') and b.staff_verified_at is null then 'needs staff verification'
        when b.row_status = 'failed' then 'last attempt failed; retries on its own'
        when b.row_status = 'held' then 'ready'
        when b.row_status = 'none' then 'should be queued but no queue row exists'
        else coalesce(b.skip_reason, b.row_status)
      end reason
  ) x
$$;

-- ── Exact-ID sending ───────────────────────────────────────────────────────
create or replace function private.admin_send_selected(p_kind text, p_ids uuid[])
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_ids uuid[] := coalesce((select array_agg(distinct i) from unnest(p_ids) i where i is not null), '{}');
  v_queued uuid[] := '{}';
  v_refused jsonb := '[]'::jsonb;
  v_refs jsonb;
  r record;
  v_id uuid;
  v_remaining integer;
begin
  perform public.require_admin();
  if p_kind not in ('purchase', 'delivered', 'ga4', 'all') then
    raise exception 'BAD_KIND' using errcode = 'check_violation';
  end if;
  if cardinality(v_ids) = 0 or cardinality(v_ids) > 25 then
    raise exception 'BAD_SELECTION' using errcode = 'check_violation';
  end if;

  for r in
    select i.id, k.reference, k.platform, k.event_name, k.class, k.reason
    from unnest(v_ids) i(id)
    left join private.conversion_classify(now()) k on k.outbox_id = i.id
  loop
    if r.class is null then
      v_refused := v_refused || jsonb_build_object('id', r.id, 'reason', 'not found');
    elsif not (p_kind = 'all'
        or (p_kind = 'purchase' and r.platform = 'meta' and r.event_name = 'Purchase')
        or (p_kind = 'delivered' and r.platform = 'meta' and r.event_name = 'OrderDelivered')
        or (p_kind = 'ga4' and r.platform = 'ga4')) then
      v_refused := v_refused || jsonb_build_object('id', r.id, 'ref', r.reference, 'reason', 'not in this group');
    elsif r.class <> 'eligible' then
      v_refused := v_refused || jsonb_build_object('id', r.id, 'ref', r.reference, 'event', r.platform || ':' || r.event_name, 'reason', r.reason);
    else
      select c.id into v_id from public.conversion_outbox c where c.id = r.id and c.status = 'held' for update skip locked;
      if v_id is null then
        v_refused := v_refused || jsonb_build_object('id', r.id, 'ref', r.reference, 'reason', 'already being sent');
      else
        update public.conversion_outbox set status = 'pending', send_after = now(), error = null where id = v_id;
        v_queued := v_queued || v_id;
      end if;
      v_id := null;
    end if;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'ref', o.reference, 'event', c.platform || ':' || c.event_name) order by o.reference), '[]'::jsonb)
  into v_refs
  from public.conversion_outbox c join public.orders o on o.id = c.order_id
  where c.id = any(v_queued);

  select count(*) into v_remaining from private.conversion_classify(now())
  where class = 'eligible' and outbox_id is not null and not (outbox_id = any(v_queued))
    and (p_kind = 'all'
      or (p_kind = 'purchase' and platform = 'meta' and event_name = 'Purchase')
      or (p_kind = 'delivered' and platform = 'meta' and event_name = 'OrderDelivered')
      or (p_kind = 'ga4' and platform = 'ga4'));

  insert into public.conversion_dispatch_log (actor, kind, queued, queued_refs, excluded)
  values (auth.uid(), p_kind, cardinality(v_queued), v_refs,
          jsonb_build_object('requested', cardinality(v_ids), 'refused', v_refused));
  delete from public.conversion_dispatch_log where at < now() - interval '400 days';

  if cardinality(v_queued) > 0 then
    perform private.start_site_job('conversions');
  end if;
  return jsonb_build_object('queued', v_refs, 'refused', v_refused, 'remaining', v_remaining, 'requested', cardinality(v_ids));
end;
$$;

create or replace function public.admin_send_selected(p_kind text, p_ids uuid[])
returns jsonb language sql set search_path = ''
as $$ select private.admin_send_selected(p_kind, p_ids) $$;
revoke all on function public.admin_send_selected(text, uuid[]) from public, anon;
grant execute on function public.admin_send_selected(text, uuid[]) to authenticated;
revoke all on function private.admin_send_selected(text, uuid[]) from public, anon, authenticated;

-- Send-by-kind could include events nobody looked at: withdrawn.
drop function if exists public.admin_send_eligible(text);
revoke all on function private.admin_send_eligible(text) from public, anon, authenticated;

-- ── Recreate a missing queue row (original event id, held for staff) ──────
create or replace function private.admin_requeue_missing(p_order_id uuid, p_platform text, p_event text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  k record;
  o public.orders%rowtype;
  v_event_id text;
  v_id uuid;
begin
  perform public.require_admin();
  select * into k from private.conversion_classify(now()) c
  where c.order_id = p_order_id and c.platform = p_platform and c.event_name = p_event;
  if not found or k.class <> 'missing_queue' then
    raise exception 'NOT_MISSING' using errcode = 'check_violation';
  end if;
  select * into o from public.orders where id = p_order_id;
  if o.purchase_event_id is null then
    raise exception 'NO_EVENT_ID' using errcode = 'check_violation';
  end if;
  v_event_id := case when p_event = 'OrderDelivered' then 'delivered-' else '' end || o.purchase_event_id::text;
  insert into public.conversion_outbox (order_id, platform, event_name, event_id, status, send_after)
  values (p_order_id, p_platform, p_event, v_event_id, 'held', now())
  on conflict (order_id, platform, event_name) do nothing
  returning id into v_id;
  if v_id is null then
    raise exception 'ALREADY_QUEUED' using errcode = 'check_violation';
  end if;
  insert into public.order_source_links (order_id, kind, target_reference, method, confidence, actor, new_values)
  values (p_order_id, 'requeue', p_platform || ':' || p_event, 'missing_queue', 'staff_confirmed', auth.uid(),
          jsonb_build_object('outbox_id', v_id, 'event_id', v_event_id, 'status', 'held'));
  return jsonb_build_object('outbox_id', v_id, 'event_id', v_event_id);
end;
$$;
create or replace function public.admin_requeue_missing(p_order_id uuid, p_platform text, p_event text)
returns jsonb language sql set search_path = ''
as $$ select private.admin_requeue_missing(p_order_id, p_platform, p_event) $$;
revoke all on function public.admin_requeue_missing(uuid, text, text) from public, anon;
grant execute on function public.admin_requeue_missing(uuid, text, text) to authenticated;
revoke all on function private.admin_requeue_missing(uuid, text, text) from public, anon, authenticated;

-- ── processing / shipped are past confirmation ─────────────────────────────
create or replace function private.enqueue_conversions()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  s public.shop_settings%rowtype;
  v_verified_now boolean;
begin
  select * into s from public.shop_settings where id;

  v_verified_now := new.staff_verified_at is not null
    and new.status in ('confirmed', 'processing', 'shipped', 'delivered')
    and (old.staff_verified_at is null or old.status not in ('confirmed', 'processing', 'shipped', 'delivered'));

  if v_verified_now then
    insert into public.conversion_outbox (order_id, platform, event_name, event_id, status, send_after)
    select new.id, v.platform, v.event_name, new.purchase_event_id::text,
      case when s.purchase_mode = 'manual' and not new.is_test then 'held' else 'pending' end,
      now() + make_interval(mins => case when new.is_test then 0 else s.purchase_hold_minutes end)
    from (values ('meta', 'Purchase'), ('ga4', 'purchase')) as v(platform, event_name)
    on conflict (order_id, platform, event_name) do nothing;
  end if;

  if new.status = 'delivered' and old.status is distinct from 'delivered' then
    insert into public.conversion_outbox (order_id, platform, event_name, event_id, status, send_after)
    values (new.id, 'meta', 'OrderDelivered', 'delivered-' || new.purchase_event_id::text, 'pending', now())
    on conflict (order_id, platform, event_name) do nothing;
  elsif new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update public.conversion_outbox
    set status = 'skipped', skip_reason = 'order cancelled', lease_until = null
    where order_id = new.id and status in ('pending', 'held', 'failed');
    update public.conversion_outbox
    set note = 'sent_then_cancelled', noted_at = now()
    where order_id = new.id and status = 'sent' and event_name in ('Purchase', 'purchase');
  elsif new.held_at is not null and old.held_at is null then
    update public.conversion_outbox
    set note = 'sent_then_held', noted_at = now()
    where order_id = new.id and status = 'sent' and note is null and event_name in ('Purchase', 'purchase');
  end if;
  return null;
end;
$$;

create or replace function private.admin_outbox_action(p_id uuid, p_action text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.conversion_outbox%rowtype;
  v_class text;
begin
  perform public.require_admin();
  select * into v_row from public.conversion_outbox where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if p_action = 'send_now' then
    if v_row.status not in ('pending', 'held', 'failed') then
      raise exception 'NOT_WAITING' using errcode = 'check_violation';
    end if;
    -- The single Send button follows the same ledger rules as the batch.
    select class into v_class from private.conversion_classify(now()) where outbox_id = p_id;
    if coalesce(v_class, 'unknown') not in ('eligible', 'failed', 'in_progress') then
      raise exception 'NOT_ELIGIBLE: %', coalesce(v_class, 'unknown') using errcode = 'check_violation';
    end if;
    update public.conversion_outbox
    set status = 'pending', send_after = now(), attempts = least(attempts, 5), error = null
    where id = p_id;
    perform private.start_site_job('conversions');
  elsif p_action = 'hold' then
    if v_row.status <> 'pending' then
      raise exception 'NOT_WAITING' using errcode = 'check_violation';
    end if;
    update public.conversion_outbox set status = 'held' where id = p_id;
  elsif p_action = 'skip' then
    if v_row.status not in ('pending', 'held', 'failed') then
      raise exception 'NOT_WAITING' using errcode = 'check_violation';
    end if;
    update public.conversion_outbox set status = 'skipped', skip_reason = 'skipped by staff', lease_until = null where id = p_id;
  else
    raise exception 'BAD_ACTION' using errcode = 'check_violation';
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- ── WhatsApp: candidates around the supervisor's first-contact time ───────
create or replace function private.whatsapp_candidates(p_order_id uuid, p_input jsonb)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_zone text := case when p_input->>'zone' = 'pk' then 'Asia/Karachi' else 'Europe/London' end;
  v_at timestamptz;
  v_rows jsonb;
begin
  perform public.require_admin();
  if not exists (select 1 from public.orders where id = p_order_id) then
    raise exception 'NOT_FOUND' using errcode = 'no_data_found';
  end if;
  begin
    v_at := ((p_input->>'date') || ' ' || (p_input->>'time'))::timestamp at time zone v_zone;
  exception when others then
    raise exception 'BAD_TIME' using errcode = 'check_violation';
  end;
  if v_at is null then
    raise exception 'BAD_TIME' using errcode = 'check_violation';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'reference', e.reference,
      'created_at', e.created_at,
      'seconds_from_contact', round(extract(epoch from e.created_at - v_at)),
      'product_name', e.product_name,
      'page_context', e.page_context,
      'product_match', exists (select 1 from public.order_items i where i.order_id = p_order_id and i.product_id = e.product_id),
      'taken_by_other', e.converted_order_id is not null and e.converted_order_id <> p_order_id,
      'linked_here', e.converted_order_id = p_order_id,
      'has_consented_visit', e.arrival_id is not null
    ) order by abs(extract(epoch from e.created_at - v_at))), '[]'::jsonb)
  into v_rows
  from public.whatsapp_enquiries e
  where not e.is_test and e.created_at between v_at - interval '5 minutes' and v_at + interval '5 minutes';

  return jsonb_build_object('first_contact_at', v_at, 'zone', v_zone, 'candidates', v_rows);
end;
$$;
create or replace function public.whatsapp_candidates(p_order_id uuid, p_input jsonb)
returns jsonb language sql stable set search_path = ''
as $$ select private.whatsapp_candidates(p_order_id, p_input) $$;
revoke all on function public.whatsapp_candidates(uuid, jsonb) from public, anon;
grant execute on function public.whatsapp_candidates(uuid, jsonb) to authenticated;
revoke all on function private.whatsapp_candidates(uuid, jsonb) from public, anon, authenticated;

-- ── Visit / enquiry link: refuse another order's enquiry; never copy the
--    Analytics client id (it was stored under advertising consent only). ───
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
    null;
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

create or replace function private.link_whatsapp_enquiry(p_order_id uuid, p_reference text, p_method text, p_first_contact_at timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_ref text := upper(btrim(coalesce(p_reference, '')));
  e public.whatsapp_enquiries%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_result jsonb;
begin
  perform public.require_admin();
  if p_method not in ('exact_reference', 'first_contact_window') then
    raise exception 'BAD_METHOD' using errcode = 'check_violation';
  end if;
  select * into e from public.whatsapp_enquiries where reference = v_ref;
  if not found or e.is_test then
    raise exception 'UNKNOWN_VISIT' using errcode = 'no_data_found';
  end if;
  if p_method = 'first_contact_window' and (p_first_contact_at is null
      or e.created_at not between p_first_contact_at - interval '5 minutes' and p_first_contact_at + interval '5 minutes') then
    raise exception 'OUTSIDE_WINDOW' using errcode = 'check_violation';
  end if;

  select jsonb_build_object('whatsapp_reference', o.whatsapp_reference, 'arrival_id', o.arrival_id, 'utm_source', o.utm_source,
    'utm_medium', o.utm_medium, 'utm_campaign', o.utm_campaign, 'utm_content', o.utm_content, 'fbclid_present', o.fbclid is not null,
    'source', o.source)
  into v_before from public.orders o where o.id = p_order_id;

  v_result := private.link_order_visit(p_order_id, v_ref);

  select jsonb_build_object('whatsapp_reference', o.whatsapp_reference, 'arrival_id', o.arrival_id, 'utm_source', o.utm_source,
    'utm_medium', o.utm_medium, 'utm_campaign', o.utm_campaign, 'utm_content', o.utm_content, 'fbclid_present', o.fbclid is not null,
    'source', o.source)
  into v_after from public.orders o where o.id = p_order_id;

  insert into public.order_source_links (order_id, kind, target_reference, method, confidence, first_contact_at, actor, old_values, new_values)
  values (p_order_id, 'whatsapp', v_ref, p_method,
          case when p_method = 'exact_reference' then 'exact' else 'staff_confirmed_candidate' end,
          p_first_contact_at, auth.uid(), v_before, v_after);
  return v_result || jsonb_build_object('method', p_method);
end;
$$;
create or replace function public.link_whatsapp_enquiry(p_order_id uuid, p_reference text, p_method text, p_first_contact_at timestamptz default null)
returns jsonb language sql set search_path = ''
as $$ select private.link_whatsapp_enquiry(p_order_id, p_reference, p_method, p_first_contact_at) $$;
revoke all on function public.link_whatsapp_enquiry(uuid, text, text, timestamptz) from public, anon;
grant execute on function public.link_whatsapp_enquiry(uuid, text, text, timestamptz) to authenticated;
revoke all on function private.link_whatsapp_enquiry(uuid, text, text, timestamptz) from public, anon, authenticated;

-- ── Staff-confirmed link to the order's OWN consented visit ────────────────
-- For a visit that has ad evidence but no timed touch (last_touch_at is null).
-- Timing evidence instead: the visit started before the order, within 24 hours.
-- Fills only empty utm_* fields from that visit; never copies click ids and
-- never touches the conversion queue.
create or replace function private.own_visit_check(p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  o public.orders%rowtype;
  a public.attribution_sessions%rowtype;
begin
  perform public.require_admin();
  select * into o from public.orders where id = p_order_id;
  if not found then return jsonb_build_object('eligible', false, 'reason', 'no order'); end if;
  if o.tracking_consent is distinct from 'granted' then return jsonb_build_object('eligible', false, 'reason', 'no advertising consent on this order'); end if;
  if o.visitor_id is null or o.session_id is null or o.arrival_id is null then return jsonb_build_object('eligible', false, 'reason', 'no visit on this order'); end if;
  select * into a from public.attribution_sessions where visitor_id = o.visitor_id and session_id = o.session_id and arrival_id = o.arrival_id;
  if not found then return jsonb_build_object('eligible', false, 'reason', 'visit not found'); end if;
  if a.last_touch_at is not null then return jsonb_build_object('eligible', false, 'reason', 'visit has a timed touch: the automatic rule applies'); end if;
  if o.attribution_enriched_at is not null then return jsonb_build_object('eligible', false, 'reason', 'already linked'); end if;
  if a.created_at > o.created_at or a.created_at < o.created_at - interval '24 hours' then
    return jsonb_build_object('eligible', false, 'reason', 'visit did not start in the 24 hours before the order');
  end if;
  if coalesce(a.last_touch_source, a.first_touch_source) is null then return jsonb_build_object('eligible', false, 'reason', 'visit has no source to link'); end if;
  return jsonb_build_object('eligible', true, 'visit', jsonb_build_object(
    'reference', a.reference, 'started_at', a.created_at, 'order_at', o.created_at,
    'source', coalesce(a.last_touch_source, a.first_touch_source), 'medium', coalesce(a.last_touch_medium, a.first_touch_medium),
    'campaign', coalesce(a.last_touch_campaign, a.first_touch_campaign), 'content', coalesce(a.last_touch_content, a.first_touch_content),
    'meta_ad_id', a.meta_ad_id));
end;
$$;

create or replace function private.confirm_own_visit(p_order_id uuid, p_note text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_check jsonb;
  v jsonb;
  v_before jsonb;
  v_after jsonb;
  v_note text := public.clean_text(p_note, 300);
begin
  perform public.require_admin();
  if v_note is null then
    raise exception 'NOTE_REQUIRED' using errcode = 'check_violation';
  end if;
  perform 1 from public.orders where id = p_order_id for update;
  v_check := private.own_visit_check(p_order_id);
  if not coalesce((v_check->>'eligible')::boolean, false) then
    raise exception 'NOT_ELIGIBLE: %', v_check->>'reason' using errcode = 'check_violation';
  end if;
  v := v_check->'visit';
  select jsonb_build_object('utm_source', utm_source, 'utm_medium', utm_medium, 'utm_campaign', utm_campaign, 'utm_content', utm_content, 'attribution_enriched_at', attribution_enriched_at)
  into v_before from public.orders where id = p_order_id;

  update public.orders set
    utm_source = coalesce(utm_source, v->>'source'),
    utm_medium = coalesce(utm_medium, v->>'medium'),
    utm_campaign = coalesce(utm_campaign, v->>'campaign'),
    utm_content = coalesce(utm_content, v->>'content'),
    attribution_enriched_at = now()
  where id = p_order_id;

  select jsonb_build_object('utm_source', utm_source, 'utm_medium', utm_medium, 'utm_campaign', utm_campaign, 'utm_content', utm_content, 'attribution_enriched_at', attribution_enriched_at)
  into v_after from public.orders where id = p_order_id;

  insert into public.order_source_links (order_id, kind, target_reference, method, confidence, actor, old_values, new_values)
  values (p_order_id, 'own_visit', v->>'reference', 'staff_confirmed_visit', 'staff_confirmed', auth.uid(), v_before, v_after || jsonb_build_object('note', v_note));
  insert into public.order_events (order_id, kind, actor, note)
  values (p_order_id, 'note', auth.uid(), 'Own visit confirmed by staff: ' || (v->>'reference') || ' (' || coalesce(v->>'content', v->>'source') || '). ' || v_note);
  return jsonb_build_object('ok', true, 'visit', v);
end;
$$;

create or replace function public.own_visit_check(p_order_id uuid)
returns jsonb language sql stable set search_path = ''
as $$ select private.own_visit_check(p_order_id) $$;
create or replace function public.confirm_own_visit(p_order_id uuid, p_note text)
returns jsonb language sql set search_path = ''
as $$ select private.confirm_own_visit(p_order_id, p_note) $$;
revoke all on function public.own_visit_check(uuid) from public, anon;
revoke all on function public.confirm_own_visit(uuid, text) from public, anon;
grant execute on function public.own_visit_check(uuid) to authenticated;
grant execute on function public.confirm_own_visit(uuid, text) to authenticated;
revoke all on function private.own_visit_check(uuid) from public, anon, authenticated;
revoke all on function private.confirm_own_visit(uuid, text) from public, anon, authenticated;

-- Audit trail read for the order page.
create or replace function public.order_source_log(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('at', created_at, 'kind', kind, 'reference', target_reference, 'method', method,
    'confidence', confidence, 'first_contact_at', first_contact_at, 'old', old_values, 'new', new_values) order by created_at desc)
    from public.order_source_links where order_id = p_order_id), '[]'::jsonb);
end;
$$;
revoke all on function public.order_source_log(uuid) from public, anon;
grant execute on function public.order_source_log(uuid) to authenticated;
