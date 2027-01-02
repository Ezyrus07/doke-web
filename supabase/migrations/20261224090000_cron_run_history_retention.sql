-- pg_cron never deletes cron.job_run_details; keep 7 days of run history.
-- Runs as postgres, which owns every job. No new table or function, no new grants.
select cron.schedule(
  'doke-cron-run-history-retention',
  '30 4 * * *',
  $cron$delete from cron.job_run_details where start_time < now() - interval '7 days';$cron$
);
