-- Read-only authority contract. No live user or attachment is needed.
do $test$
declare
  browser_role text;
  legacy_policy text;
begin
  foreach browser_role in array array['anon', 'authenticated'] loop
    if has_table_privilege(browser_role, 'public.message_attachments', 'INSERT,UPDATE,DELETE')
      or has_any_column_privilege(browser_role, 'public.message_attachments', 'INSERT,UPDATE') then
      raise exception 'Browser role % can write message attachment metadata', browser_role;
    end if;
  end loop;

  select policyname into legacy_policy
  from pg_policies where schemaname = 'public' and tablename = 'message_attachments'
    and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL') and roles && array['public','anon','authenticated']::name[]
  limit 1;
  if legacy_policy is not null then
    raise exception 'Obsolete browser write policy still exists: %', legacy_policy;
  end if;

  if not has_table_privilege('authenticated', 'public.message_attachments', 'SELECT')
    or not has_table_privilege('service_role', 'public.message_attachments', 'INSERT')
    or not has_table_privilege('service_role', 'public.message_attachments', 'DELETE')
    or not exists (select from pg_policies where schemaname='public' and tablename='message_attachments'
      and policyname='message_attachments_participant_select' and cmd='SELECT') then
    raise exception 'Attachment participant read or server writes were interrupted';
  end if;
end;
$test$;

do $test$
begin
  if to_regprocedure('public.can_access_transaction_attachment(text)') is not null then
    raise exception 'Obsolete public attachment helper still exists';
  end if;

  if to_regprocedure('private.can_read_transaction_attachment(text,uuid)') is null
    or not has_function_privilege('authenticated', 'private.can_read_transaction_attachment(text,uuid)', 'EXECUTE')
    or not exists (select from pg_policies where schemaname='storage' and tablename='objects'
      and policyname='transaction_attachments_lifecycle_select' and cmd='SELECT') then
    raise exception 'Transaction attachment Storage read authority was interrupted';
  end if;
end;
$test$;
