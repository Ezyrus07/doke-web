begin;

-- Keep an existing certificate tied to the file submitted for review.
create function private.certificate_file_is_linked(p_path text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.professional_certificates c
    where c.professional_id = auth.uid()
      and p_path = c.professional_id::text || '/' || c.id::text
  )
$$;
revoke all on function private.certificate_file_is_linked(text) from public, anon;
grant execute on function private.certificate_file_is_linked(text) to authenticated;

create policy professional_certificate_files_unlinked_upload on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'professional-certificates' or not private.certificate_file_is_linked(name));

create policy professional_certificate_files_unlinked_removal on storage.objects
  as restrictive for delete to authenticated
  using (bucket_id <> 'professional-certificates' or not private.certificate_file_is_linked(name));

create or replace function public.ask_profile_question(p_professional_id uuid, p_question text) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare v_id uuid; v_me uuid := auth.uid();
begin
  if not exists (select 1 from public.users u where u.id = v_me and u.status = 'active') then
    raise exception 'DOKE_QUESTION_NOT_ALLOWED' using errcode = '42501'; end if;
  if v_me = p_professional_id or not exists (select 1 from public.users u
      where u.id = p_professional_id and u.status = 'active' and u.role = 'professional') then
    raise exception 'DOKE_QUESTION_NOT_ALLOWED' using errcode = '42501'; end if;
  -- Uma pessoa não enche o perfil: até 3 perguntas sem resposta por profissional.
  -- As apagadas no último dia contam, senão apagar e perguntar de novo dispararia avisos sem fim.
  perform pg_advisory_xact_lock(hashtextextended(v_me::text || p_professional_id::text, 0));
  if (select count(*) from public.profile_questions q where q.asker_id = v_me and q.professional_id = p_professional_id
        and q.answer is null
        and (q.removed_at is null or q.removed_at > now() - interval '1 day')) >= 3 then
    raise exception 'DOKE_QUESTION_LIMIT' using errcode = '54000'; end if;
  insert into public.profile_questions (professional_id, asker_id, question)
  values (p_professional_id, v_me, btrim(coalesce(p_question, ''))) returning id into v_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (p_professional_id, v_me, 'profile_question', 'system', 'Nova pergunta no seu perfil',
          left(btrim(p_question), 140), 'perfil-profissional.html#profile-questions', 'Responder');
  return v_id;
end $$;

commit;
