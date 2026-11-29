-- Run 6 recovery (owner-approved scope, 29 November 2026). Additive and
-- backward compatible: the running site keeps working before and after.
--
-- 1. Seasonal offer renewal. Owner: a returning visitor whose 14-day window
--    has ended gets ONE new window on their next visit, capped at the season's
--    end, until the season is over. Never during a live window, never on a
--    reload, never for a revoked window, never in bulk: only when that visitor
--    comes back (the browser asks /api/season). The ended window is archived
--    (no token) with reason 'renewal'.
-- 2. public.price_reference_slugs(): which products' list price is a genuine
--    earlier selling price, so it may be shown struck through beside the
--    season's price. Evidence: product_price_log. A product qualifies only if
--    its current price was already in force, unchanged, for at least 28 days
--    before the season started (24 Nov 2026). Prices raised during or just
--    before the season (76 products on 27 Nov 2026) don't: the site labels
--    their price "list price" instead of implying a past selling price.
-- 3. attribution_sessions.last_touch_at: when ad evidence (campaign tags,
--    fbclid, Meta IDs) was last recorded for an arrival, stamped by the
--    database. Lets an order be enriched ONLY from same-arrival evidence that
--    provably existed before the order, and lets staff see evidence that came
--    after it.
-- 4. public.enrich_order_attribution(order): fills only EMPTY campaign fields
--    and fbclid on an order with granted consent, from the same visitor,
--    session and arrival, when that evidence was stamped before the order was
--    created. Evidence stamped after the order is reported, never written.

-- 1 ------------------------------------------------------------------------------------

alter table private.offer_entitlement_history
  add column reason text not null default 'generation' check (reason in ('generation', 'renewal'));
comment on column private.offer_entitlement_history.reason is 'generation: replaced by a new season generation; renewal: an ended window renewed on a return visit (Run 6).';

create or replace function private.issue_seasonal_offer(p_visitor_id uuid, p_token uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.shop_settings%rowtype;
  v_now timestamptz := now();
  v_row public.offer_entitlements%rowtype;
  v_found boolean := false;
  v_expires timestamptz;
  v_reason text := 'generation';
begin
  if p_visitor_id is null then
    raise exception 'VISITOR_REQUIRED' using errcode = 'check_violation';
  end if;
  select * into s from public.shop_settings where id;
  if not (s.event_enabled and v_now >= s.event_starts_at and v_now < s.event_ends_at and s.event_mto_amount > 0) then
    return null;
  end if;

  -- The browser's own token wins over its device ID; locked, so two tabs can't both grant.
  if p_token is not null then
    select * into v_row from public.offer_entitlements where token = p_token for update;
    v_found := found;
  end if;
  if not v_found then
    select * into v_row from public.offer_entitlements where visitor_id = p_visitor_id for update;
    v_found := found;
  end if;

  if v_found and (v_row.revoked_at is not null or (v_row.generation = s.offer_generation and v_row.expires_at > v_now)) then
    -- Revoked stays revoked; a live window is never reset or extended.
    return jsonb_build_object('token', v_row.token, 'started_at', v_row.started_at, 'expires_at', v_row.expires_at,
                              'live', v_row.revoked_at is null and v_row.expires_at > v_now, 'generation', v_row.generation, 'fresh', false);
  end if;

  v_expires := least(v_now + make_interval(hours => s.offer_window_hours), s.event_ends_at);

  if v_found then
    -- Same generation and ended: this return visit renews it (Run 6). Another generation: a fresh one, as before.
    if v_row.generation = s.offer_generation then v_reason := 'renewal'; end if;
    insert into private.offer_entitlement_history (entitlement_id, visitor_id, source, generation, started_at, expires_at, revoked_at, replaced_by_generation, reason)
    values (v_row.id, v_row.visitor_id, v_row.source, v_row.generation, v_row.started_at, v_row.expires_at, v_row.revoked_at, s.offer_generation, v_reason);
    update public.offer_entitlements
    set token = gen_random_uuid(), source = 'seasonal', generation = s.offer_generation, qualifying_arrival_id = null,
        started_at = v_now, expires_at = v_expires, revoked_at = null, updated_at = v_now
    where id = v_row.id
    returning * into v_row;
  else
    insert into public.offer_entitlements as e (token, visitor_id, source, generation, started_at, expires_at, updated_at)
    values (gen_random_uuid(), p_visitor_id, 'seasonal', s.offer_generation, v_now, v_expires, v_now)
    on conflict (visitor_id) do update set updated_at = e.updated_at  -- a racing tab inserted first: keep its row
    returning * into v_row;
  end if;

  return jsonb_build_object('token', v_row.token, 'started_at', v_row.started_at, 'expires_at', v_row.expires_at,
                            'live', v_row.expires_at > v_now, 'generation', v_row.generation, 'fresh', true, 'renewed', v_reason = 'renewal');
end;
$$;

revoke execute on function private.issue_seasonal_offer(uuid, uuid) from public, anon, authenticated;
grant execute on function private.issue_seasonal_offer(uuid, uuid) to service_role;

-- 2 ------------------------------------------------------------------------------------

create or replace function public.price_reference_slugs()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select p.slug
  from public.products p
  cross join (select coalesce(event_starts_at, now()) as season_start from public.shop_settings where id) s
  where p.is_active
    -- the current price was set (its latest change) at least 28 days before the season started
    and exists (
      select 1 from public.product_price_log l
      where l.product_id = p.id and l.price = p.base_price and l.changed_at <= s.season_start - interval '28 days'
    )
    and not exists (
      select 1 from public.product_price_log l
      where l.product_id = p.id and l.changed_at > s.season_start - interval '28 days'
    )
$$;
comment on function public.price_reference_slugs() is 'Run 6: products whose list price was the unchanged selling price for 28+ days before the season (may be shown struck through).';
revoke execute on function public.price_reference_slugs() from public;
grant execute on function public.price_reference_slugs() to anon, authenticated, service_role;

-- 3 ------------------------------------------------------------------------------------

alter table public.attribution_sessions add column last_touch_at timestamptz;
comment on column public.attribution_sessions.last_touch_at is 'Run 6: when ad evidence (tags, fbclid, Meta IDs) was last recorded for this arrival, stamped by trigger. Null on rows before Run 6 (timing unknown).';

create or replace function private.stamp_touch_evidence()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.last_touch_source is not null or new.last_touch_campaign is not null or new.fbclid is not null or new.meta_ad_id is not null or new.meta_campaign_id is not null)
     and (tg_op = 'INSERT'
          or new.last_touch_source is distinct from old.last_touch_source
          or new.last_touch_campaign is distinct from old.last_touch_campaign
          or new.last_touch_content is distinct from old.last_touch_content
          or new.fbclid is distinct from old.fbclid
          or new.meta_ad_id is distinct from old.meta_ad_id
          or new.meta_campaign_id is distinct from old.meta_campaign_id) then
    new.last_touch_at := now();
  elsif tg_op = 'UPDATE' then
    new.last_touch_at := old.last_touch_at;  -- nobody sets it by hand
  else
    new.last_touch_at := null;
  end if;
  return new;
