-- Kontrat — perguntas no perfil: quem está logado pergunta, só o profissional responde.
-- Visitante vê apenas as respondidas. A tabela fica fechada; o acesso é pelas funções abaixo.
-- Reversão: drop table public.profile_questions cascade; e drop das funções *profile_question*.
begin;

create table public.profile_questions (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.users(id) on delete cascade,
  asker_id uuid not null references public.users(id) on delete cascade,
  question text not null check (char_length(question) between 3 and 500),
  answer text check (char_length(answer) between 1 and 1000),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  removed_at timestamptz
);
create index profile_questions_professional_idx on public.profile_questions (professional_id, created_at desc) where removed_at is null;
create index profile_questions_asker_idx on public.profile_questions (asker_id);

alter table public.profile_questions enable row level security;
revoke all on public.profile_questions from public, anon, authenticated;

-- Respondidas para todos; sem resposta, só para o dono do perfil e para quem perguntou.
create function public.list_profile_questions(p_professional_id uuid)
returns table (id uuid, question text, answer text, asker text, mine boolean, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select q.id, q.question, q.answer, p.username, coalesce(q.asker_id = auth.uid(), false), q.created_at
    from public.profile_questions q
    left join public.user_profiles p on p.user_id = q.asker_id
   where q.professional_id = p_professional_id and q.removed_at is null
     and (q.answer is not null or auth.uid() in (q.professional_id, q.asker_id))
   order by (q.answer is null) desc, q.created_at desc
   limit 50
$$;

create function public.ask_profile_question(p_professional_id uuid, p_question text) returns uuid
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
        and (q.removed_at is null or q.created_at > now() - interval '1 day')) >= 3 then
    raise exception 'DOKE_QUESTION_LIMIT' using errcode = '54000'; end if;
  insert into public.profile_questions (professional_id, asker_id, question)
  values (p_professional_id, v_me, btrim(coalesce(p_question, ''))) returning id into v_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (p_professional_id, v_me, 'profile_question', 'system', 'Nova pergunta no seu perfil',
          left(btrim(p_question), 140), 'perfil-profissional.html#profile-questions', 'Responder');
  return v_id;
end $$;

-- Responder ou corrigir a resposta. Quem perguntou é avisado só na primeira.
create function public.answer_profile_question(p_id uuid, p_answer text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare v_q public.profile_questions;
begin
  select * into v_q from public.profile_questions q where q.id = p_id and q.removed_at is null for update;
  if not found or v_q.professional_id is distinct from auth.uid()
     or not exists (select 1 from public.users u where u.id = auth.uid() and u.status = 'active') then
    raise exception 'DOKE_QUESTION_NOT_ALLOWED' using errcode = '42501'; end if;
  update public.profile_questions q set answer = btrim(coalesce(p_answer, '')), answered_at = now() where q.id = p_id;
  if v_q.answer is null then
    insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
    values (v_q.asker_id, v_q.professional_id, 'profile_answer', 'system', 'Sua pergunta foi respondida',
            left(btrim(p_answer), 140), 'perfil.html?id=' || v_q.professional_id || '#profile-questions', 'Ver resposta');
  end if;
end $$;

-- O dono do perfil apaga qualquer uma; quem perguntou, só enquanto não houver resposta.
create function public.remove_profile_question(p_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  update public.profile_questions q set removed_at = now()
   where q.id = p_id and q.removed_at is null
     and (q.professional_id = auth.uid() or (q.asker_id = auth.uid() and q.answer is null));
  if not found then raise exception 'DOKE_QUESTION_NOT_ALLOWED' using errcode = '42501'; end if;
end $$;

revoke all on function public.list_profile_questions(uuid) from public, anon, authenticated;
revoke all on function public.ask_profile_question(uuid, text) from public, anon, authenticated;
revoke all on function public.answer_profile_question(uuid, text) from public, anon, authenticated;
revoke all on function public.remove_profile_question(uuid) from public, anon, authenticated;
grant execute on function public.list_profile_questions(uuid) to anon, authenticated;
grant execute on function public.ask_profile_question(uuid, text) to authenticated;
grant execute on function public.answer_profile_question(uuid, text) to authenticated;
grant execute on function public.remove_profile_question(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
