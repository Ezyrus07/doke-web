-- Kontrat — Produtos: correções da revisão do Codex (27/12). Aplicada no banco de teste em 27/12.
-- Aprovar só o que foi visto e completo; tirar foto volta para a análise; editar exige perfil profissional
-- ativo e produto não retirado; pedido só de vendedor ativo.
-- Reversão: recriar review_product(uuid, text, text), product_content_changed, create_product_orders e as políticas
--           como nas migrations 20261228100000, 20261228110000, 20261229100000 e 20261229300000.
begin;

drop function public.review_product(uuid, text, text);
create function public.review_product(p_id uuid, p_decision text, p_reason text default null, p_seen timestamptz default null)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_p public.products;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.can_review_products() then raise exception 'DOKE_PRODUCT_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_decision not in ('approved', 'changes_requested', 'rejected', 'removed') then
    raise exception 'DOKE_PRODUCT_DECISION_INVALID' using errcode = '22023';
  end if;
  if p_decision = 'approved' then v_reason := null;
  elsif char_length(coalesce(v_reason, '')) not between 10 and 500 then
    raise exception 'DOKE_PRODUCT_REASON_REQUIRED' using errcode = '22023';
  end if;
  -- A linha fica travada: uma edição ao mesmo tempo espera a decisão.
  select * into v_p from public.products where id = p_id for update;
  if not found then raise exception 'DOKE_PRODUCT_NOT_FOUND' using errcode = 'P0002'; end if;
  if p_decision = 'approved' then
    -- Só se aprova o que o admin viu, e um anúncio completo.
    if p_seen is null or v_p.updated_at is distinct from p_seen then
      raise exception 'DOKE_PRODUCT_CHANGED' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.product_media where product_id = p_id)
       or not exists (select 1 from public.product_variants where product_id = p_id) then
      raise exception 'DOKE_PRODUCT_INCOMPLETE' using errcode = 'P0001';
    end if;
  end if;
  update public.products set review_status = p_decision, review_reason = v_reason, reviewed_at = now(), reviewed_by = auth.uid()
   where id = p_id returning * into v_p;
  if not found then raise exception 'DOKE_PRODUCT_NOT_FOUND' using errcode = 'P0002'; end if;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_p.seller_id, auth.uid(), 'product_review', 'system',
          case p_decision when 'approved' then 'Produto aprovado' when 'changes_requested' then 'Seu produto precisa de ajustes'
            when 'rejected' then 'Produto recusado' else 'Produto retirado' end,
          '"' || v_p.name || case p_decision when 'approved' then '" já aparece na loja.' else '": ' || v_reason end,
          case when p_decision in ('changes_requested', 'rejected') then 'vender-produto.html?produto=' || v_p.id
            else 'perfil-profissional.html' end,
          case when p_decision in ('changes_requested', 'rejected') then 'Ajustar produto' else 'Ver produtos' end);
end $$;
revoke all on function public.review_product(uuid, text, text, timestamptz) from public, anon;
grant execute on function public.review_product(uuid, text, text, timestamptz) to authenticated;

-- Toda mudança de foto ou opção move updated_at, para a aprovação perceber.
-- Foto a mais, a menos ou fora de ordem volta para a análise; tirar uma opção não acrescenta nada ao anúncio.
create or replace function private.product_content_changed() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_product uuid;
begin
  if tg_op = 'DELETE' then v_product := old.product_id; else v_product := new.product_id; end if;
  update public.products set updated_at = clock_timestamp(),
    review_status = case when review_status in ('approved', 'rejected')
      and not (tg_op = 'DELETE' and tg_table_name = 'product_variants') then 'pending' else review_status end
   where id = v_product and review_status <> 'removed';
  return null;
end $$;
create trigger product_media_removed after delete or update of sort_order on public.product_media
  for each row execute function private.product_content_changed();
create trigger product_variant_removed after delete on public.product_variants
  for each row execute function private.product_content_changed();

create function private.can_edit_product(p_product uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.products p where p.id = p_product and p.seller_id = auth.uid()
    and p.review_status <> 'removed' and public.can_sell_products(p.seller_id))
$$;
revoke all on function private.can_edit_product(uuid) from public, anon;
grant execute on function private.can_edit_product(uuid) to authenticated;

alter policy products_edit on public.products
  using (seller_id = (select auth.uid()) and review_status <> 'removed' and public.can_sell_products(seller_id))
  with check (seller_id = (select auth.uid()));
alter policy product_variants_add on public.product_variants
  with check (private.product_child_count(product_id, 'variant') < 30 and private.can_edit_product(product_id));
alter policy product_variants_edit on public.product_variants
  using (private.can_edit_product(product_id)) with check (private.can_edit_product(product_id));