end;
$$;
revoke execute on function private.stamp_touch_evidence() from public, anon, authenticated;
grant execute on function private.stamp_touch_evidence() to service_role;
create trigger attribution_sessions_stamp_touch before insert or update on public.attribution_sessions
  for each row execute function private.stamp_touch_evidence();

-- 4 ------------------------------------------------------------------------------------

alter table public.orders add column attribution_enriched_at timestamptz;
comment on column public.orders.attribution_enriched_at is 'Run 6: empty campaign fields were filled from same-arrival evidence recorded before the order (enrich_order_attribution).';

create or replace function private.enrich_order_attribution(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.orders%rowtype;
  a public.attribution_sessions%rowtype;
  v_filled text[] := '{}';
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found then return jsonb_build_object('result', 'no_order'); end if;
  if o.tracking_consent is distinct from 'granted' then return jsonb_build_object('result', 'no_consent'); end if;
  if o.visitor_id is null or o.session_id is null or o.arrival_id is null then return jsonb_build_object('result', 'no_visit'); end if;
  select * into a from public.attribution_sessions
  where visitor_id = o.visitor_id and session_id = o.session_id and arrival_id = o.arrival_id;
  if not found then return jsonb_build_object('result', 'no_session'); end if;
  if a.last_touch_at is null then return jsonb_build_object('result', 'no_timed_evidence'); end if;
  if a.last_touch_at > o.created_at then return jsonb_build_object('result', 'evidence_after_order', 'evidence_at', a.last_touch_at); end if;

  if o.utm_source is null and a.last_touch_source is not null then v_filled := v_filled || 'utm_source'; end if;
  if o.utm_medium is null and a.last_touch_medium is not null then v_filled := v_filled || 'utm_medium'; end if;
  if o.utm_campaign is null and a.last_touch_campaign is not null then v_filled := v_filled || 'utm_campaign'; end if;
  if o.utm_content is null and a.last_touch_content is not null then v_filled := v_filled || 'utm_content'; end if;
  if o.utm_term is null and a.last_touch_term is not null then v_filled := v_filled || 'utm_term'; end if;
  if o.fbclid is null and a.fbclid is not null then v_filled := v_filled || 'fbclid'; end if;
  if cardinality(v_filled) = 0 then return jsonb_build_object('result', 'nothing_to_fill'); end if;

  update public.orders set
    utm_source = coalesce(utm_source, a.last_touch_source),
    utm_medium = coalesce(utm_medium, a.last_touch_medium),
    utm_campaign = coalesce(utm_campaign, a.last_touch_campaign),
    utm_content = coalesce(utm_content, a.last_touch_content),
    utm_term = coalesce(utm_term, a.last_touch_term),
    fbclid = coalesce(fbclid, a.fbclid),
    attribution_enriched_at = now()
  where id = o.id;
  return jsonb_build_object('result', 'filled', 'fields', to_jsonb(v_filled), 'evidence_at', a.last_touch_at);
end;
$$;

create or replace function public.enrich_order_attribution(p_order_id uuid)
returns jsonb
language sql
set search_path = ''
as $$ select private.enrich_order_attribution(p_order_id) $$;

revoke execute on function private.enrich_order_attribution(uuid) from public, anon, authenticated;
revoke execute on function public.enrich_order_attribution(uuid) from public, anon, authenticated;
grant execute on function private.enrich_order_attribution(uuid) to service_role;
grant execute on function public.enrich_order_attribution(uuid) to service_role;
