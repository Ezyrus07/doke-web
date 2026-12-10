-- SEC-001 / SEC-B09: scheduled retention for Edge Function rate-limit buckets.
-- Apply before 20261210190100, which removes the per-request purge.

create or replace function private.purge_edge_function_rate_limit_buckets(
  p_batch_size integer default 5000
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog
set lock_timeout = '1s'
as $function$
declare
  v_batch_size integer := least(greatest(coalesce(p_batch_size, 5000), 1), 20000);
  -- A variable, not an inline clock_timestamp(), so the updated_at index is usable.
  v_cutoff timestamptz := clock_timestamp() - interval '2 days';
  v_deleted integer;
begin
  delete from private.edge_function_rate_limit_buckets
  where ctid = any (array(
    select bucket.ctid
    from private.edge_function_rate_limit_buckets as bucket
    where bucket.updated_at < v_cutoff
    order by bucket.updated_at
    limit v_batch_size
    for update skip locked
  ));

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$function$;

create or replace function private.edge_function_rate_limit_retention_health()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_cutoff timestamptz := clock_timestamp() - interval '2 days';
  v_job_id bigint;
  v_job_active boolean;
  v_last_status text;
  v_last_started_at timestamptz;
  v_backlog integer;
  v_oldest timestamptz;
begin
  select j.jobid, j.active into v_job_id, v_job_active
  from cron.job j
  where j.jobname = 'doke-edge-rate-limit-bucket-retention';

  select d.status, d.start_time into v_last_status, v_last_started_at
  from cron.job_run_details d
  where d.jobid = v_job_id and d.status in ('succeeded', 'failed')
  order by d.runid desc
  limit 1;

  -- Capped so the health probe stays cheap even with a large backlog.
  select count(*) into v_backlog
  from (
    select 1
    from private.edge_function_rate_limit_buckets
    where updated_at < v_cutoff
    limit 10001
  ) as expired;

  select min(updated_at) into v_oldest
  from private.edge_function_rate_limit_buckets;

  return jsonb_build_object(
    'healthy', coalesce(v_job_active, false)
      and v_last_status is distinct from 'failed'
      and coalesce(v_oldest >= v_cutoff - interval '1 hour', true),
    'jobActive', coalesce(v_job_active, false),
    'lastRunStatus', v_last_status,
    'lastRunStartedAt', v_last_started_at,
    'expiredBacklog', v_backlog,
    'oldestUpdatedAt', v_oldest
  );
end;
$function$;

revoke all on function private.purge_edge_function_rate_limit_buckets(integer)
  from public, anon, authenticated, service_role;

revoke all on function private.edge_function_rate_limit_retention_health()
  from public, anon, authenticated, service_role;

-- Every 10 minutes, one bounded batch: up to 720,000 buckets per day.
-- A failed run needs no repair; the next run selects the same expired rows.
do $schedule$
declare
  v_job_id bigint;
begin
  select j.jobid into v_job_id
  from cron.job j
  where j.jobname = 'doke-edge-rate-limit-bucket-retention'
  limit 1;

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;

  perform cron.schedule(
    'doke-edge-rate-limit-bucket-retention',
    '*/10 * * * *',
    $cron$select private.purge_edge_function_rate_limit_buckets(5000);$cron$
  );
end;
$schedule$;
