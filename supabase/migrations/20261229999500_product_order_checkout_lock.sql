-- Fazer pedido: o que é gravado é o que a pessoa viu, mesmo com mudanças ao mesmo tempo.
-- Só troca a função; nenhuma tabela, permissão ou dado muda (create or replace mantém os grants).
-- Reversão: recriar create_product_orders (20261229900000).
begin;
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
  v_orders uuid[] := '{}';
begin
  if v_actor is null or not exists (select 1 from public.users where id = v_actor and status = 'active') then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_AUTH_REQUIRED';
  end if;
  -- Trava o carrinho: um segundo toque espera o primeiro e encontra o carrinho vazio.
  perform 1 from public.cart_items where user_id = v_actor for update;
  if not found then raise exception using errcode = 'P0001', message = 'DOKE_CART_EMPTY'; end if;
  -- Segura os anúncios até o pedido ser gravado: preço, desconto, frete e cidade não mudam no meio.
  perform 1 from public.cart_items c
    join public.product_variants v on v.id = c.variant_id
    join public.products p on p.id = v.product_id
   where c.user_id = v_actor order by v.id for share of v, p;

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
    v_orders := v_orders || v_order;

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

  -- Um item posto no carrinho durante o pedido entraria sem estar no total que a pessoa viu.
  if (select sum(i.unit_cents * i.quantity) from public.product_order_items i where i.order_id = any (v_orders))
     + (select sum(o.shipping_cents) from public.product_orders o where o.id = any (v_orders))
     is distinct from p_expected_cents::bigint then
    raise exception using errcode = 'P0001', message = 'DOKE_CART_CHANGED';
  end if;

  delete from public.cart_items where user_id = v_actor
    and variant_id in (select i.variant_id from public.product_order_items i where i.order_id = any (v_orders));
  return v_count;
end;
$$;
commit;
