-- Validation for migrations 20261210190000 and 20261210190100.
-- Safe to run after both; behavioral writes are rolled back.

begin;

do $validation$
declare
  v_purge oid := to_regprocedure('private.purge_edge_function_rate_limit_buckets(integer)');
  v_health oid := to_regprocedure('private.edge_function_rate_limit_retention_health()');
  v_consume oid := to_regprocedure(
    'public.consume_edge_function_rate_limit_internal(text,uuid,text,integer,integer)'
  );
  v_actor uuid := '00000000-0000-0000-0000-000000000146'::uuid;
  v_deleted integer;
  v_remaining integer;
  v_result jsonb;
begin
  if v_purge is null or v_health is null or v_consume is null then
    raise exception 'Missing rate-limit retention functions';
  end if;

  if has_function_privilege('anon', v_purge, 'execute')
     or has_function_privilege('authenticated', v_purge, 'execute')
     or has_function_privilege('service_role', v_purge, 'execute')
     or has_function_privilege('anon', v_health, 'execute')
     or has_function_privilege('authenticated', v_health, 'execute')
     or has_function_privilege('service_role', v_health, 'execute') then
    raise exception 'Retention functions must be operator-only';
  end if;

  if has_function_privilege('anon', v_consume, 'execute')
     or has_function_privilege('authenticated', v_consume, 'execute')
     or not has_function_privilege('service_role', v_consume, 'execute') then
    raise exception 'Rate-limit authority grants changed';
  end if;

  if position('delete from' in lower(pg_get_functiondef(v_consume))) > 0 then
    raise exception 'Rate-limit authority must not purge inside the request';
  end if;

  if (select count(*) from cron.job
      where jobname = 'doke-edge-rate-limit-bucket-retention'
        and schedule = '*/10 * * * *'
        and active) <> 1 then
    raise exception 'Exactly one active retention job is required';
  end if;

  insert into private.edge_function_rate_limit_buckets
    (function_name, actor_id, action_name, window_started_at, request_count, updated_at)
  select 'validation-retention', v_actor, 'expired-' || n, now(), 1,
         now() - interval '3 days' - make_interval(secs => n)
  from generate_series(1, 5) as n;

  insert into private.edge_function_rate_limit_buckets
    (function_name, actor_id, action_name, window_started_at, request_count, updated_at)
  values ('validation-retention', v_actor, 'retained', now(), 1, now() - interval '47 hours');

  perform public.consume_edge_function_rate_limit_internal(
    'validation-retention', v_actor, 'consume', 2, 60
  );

  select count(*) into v_remaining
  from private.edge_function_rate_limit_buckets
  where function_name = 'validation-retention';
  if v_remaining <> 7 then
    raise exception 'Consume must not delete buckets, found %', v_remaining;
  end if;

  if (private.edge_function_rate_limit_retention_health() ->> 'healthy')::boolean then
    raise exception 'Health must flag expired backlog older than one hour past retention';
  end if;

  v_deleted := private.purge_edge_function_rate_limit_buckets(2);
  if v_deleted <> 2 then
    raise exception 'Batch size not respected: %', v_deleted;
  end if;

  v_deleted := private.purge_edge_function_rate_limit_buckets();
  if v_deleted < 3 then
    raise exception 'Expired buckets not purged: %', v_deleted;
  end if;

  select count(*) into v_remaining
  from private.edge_function_rate_limit_buckets
  where function_name = 'validation-retention';
  if v_remaining <> 2 then
    raise exception 'Buckets inside the two-day window must survive, found %', v_remaining;
  end if;

  v_result := private.edge_function_rate_limit_retention_health();
  if (v_result ->> 'expiredBacklog')::integer <> 0 then
    raise exception 'Backlog should be empty: %', v_result;
  end if;
end;
$validation$;

rollback;
