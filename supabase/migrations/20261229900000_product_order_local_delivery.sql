-- Kontrat — Produtos: a entrega tem valor fixo, definido no anúncio, e entra no total do pedido.
-- Quem compra vê o valor antes; o banco confere o total e grava. Quem vende não informa frete pedido a pedido.
-- A entrega é só dentro da cidade de quem vende. Pedidos antigos, ainda sem frete, seguem pelo caminho anterior.
-- Sem tabela nova: usa products.delivery_fee_cents, que já existe com as permissões do anúncio.
-- Reversão: recriar create_product_orders (20261229400000), set_product_order_shipping (20261229300000) e
--           private.notify_product_order (20261229500000); drop function private.place_key(text, text).
begin;

create function private.place_key(p_city text, p_state text) returns text
language sql immutable set search_path = ''
as $$
  select lower(translate(btrim(p_city), 'ÁÀÂÃÉÊÍÓÔÕÚÜÇáàâãéêíóôõúüç', 'AAAAEEIOOOUUCaaaaeeiooouuc')) || '/' || upper(btrim(p_state))
$$;
revoke all on function private.place_key(text, text) from public, anon, authenticated;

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

  -- O mesmo arredondamento da tela, por unidade, mais a entrega de cada vendedor: a maior entre os itens dele.
  select sum(g.items + case when g.seller_id = any (coalesce(p_pickup_sellers, '{}')) or not g.can_deliver then 0 else g.fee end)
    into v_total
  from (
    select p.seller_id, bool_and(p.offers_delivery) as can_deliver, max(p.delivery_fee_cents) as fee,
      sum(round(v.price_cents * (100 - p.discount_percent) / 100.0) * c.quantity) as items
    from public.cart_items c
    join public.product_variants v on v.id = c.variant_id
    join public.products p on p.id = v.product_id
    where c.user_id = v_actor
    group by p.seller_id
  ) g;
  if v_total is distinct from p_expected_cents::bigint then
    raise exception using errcode = 'P0001', message = 'DOKE_CART_CHANGED';
  end if;

  if (select count(*) from public.product_orders where buyer_id = v_actor and status <> 'cancelled') >= 30 then
    raise exception using errcode = 'P0001', message = 'DOKE_ORDER_LIMIT';
  end if;

  select * into v_address from public.delivery_addresses where user_id = v_actor;

  for v_group in
    select p.seller_id, bool_and(p.offers_delivery) as can_deliver, bool_and(p.offers_pickup) as can_pickup,
      max(p.delivery_fee_cents) as fee,
      array_agg(distinct private.place_key(p.city, p.state)) as places,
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

    -- A entrega é local: quem vende leva dentro da própria cidade.
    if v_method = 'delivery' and v_group.places is distinct from array[private.place_key(v_address.city, v_address.state)] then
      raise exception using errcode = 'P0001', message = 'DOKE_DELIVERY_OUT_OF_AREA';
    end if;

    insert into public.product_orders (buyer_id, seller_id, method, status, items_cents, shipping_cents,
      district, city, state, postal_code)
    values (v_actor, v_group.seller_id, v_method,
      'awaiting_payment', v_group.items_cents, case when v_method = 'pickup' then 0 else v_group.fee end,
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

-- Só resta informar o frete de pedido antigo; valor já combinado com quem compra não muda.
create or replace function public.set_product_order_shipping(p_order_id uuid, p_cents integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_cents is null or p_cents not between 0 and 100000 then
    raise exception using errcode = '22023', message = 'DOKE_SHIPPING_INVALID';
  end if;
  update public.product_orders set shipping_cents = p_cents, status = 'awaiting_payment', updated_at = now()
  where id = p_order_id and seller_id = auth.uid() and method = 'delivery' and status = 'awaiting_shipping';
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
end;
$$;

create or replace function private.notify_product_order() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_name text;
begin
  select '@' || username into v_name from public.user_profiles where user_id = new.buyer_id and username <> '';
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (new.seller_id, new.buyer_id, 'product_order', 'system', 'Pedido novo',
          coalesce(v_name, 'Um cliente') || case when new.method = 'pickup'
            then ' fez um pedido e vai retirar.' else ' fez um pedido para entrega.' end,
          'produtos.html?ver=pedidos&aba=vendas', 'Ver pedido');
  return null;
end $$;

commit;
