-- Run in a disposable database. Synthetic users and records are rolled back.
begin;

do $test$
declare
  professional uuid := gen_random_uuid();
  asker uuid := gen_random_uuid();
  cert uuid := gen_random_uuid();
  path text := professional::text || '/' || cert::text;
  blocked boolean := false;
begin
  insert into auth.users(id,email,raw_user_meta_data,created_at,updated_at) values
    (professional,'meta7-check-pro@example.invalid','{"name":"Meta 7 Pro"}',now(),now()),
    (asker,'meta7-check-client@example.invalid','{"name":"Meta 7 Client"}',now(),now());
  insert into public.users(id,email,role,status,onboarding_status) values
    (professional,'meta7-check-pro@example.invalid','professional','active','completed'),
    (asker,'meta7-check-client@example.invalid','client','active','completed')
  on conflict(id) do update set role=excluded.role,status='active',onboarding_status='completed';

  -- The removal time controls the cooldown even for questions written long ago.
  insert into public.profile_questions(professional_id,asker_id,question,created_at,removed_at)
  select professional,asker,'Pergunta antiga',now()-interval '4 days',now()-interval '1 hour'
  from generate_series(1,3);
  perform set_config('request.jwt.claim.sub',asker::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',asker,'role','authenticated')::text,true);
  set local role authenticated;
  begin
    perform public.ask_profile_question(professional,'Pergunta durante o limite.');
  exception when program_limit_exceeded then
    blocked := sqlerrm='DOKE_QUESTION_LIMIT';
  end;
  if not blocked then raise exception 'Recent removals did not count toward the cooldown'; end if;
  reset role;
  update public.profile_questions set removed_at=now()-interval '2 days' where asker_id=asker;
  set local role authenticated;
  if public.ask_profile_question(professional,'Pergunta após o intervalo.') is null then
    raise exception 'Questions did not reopen after the cooldown';
  end if;
  reset role;

  -- Both restrictive operations must use the certificate reference as authority.
  if (select count(*) from pg_policies
      where schemaname='storage' and tablename='objects' and permissive='RESTRICTIVE'
        and 'authenticated' = any(roles)
        and ((policyname='professional_certificate_files_unlinked_upload' and cmd='INSERT'
          and with_check like '%certificate_file_is_linked%')
          or (policyname='professional_certificate_files_unlinked_removal' and cmd='DELETE'
          and qual like '%certificate_file_is_linked%'))) <> 2 then
    raise exception 'Certificate file immutability policies missing';
  end if;

  insert into public.professional_certificates(id,professional_id,title,issuer,year,status)
  values(cert,professional,'Certificado de teste','Emissor de teste',2025,'approved');
  perform set_config('request.jwt.claim.sub',professional::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',professional,'role','authenticated')::text,true);
  set local role authenticated;
  if not private.certificate_file_is_linked(path) then raise exception 'Existing certificate lost its link'; end if;
  delete from public.professional_certificates c where c.id=cert;
  if private.certificate_file_is_linked(path) then raise exception 'Removed certificate prevented file cleanup'; end if;
  reset role;
end;
$test$;

rollback;
