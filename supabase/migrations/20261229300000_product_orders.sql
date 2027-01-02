-- Kontrat — Produtos: pedido. Do carrinho sai um pedido por vendedor. Sem pagamento nesta etapa.
-- Preço, desconto, estoque e forma de entrega são conferidos aqui; a tela só diz o total que mostrou.
-- O estoque não é reservado nem baixado: quem baixar é a etapa de pagamento, conferindo de novo.
-- Comprador e vendedor só leem os próprios pedidos; ninguém grava direto nas tabelas.
-- O endereço completo fica só com o comprador; quem vende vê bairro, cidade e CEP para calcular o frete.
-- Reversão: drop table public.product_order_addresses, public.product_order_items, public.product_orders;
--           drop function public.create_product_orders(integer, uuid[]), public.set_product_order_shipping(uuid, integer),
--           public.cancel_product_order(uuid);
begin;

create table public.product_orders (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references public.users(id) on delete cascade,
  seller_id uuid not null references public.users(id) on delete cascade,
  method text not null check (method in ('delivery', 'pickup')),
  status text not null check (status in ('awaiting_shipping', 'awaiting_payment', 'cancelled')),
  items_cents integer not null check (items_cents > 0),
  shipping_cents integer check (shipping_cents between 0 and 100000),
  district text,
  city text,
  state text,
  postal_code text,
  cancelled_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (buyer_id <> seller_id)
);
create index product_orders_buyer_idx on public.product_orders (buyer_id, created_at desc);
create index product_orders_seller_idx on public.product_orders (seller_id, created_at desc);

-- Cópia do que foi pedido: o anúncio pode mudar ou sair depois.
create table public.product_order_items (
  order_id uuid not null references public.product_orders(id) on delete cascade,
  line smallint not null,
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  name text not null,
  variant_label text not null,
  unit_cents integer not null check (unit_cents > 0),
  quantity smallint not null check (quantity between 1 and 99),
  primary key (order_id, line)
);

create table public.product_order_addresses (
  order_id uuid primary key references public.product_orders(id) on delete cascade,
  recipient text not null,
  postal_code text not null,
  street text not null,
  number text not null,
  complement text,
  district text not null,
  city text not null,
  state text not null
);

alter table public.product_orders enable row level security;
alter table public.product_order_items enable row level security;
alter table public.product_order_addresses enable row level security;
revoke all on public.product_orders, public.product_order_items, public.product_order_addresses from public, anon, authenticated;
grant select on public.product_orders, public.product_order_items, public.product_order_addresses to authenticated;

create policy product_orders_read on public.product_orders for select to authenticated
  using ((select auth.uid()) in (buyer_id, seller_id));
create policy product_order_items_read on public.product_order_items for select to authenticated
  using (exists (select 1 from public.product_orders o where o.id = order_id and (select auth.uid()) in (o.buyer_id, o.seller_id)));
create policy product_order_addresses_read on public.product_order_addresses for select to authenticated
  using (exists (select 1 from public.product_orders o where o.id = order_id and o.buyer_id = (select auth.uid())));

create function public.create_product_orders(p_expected_cents integer, p_pickup_sellers uuid[] default '{}')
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
      or s.status <> 'active' or v.stock < c.quantity)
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

-- Só quem vende informa o frete, e pode corrigir enquanto não foi pago.
create function public.set_product_order_shipping(p_order_id uuid, p_cents integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_cents is null or p_cents not between 0 and 100000 then
    raise exception using errcode = '22023', message = 'DOKE_SHIPPING_INVALID';
  end if;
  update public.product_orders set shipping_cents = p_cents, status = 'awaiting_payment', updated_at = now()
  where id = p_order_id and seller_id = auth.uid() and method = 'delivery'
    and status in ('awaiting_shipping', 'awaiting_payment');
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
end;
$$;

create function public.cancel_product_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.product_orders set status = 'cancelled', cancelled_by = auth.uid(), updated_at = now()
  where id = p_order_id and auth.uid() in (buyer_id, seller_id) and status in ('awaiting_shipping', 'awaiting_payment');
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
end;
$$;

revoke all on function public.create_product_orders(integer, uuid[]), public.set_product_order_shipping(uuid, integer),
  public.cancel_product_order(uuid) from public, anon;
grant execute on function public.create_product_orders(integer, uuid[]), public.set_product_order_shipping(uuid, integer),
  public.cancel_product_order(uuid) to authenticated;

commit;
