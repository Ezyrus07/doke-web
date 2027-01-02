-- A cota de checkout conta pendências e disputas em aberto.
-- Reversão: restaurar create_product_orders(jsonb) de 20261230010000.
begin;

-- Checkout accepts confirmation of a snapshot, never price or stock authority.
-- The RPC reads only the active caller's cart and address. Direct order writes
-- remain unavailable under the existing grants and participant RLS policies.
create or replace function public.create_product_orders(p_checkout jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_address public.delivery_addresses;
  v_snapshot jsonb;
  v_expected_items jsonb;
  v_shipping jsonb;
  v_group record;
  v_order uuid;
  v_method text;
  v_count integer := 0;
begin
  -- One checkout per buyer at a time, including the open-order count.
  perform 1 from public.users where id = v_actor and status = 'active' for no key update;
  if not found then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_AUTH_REQUIRED';
  end if;

  with locked_cart as materialized (
    select c.variant_id, c.quantity, c.created_at
    from public.cart_items c
    where c.user_id = v_actor
    order by c.variant_id
    for update of c
  ), snapshot as (
    select c.variant_id, c.quantity, c.created_at, p.id as product_id, p.seller_id,
      p.name, v.label, p.offers_delivery, p.offers_pickup,
      p.delivery_fee_cents as fee, private.place_key(p.city, p.state) as place,
      round(v.price_cents * (100 - p.discount_percent) / 100.0)::integer as unit_cents,
      (p.review_status = 'approved' and not p.paused and p.seller_id <> v_actor
        and public.can_sell_products(p.seller_id) and v.stock >= c.quantity) as available
    from locked_cart c
    left join public.product_variants v on v.id = c.variant_id
    left join public.products p on p.id = v.product_id
  )
  select jsonb_agg(to_jsonb(s) order by s.variant_id),
    jsonb_agg(jsonb_build_array(s.variant_id, s.quantity, s.unit_cents) order by s.variant_id)
    into v_snapshot, v_expected_items
    from snapshot s;

  if v_snapshot is null then
    raise exception using errcode = 'P0001', message = 'DOKE_CART_EMPTY';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(v_snapshot) s(available boolean) where s.available is not true
  ) then
    raise exception using errcode = 'P0001', message = 'DOKE_CART_UNAVAILABLE';
  end if;
  v_shipping := p_checkout -> 'shipping';
  if v_expected_items is distinct from p_checkout -> 'items'
      or jsonb_typeof(v_shipping) is distinct from 'object' then
    raise exception using errcode = 'P0001', message = 'DOKE_CART_CHANGED';
  end if;

  select * into v_address from public.delivery_addresses where user_id = v_actor;
  if (
    select count(*) from public.product_orders o
    where o.buyer_id = v_actor and (
      o.status in ('awaiting_shipping', 'awaiting_payment')
      or (o.status = 'paid' and (
        o.received_at is null
        or (
          o.team_decided_at is null
          and ((o.refund_requested_at is not null and o.refund_declined_at is null)
            or o.team_requested_at is not null)
        )
      ))
    )
  )
      + (select count(distinct s.seller_id) from jsonb_to_recordset(v_snapshot) s(seller_id uuid)) > 30 then
    raise exception using errcode = 'P0001', message = 'DOKE_ORDER_LIMIT';
  end if;

  for v_group in
    select seller_id, bool_and(offers_delivery) as can_deliver, bool_and(offers_pickup) as can_pickup,
      coalesce(max(fee), 0) as fee, array_agg(distinct place) as places,
      sum(unit_cents::bigint * quantity) as items_cents
    from jsonb_to_recordset(v_snapshot) s(seller_id uuid, offers_delivery boolean,
      offers_pickup boolean, fee integer, place text, unit_cents integer, quantity integer)
    group by seller_id
    order by seller_id
  loop
    v_method := v_shipping -> v_group.seller_id::text ->> 0;
    if v_method is null or v_method not in ('pickup', 'delivery')
       or (v_method = 'pickup' and not v_group.can_pickup)
       or (v_method = 'delivery' and not v_group.can_deliver) then
      raise exception using errcode = 'P0001', message = 'DOKE_ORDER_METHOD_UNAVAILABLE';
    end if;
    if v_method = 'pickup' then v_group.fee := 0; end if;
    if (v_shipping -> v_group.seller_id::text) is distinct from jsonb_build_array(v_method, v_group.fee) then
      raise exception using errcode = 'P0001', message = 'DOKE_CART_CHANGED';
    end if;
    if v_group.items_cents + v_group.fee > 2147483647 then
      raise exception using errcode = 'P0001', message = 'DOKE_ORDER_TOTAL_LIMIT';
    end if;
    if v_method = 'delivery' and v_address.user_id is null then
      raise exception using errcode = 'P0001', message = 'DOKE_ADDRESS_REQUIRED';
    end if;
    if v_method = 'delivery' and v_group.places is distinct from array[private.place_key(v_address.city, v_address.state)] then
      raise exception using errcode = 'P0001', message = 'DOKE_DELIVERY_OUT_OF_AREA';
    end if;

    insert into public.product_orders (buyer_id, seller_id, method, status, items_cents, shipping_cents,
      district, city, state, postal_code)
    values (v_actor, v_group.seller_id, v_method, 'awaiting_payment', v_group.items_cents, v_group.fee,
      case when v_method = 'delivery' then v_address.district end,
      case when v_method = 'delivery' then v_address.city end,
      case when v_method = 'delivery' then v_address.state end,
      case when v_method = 'delivery' then v_address.postal_code end)
    returning id into v_order;

    insert into public.product_order_items (order_id, line, product_id, variant_id, name, variant_label, unit_cents, quantity)
    select v_order, row_number() over (order by s.created_at, s.variant_id),
      s.product_id, s.variant_id, s.name, s.label, s.unit_cents, s.quantity
    from jsonb_to_recordset(v_snapshot) s(seller_id uuid, created_at timestamptz, product_id uuid,
      variant_id uuid, name text, label text, unit_cents integer, quantity integer)
    where s.seller_id = v_group.seller_id;

    if v_method = 'delivery' then
      insert into public.product_order_addresses
      values (v_order, v_address.recipient, v_address.postal_code, v_address.street, v_address.number,
        v_address.complement, v_address.district, v_address.city, v_address.state);
    end if;
    v_count := v_count + 1;
  end loop;

  if (select count(*) from jsonb_object_keys(v_shipping)) <> v_count then
    raise exception using errcode = 'P0001', message = 'DOKE_CART_CHANGED';
  end if;
  delete from public.cart_items c using jsonb_to_recordset(v_snapshot) s(variant_id uuid)
    where c.user_id = v_actor and c.variant_id = s.variant_id;
  return v_count;
end;
$$;

revoke all on function public.create_product_orders(jsonb) from public, anon, authenticated;
grant execute on function public.create_product_orders(jsonb) to authenticated;

commit;
