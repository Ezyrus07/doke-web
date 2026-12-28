-- Aluguel, entrega 1: anunciar um item para alugar dentro de Produtos. Só acrescenta.
-- Qualquer conta ativa e sem pausa pode alugar; vender continua exigindo perfil profissional.
-- Item de aluguel não tem variação: por isso não entra no carrinho nem no pedido de compra.
-- Reversão: recriar as políticas e funções como em 20261229100000, 20261229400000, 20261230040000,
--           20261230060000 e 20261230080000; drop function private.can_rent_out(uuid);
--           alter table public.products drop column mode, drop column rental_day_cents, drop column rental_deposit_cents.
begin;

alter table public.products
  add column mode text not null default 'sale' check (mode in ('sale', 'rent')),
  add column rental_day_cents integer check (rental_day_cents between 100 and 10000000),
  add column rental_deposit_cents integer check (rental_deposit_cents between 0 and 10000000),
  add constraint products_rental_fields check (
    case when mode = 'rent'
      -- Começa só com retirada no local.
      then rental_day_cents is not null and rental_deposit_cents is not null and offers_pickup and not offers_delivery
      else rental_day_cents is null and rental_deposit_cents is null
    end);
-- O tipo do anúncio não muda depois de criado: não há permissão de update em mode.
grant select (mode, rental_day_cents, rental_deposit_cents) on public.products to anon, authenticated;
grant insert (mode, rental_day_cents, rental_deposit_cents) on public.products to authenticated;
grant update (rental_day_cents, rental_deposit_cents) on public.products to authenticated;

create function private.can_rent_out(p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.users u where u.id = p_user_id and u.status = 'active')
    and not private.is_suspended(p_user_id)
$$;
revoke all on function private.can_rent_out(uuid) from public;
grant execute on function private.can_rent_out(uuid) to anon, authenticated;

alter policy products_read on public.products using (
  private.product_is_in_catalog(review_status, paused, seller_id)
  or (mode = 'rent' and review_status = 'approved' and not paused and private.can_rent_out(seller_id))
  or seller_id = (select auth.uid())
  or public.can_review_products()
);
alter policy products_add on public.products with check (
  seller_id = (select auth.uid()) and private.product_count(seller_id) < 100
  and case when mode = 'rent' then private.can_rent_out(seller_id) else public.can_sell_products(seller_id) end
);
alter policy products_edit on public.products
  using (seller_id = (select auth.uid()) and review_status <> 'removed'
    and case when mode = 'rent' then private.can_rent_out(seller_id) else public.can_sell_products(seller_id) end)
  with check (seller_id = (select auth.uid()));

create or replace function private.can_edit_product(p_product uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.products p where p.id = p_product and p.seller_id = auth.uid()
    and p.review_status <> 'removed'
    and case when p.mode = 'rent' then private.can_rent_out(p.seller_id) else public.can_sell_products(p.seller_id) end)
$$;

alter policy product_variants_add on public.product_variants with check (
  private.product_child_count(product_id, 'variant') < 30 and private.can_edit_product(product_id)
  and exists (select 1 from public.products p where p.id = product_id and p.mode = 'sale')
);

-- A foto é enviada depois de criar o anúncio: quem só aluga precisa ter um item de aluguel.
create policy product_media_files_upload_rental on storage.objects for insert to authenticated with check (
  bucket_id = 'product-media'
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and private.can_rent_out((select auth.uid()))
  and exists (select 1 from public.products p where p.seller_id = (select auth.uid()) and p.mode = 'rent')
);

create or replace function public.resubmit_product(p_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not private.can_edit_product(p_id) then
    raise exception 'DOKE_PRODUCT_NOT_ALLOWED' using errcode = '42501';
  end if;
  update public.products set review_status = 'pending', updated_at = now()
   where id = p_id and review_status in ('changes_requested', 'rejected');
end $$;

-- Igual a 20261230040000; muda só: variação é exigida apenas na venda, e o link do aluguel abre o anúncio.
create or replace function public.review_product(
  p_id uuid, p_decision text, p_reason text default null, p_seen timestamptz default null
) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_p public.products;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_expected_status text;
  v_adjust boolean;
begin
  if not public.can_review_products() then raise exception 'DOKE_PRODUCT_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_decision is null or p_decision not in ('approved', 'changes_requested', 'rejected', 'removed') then
    raise exception 'DOKE_PRODUCT_DECISION_INVALID' using errcode = '22023';
  end if;
  if p_decision = 'approved' then v_reason := null;
  elsif char_length(coalesce(v_reason, '')) not between 10 and 500 then
    raise exception 'DOKE_PRODUCT_REASON_REQUIRED' using errcode = '22023';
  end if;

  select * into v_p from public.products where id = p_id for no key update;
  if not found then raise exception 'DOKE_PRODUCT_NOT_FOUND' using errcode = 'P0002'; end if;
  if p_seen is null or v_p.updated_at is distinct from p_seen then
    raise exception 'DOKE_PRODUCT_CHANGED' using errcode = 'P0001';
  end if;

  v_expected_status := case when p_decision = 'removed' then 'approved' else 'pending' end;
  if v_p.review_status <> v_expected_status then
    raise exception 'DOKE_PRODUCT_REVIEW_STATE' using errcode = 'P0001';
  end if;
  if p_decision = 'approved' and (
    not exists (select 1 from public.product_media where product_id = p_id)
    or (v_p.mode = 'sale' and not exists (select 1 from public.product_variants where product_id = p_id))
  ) then
    raise exception 'DOKE_PRODUCT_INCOMPLETE' using errcode = 'P0001';
  end if;

  update public.products set review_status = p_decision, review_reason = v_reason, reviewed_at = now(), reviewed_by = auth.uid()
   where id = p_id;
  v_adjust := p_decision in ('changes_requested', 'rejected');
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_p.seller_id, auth.uid(), 'product_review', 'system',
          case p_decision when 'approved' then 'Produto aprovado' when 'changes_requested' then 'Seu produto precisa de ajustes'
            when 'rejected' then 'Produto recusado' else 'Produto retirado' end,
          '"' || v_p.name || case when p_decision = 'approved' then '" já aparece na loja.' else '": ' || v_reason end,
          case when v_adjust or v_p.mode = 'rent' then 'vender-produto.html?produto=' || v_p.id else 'perfil-profissional.html' end,
          case when v_adjust then 'Ajustar produto' when v_p.mode = 'rent' then 'Ver anúncio' else 'Ver produtos' end);
end $$;

-- Perguntas também valem para o item de aluguel.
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
       or (p.review_status = 'approved' and not p.paused
         and case when p.mode = 'rent' then private.can_rent_out(p.seller_id) else public.can_sell_products(p.seller_id) end)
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
    and case when p.mode = 'rent' then private.can_rent_out(p.seller_id) else public.can_sell_products(p.seller_id) end;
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

commit;
