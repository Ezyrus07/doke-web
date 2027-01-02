-- Staging only, after 20261224090000; rolls everything back.
begin;

insert into cron.job_run_details (jobid, runid, status, start_time)
values (0, -1, 'succeeded', now() - interval '8 days'),
       (0, -2, 'succeeded', now() - interval '6 days');

do $test$
declare v_command text;
begin
  select command into v_command from cron.job
  where jobname = 'doke-cron-run-history-retention' and active;
  if v_command is null then raise exception 'TEST_FAILED: job missing'; end if;

  execute v_command;

  if exists (select 1 from cron.job_run_details where runid = -1) then
    raise exception 'TEST_FAILED: old run kept';
  end if;
  if not exists (select 1 from cron.job_run_details where runid = -2) then
    raise exception 'TEST_FAILED: recent run removed';
  end if;
  if has_table_privilege('anon', 'cron.job', 'insert')
     or has_schema_privilege('authenticated', 'cron', 'usage') then
    raise exception 'TEST_FAILED: browser role reaches cron';
  end if;
end;
$test$;

rollback;
