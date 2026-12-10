-- Run 19B: an order on hold is shown as "on hold" before "waiting for
-- confirmation" (putting an order on hold moves it back to pending_cod).
-- Rewrites only the order of two branches in conversion_classify.
do $do$
declare
  d text := pg_get_functiondef('private.conversion_classify(timestamp with time zone)'::regprocedure);
  a1 text := E'        when b.event_name = ''OrderDelivered'' and b.ostatus <> ''delivered'' then ''not_yet''\n        when not b.confirmed_like then ''not_yet''\n        when b.held_at is not null then ''on_hold''\n';
  b1 text := E'        when b.held_at is not null then ''on_hold''\n        when b.event_name = ''OrderDelivered'' and b.ostatus <> ''delivered'' then ''not_yet''\n        when not b.confirmed_like then ''not_yet''\n';
  a2 text := E'        when b.event_name = ''OrderDelivered'' and b.ostatus <> ''delivered'' then ''not delivered yet''\n        when not b.confirmed_like then ''waiting for the order to be confirmed''\n        when b.held_at is not null then ''order on hold''\n';
  b2 text := E'        when b.held_at is not null then ''order on hold''\n        when b.event_name = ''OrderDelivered'' and b.ostatus <> ''delivered'' then ''not delivered yet''\n        when not b.confirmed_like then ''waiting for the order to be confirmed''\n';
begin
  if position(a1 in d) = 0 or position(a2 in d) = 0 then
    raise exception 'classifier text not as expected';
  end if;
  execute replace(replace(d, a1, b1), a2, b2);
end
$do$;
