-- Kontrat — Produtos: perguntas a quem anuncia. Mesma regra das perguntas do perfil.
-- Quem está logado pergunta, só quem vende responde; visitante vê apenas as respondidas.
-- A tabela fica fechada (RLS sem política); o acesso é pelas funções abaixo.
-- Reversão: drop table public.product_questions cascade; e drop das funções *product_question*.
begin;

create table public.product_questions (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  asker_id uuid not null references public.users(id) on delete cascade,
  question text not null check (char_length(question) between 3 and 500),
  answer text check (char_length(answer) between 1 and 1000),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  removed_at timestamptz
);
create index product_questions_product_idx on public.product_questions (product_id, created_at desc) where removed_at is null;
create index product_questions_asker_idx on public.product_questions (asker_id);

alter table public.product_questions enable row level security;
revoke all on public.product_questions from public, anon, authenticated;

-- Só de produto à venda (quem vende vê sempre). Sem resposta, só para quem vende e para quem perguntou.
create function public.list_product_questions(p_product_id uuid)
returns table (id uuid, question text, answer text, asker text, mine boolean, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select q.id, q.question, q.answer, u.username, coalesce(q.asker_id = auth.uid(), false), q.created_at
    from public.product_questions q
    join public.products p on p.id = q.product_id
    left join public.user_profiles u on u.user_id = q.asker_id
   where q.product_id = p_product_id and q.removed_at is null
     and ((p.review_status = 'approved' and not p.paused) or p.seller_id = auth.uid())
     and (q.answer is not null or auth.uid() in (p.seller_id, q.asker_id))
   order by (q.answer is null) desc, q.created_at desc
   limit 50
$$;

create function public.ask_product_question(p_product_id uuid, p_question text) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare v_id uuid; v_me uuid := auth.uid(); v_product public.products;
begin
  if not exists (select 1 from public.users u where u.id = v_me and u.status = 'active') then
    raise exception 'DOKE_QUESTION_NOT_ALLOWED' using errcode = '42501'; end if;
  select * into v_product from public.products p where p.id = p_product_id
    and p.review_status = 'approved' and not p.paused and p.seller_id <> v_me
    and exists (select 1 from public.users s where s.id = p.seller_id and s.status = 'active');
  if not found then raise exception 'DOKE_QUESTION_NOT_ALLOWED' using errcode = '42501'; end if;
  -- Até 3 perguntas sem resposta por produto; as apagadas no último dia contam, para não repetir o aviso sem fim.
  perform pg_advisory_xact_lock(hashtextextended(v_me::text || p_product_id::text, 0));
  if (select count(*) from public.product_questions q where q.asker_id = v_me and q.product_id = p_product_id
        and q.answer is null
        and (q.removed_at is null or q.created_at > now() - interval '1 day')) >= 3 then
    raise exception 'DOKE_QUESTION_LIMIT' using errcode = '54000'; end if;
  insert into public.product_questions (product_id, asker_id, question)
  values (p_product_id, v_me, btrim(coalesce(p_question, ''))) returning id into v_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_product.seller_id, v_me, 'product_question', 'system', 'Nova pergunta sobre ' || left(v_product.name, 60),
          left(btrim(p_question), 140), 'produto.html?id=' || p_product_id || '#perguntas', 'Responder');
  return v_id;
end $$;

-- Responder ou corrigir a resposta. Quem perguntou é avisado só na primeira.
create function public.answer_product_question(p_id uuid, p_answer text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare v_q public.product_questions; v_seller uuid;
begin
  select * into v_q from public.product_questions q where q.id = p_id and q.removed_at is null for update;
  select p.seller_id into v_seller from public.products p where p.id = v_q.product_id;
  if v_q.id is null or v_seller is distinct from auth.uid()
     or not exists (select 1 from public.users u where u.id = auth.uid() and u.status = 'active') then
    raise exception 'DOKE_QUESTION_NOT_ALLOWED' using errcode = '42501'; end if;
  update public.product_questions q set answer = btrim(coalesce(p_answer, '')), answered_at = now() where q.id = p_id;
  if v_q.answer is null then
    insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
    values (v_q.asker_id, v_seller, 'product_answer', 'system', 'Sua pergunta foi respondida',
            left(btrim(p_answer), 140), 'produto.html?id=' || v_q.product_id || '#perguntas', 'Ver resposta');
  end if;
end $$;

-- Quem vende apaga qualquer uma do seu produto; quem perguntou, só enquanto não houver resposta.
create function public.remove_product_question(p_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  update public.product_questions q set removed_at = now()
    from public.products p
   where q.id = p_id and p.id = q.product_id and q.removed_at is null
     and (p.seller_id = auth.uid() or (q.asker_id = auth.uid() and q.answer is null));
  if not found then raise exception 'DOKE_QUESTION_NOT_ALLOWED' using errcode = '42501'; end if;
end $$;

revoke all on function public.list_product_questions(uuid) from public, anon, authenticated;
revoke all on function public.ask_product_question(uuid, text) from public, anon, authenticated;
revoke all on function public.answer_product_question(uuid, text) from public, anon, authenticated;
revoke all on function public.remove_product_question(uuid) from public, anon, authenticated;
grant execute on function public.list_product_questions(uuid) to anon, authenticated;
grant execute on function public.ask_product_question(uuid, text) to authenticated;
grant execute on function public.answer_product_question(uuid, text) to authenticated;
grant execute on function public.remove_product_question(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