alter policy product_variants_delete on public.product_variants using (private.can_edit_product(product_id));
alter policy product_media_add on public.product_media with check (
  private.product_child_count(product_id, 'media') < 8 and private.can_edit_product(product_id)
  and private.product_file_sent(product_media.id));
alter policy product_media_edit on public.product_media
  using (private.can_edit_product(product_id)) with check (private.can_edit_product(product_id));
alter policy product_media_delete on public.product_media using (private.can_edit_product(product_id));

create or replace function public.create_product_orders(p_expected_cents integer, p_pickup_sellers uuid[] default '{}')
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_address public.delivery_addresses;
  v_group record;
  v_order uuid;
  v_method text;
  v_total bigint;
  v_count integer := 0;
begin
  if v_actor is null or not exists (select 1 from public.users where id = v_actor and status = 'active') then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_AUTH_REQUIRED';
  end if;
  -- Trava o carrinho: um segundo toque espera o primeiro e encontra o carrinho vazio.
  perform 1 from public.cart_items where user_id = v_actor for update;
  if not found then raise exception using errcode = 'P0001', message = 'DOKE_CART_EMPTY'; end if;

  if exists (
    select 1 from public.cart_items c
    join public.product_variants v on v.id = c.variant_id
    join public.products p on p.id = v.product_id
    join public.users s on s.id = p.seller_id
    where c.user_id = v_actor and (p.review_status <> 'approved' or p.paused or p.seller_id = v_actor
      or s.status <> 'active' or not public.can_sell_products(p.seller_id) or v.stock < c.quantity)
  ) then raise exception using errcode = 'P0001', message = 'DOKE_CART_UNAVAILABLE'; end if;

  -- O mesmo arredondamento da tela, por unidade.
  select sum(round(v.price_cents * (100 - p.discount_percent) / 100.0) * c.quantity) into v_total
  from public.cart_items c
  join public.product_variants v on v.id = c.variant_id
  join public.products p on p.id = v.product_id
  where c.user_id = v_actor;
  if v_total is distinct from p_expected_cents::bigint then
    raise exception using errcode = 'P0001', message = 'DOKE_CART_CHANGED';
  end if;

  if (select count(*) from public.product_orders where buyer_id = v_actor and status <> 'cancelled') >= 30 then
    raise exception using errcode = 'P0001', message = 'DOKE_ORDER_LIMIT';
  end if;

  select * into v_address from public.delivery_addresses where user_id = v_actor;

  for v_group in
    select p.seller_id, bool_and(p.offers_delivery) as can_deliver, bool_and(p.offers_pickup) as can_pickup,
      sum(round(v.price_cents * (100 - p.discount_percent) / 100.0) * c.quantity)::integer as items_cents
    from public.cart_items c
    join public.product_variants v on v.id = c.variant_id
    join public.products p on p.id = v.product_id
    where c.user_id = v_actor
    group by p.seller_id
  loop
    v_method := case when v_group.seller_id = any (coalesce(p_pickup_sellers, '{}')) or not v_group.can_deliver
      then 'pickup' else 'delivery' end;
    if v_method = 'pickup' and not v_group.can_pickup then
      raise exception using errcode = 'P0001', message = 'DOKE_ORDER_METHOD_UNAVAILABLE';
    end if;
    if v_method = 'delivery' and v_address.user_id is null then
      raise exception using errcode = 'P0001', message = 'DOKE_ADDRESS_REQUIRED';
    end if;

    insert into public.product_orders (buyer_id, seller_id, method, status, items_cents, shipping_cents,
      district, city, state, postal_code)
    values (v_actor, v_group.seller_id, v_method,
      case when v_method = 'pickup' then 'awaiting_payment' else 'awaiting_shipping' end,
      v_group.items_cents, case when v_method = 'pickup' then 0 end,
      case when v_method = 'delivery' then v_address.district end,
      case when v_method = 'delivery' then v_address.city end,
      case when v_method = 'delivery' then v_address.state end,
      case when v_method = 'delivery' then v_address.postal_code end)
    returning id into v_order;

    insert into public.product_order_items (order_id, line, product_id, variant_id, name, variant_label, unit_cents, quantity)
    select v_order, row_number() over (order by c.created_at, v.id), p.id, v.id, p.name, v.label,
      round(v.price_cents * (100 - p.discount_percent) / 100.0)::integer, c.quantity
    from public.cart_items c
    join public.product_variants v on v.id = c.variant_id
    join public.products p on p.id = v.product_id
    where c.user_id = v_actor and p.seller_id = v_group.seller_id;

    if v_method = 'delivery' then
      insert into public.product_order_addresses
      values (v_order, v_address.recipient, v_address.postal_code, v_address.street, v_address.number,
        v_address.complement, v_address.district, v_address.city, v_address.state);
    end if;
    v_count := v_count + 1;
  end loop;

  delete from public.cart_items where user_id = v_actor;
  return v_count;
end;
$$;

commit;
