-- Perguntas públicas usam a mesma elegibilidade profissional do catálogo.
begin;

-- product_questions continua com RLS e sem acesso direto para anon/authenticated.
-- As RPCs SECURITY DEFINER fazem as verificações de visibilidade e autoria.
create or replace function public.list_product_questions(p_product_id uuid)
returns table (id uuid, question text, answer text, asker text, mine boolean, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select q.id, q.question, q.answer, u.username, coalesce(q.asker_id = auth.uid(), false), q.created_at
    from public.product_questions q
    join public.products p on p.id = q.product_id
    left join public.user_profiles u on u.user_id = q.asker_id
   where q.product_id = p_product_id and q.removed_at is null
     and (
       p.seller_id = auth.uid()
       or (p.review_status = 'approved' and not p.paused and public.can_sell_products(p.seller_id))
     )
     and (q.answer is not null or auth.uid() in (p.seller_id, q.asker_id))
   order by (q.answer is null) desc, q.created_at desc
   limit 50
$$;

create or replace function public.ask_product_question(p_product_id uuid, p_question text) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare v_id uuid; v_me uuid := auth.uid(); v_product public.products;
begin
  if not exists (select 1 from public.users u where u.id = v_me and u.status = 'active') then
    raise exception 'DOKE_QUESTION_NOT_ALLOWED' using errcode = '42501'; end if;
  select * into v_product from public.products p where p.id = p_product_id
    and p.review_status = 'approved' and not p.paused and p.seller_id <> v_me
    and public.can_sell_products(p.seller_id);
  if not found then raise exception 'DOKE_QUESTION_NOT_ALLOWED' using errcode = '42501'; end if;

  -- Até 3 perguntas sem resposta por produto; as apagadas no último dia contam.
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

-- Visitantes só podem consultar. Criar uma pergunta exige sessão ativa.
revoke all on function public.list_product_questions(uuid) from public, anon, authenticated;
revoke all on function public.ask_product_question(uuid, text) from public, anon, authenticated;
grant execute on function public.list_product_questions(uuid) to anon, authenticated;
grant execute on function public.ask_product_question(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
