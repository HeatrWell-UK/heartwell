-- Run 19 fix (10 December 2026): the "not included" counts in admin_send_eligible
-- dropped orders that have nothing queued yet (their outbox id is null, and
-- "null = any(...)" is null). The function body is otherwise unchanged; v_ids is
-- coalesced once and the filter reads "outbox_id is null or not (outbox_id = any(v_ids))".
-- Applied to heartwell-prod as recorded; full text as applied below.
create or replace function private.admin_send_eligible(p_kind text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_refs jsonb;
  v_excluded jsonb;
  v_more integer;
  v_cap constant integer := 25;
begin
  perform public.require_admin();
  if p_kind not in ('purchase', 'delivered', 'ga4', 'all') then
    raise exception 'BAD_KIND' using errcode = 'check_violation';
  end if;

  with k as (
    select * from private.conversion_classify(now())
    where outbox_id is not null and class = 'eligible'
      and (p_kind = 'all'
        or (p_kind = 'purchase' and platform = 'meta' and event_name = 'Purchase')
        or (p_kind = 'delivered' and platform = 'meta' and event_name = 'OrderDelivered')
        or (p_kind = 'ga4' and platform = 'ga4'))
    order by expires_at
    limit v_cap
  ), locked as (
    -- Lock, then re-check the row is still held (a single Send or another press may have taken it).
    select c.id from public.conversion_outbox c join k on k.outbox_id = c.id
    where c.status = 'held'
    for update of c skip locked
  ), upd as (
    update public.conversion_outbox c
    set status = 'pending', send_after = now(), error = null
    from locked where c.id = locked.id and c.status = 'held'
    returning c.id
  )
  select array_agg(upd.id) into v_ids from upd;
  v_ids := v_ids;

  select coalesce(jsonb_agg(jsonb_build_object('ref', o.reference, 'event', c.platform || ':' || c.event_name) order by o.reference), '[]'::jsonb)
  into v_refs
  from public.conversion_outbox c join public.orders o on o.id = c.order_id
  where c.id = any(v_ids);

  select coalesce(jsonb_object_agg(class, n), '{}'::jsonb) into v_excluded
  from (
    select class, count(*) n from private.conversion_classify(now())
    where class in ('needs_verification', 'consent_missing', 'expired', 'on_hold', 'failed', 'in_progress', 'not_ready')
      and (p_kind = 'all'
        or (p_kind = 'purchase' and platform = 'meta' and event_name = 'Purchase')
        or (p_kind = 'delivered' and platform = 'meta' and event_name = 'OrderDelivered')
        or (p_kind = 'ga4' and platform = 'ga4'))
      and (outbox_id is null or not (outbox_id = any(v_ids)))
    group by class
  ) x;

  select count(*) into v_more from private.conversion_classify(now())
  where class = 'eligible' and outbox_id is not null
    and (p_kind = 'all'
      or (p_kind = 'purchase' and platform = 'meta' and event_name = 'Purchase')
      or (p_kind = 'delivered' and platform = 'meta' and event_name = 'OrderDelivered')
      or (p_kind = 'ga4' and platform = 'ga4'));

  insert into public.conversion_dispatch_log (actor, kind, queued, queued_refs, excluded)
  values (auth.uid(), p_kind, coalesce(array_length(v_ids, 1), 0), v_refs, v_excluded);
  delete from public.conversion_dispatch_log where at < now() - interval '400 days';

  if coalesce(array_length(v_ids, 1), 0) > 0 then
    perform private.start_site_job('conversions');
  end if;
  return jsonb_build_object('queued', v_refs, 'excluded', v_excluded, 'still_eligible', v_more);
end;
$$;

revoke all on function private.admin_send_eligible(text) from public, anon, authenticated;
grant execute on function private.admin_send_eligible(text) to authenticated;
