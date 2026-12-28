-- Run after the catalog and checkout migrations with synthetic active accounts.
begin;

-- Model a catalog change and a new cart line between validation and persistence.
create function pg_temp.checkout_snapshot_interleave() returns trigger language plpgsql as $$
begin
  update public.product_variants set price_cents = 1900
    where id = current_setting('kontrat.fixture_checkout_variant')::uuid;
  insert into public.cart_items (user_id, variant_id, quantity)
    values (new.buyer_id, current_setting('kontrat.fixture_checkout_next_variant')::uuid, 1);
  return new;
end;
$$;
create trigger checkout_snapshot_fixture after insert on public.product_orders
  for each row execute function pg_temp.checkout_snapshot_interleave();

do $$
declare
  seller uuid;
  buyer uuid;
  outsider uuid;
  product uuid;
  variant uuid;
  next_variant uuid;
  checkout jsonb;
  v_order_id uuid;
begin
  select u.id into seller from public.users u
    where u.role <> 'admin' and public.can_sell_products(u.id) order by u.id limit 1;
  select u.id into buyer from public.users u
    where u.id <> seller and u.status = 'active'
      and not exists (select 1 from public.cart_items c where c.user_id = u.id)
      and not exists (select 1 from public.product_orders o where o.buyer_id = u.id) order by u.id limit 1;
  select u.id into outsider from public.users u
    where u.id not in (seller, buyer) and u.status = 'active'
      and not exists (select 1 from public.cart_items c where c.user_id = u.id) order by u.id limit 1;
  if seller is null or buyer is null or outsider is null then raise exception 'missing synthetic accounts'; end if;

  insert into public.products (seller_id, category_id, name, description, city, state, offers_pickup, offers_delivery)
    values (seller, 'comidas', 'Produto de teste', 'Fixture descartável de pedido.', 'Salvador', 'BA', true, false)
    returning id into product;
  insert into public.product_variants (product_id, label, price_cents, stock)
    values (product, 'Primeira', 900, 10) returning id into variant;
  insert into public.product_variants (product_id, label, price_cents, stock)
    values (product, 'Segunda', 900, 10) returning id into next_variant;
  update public.products set review_status = 'approved' where id = product;
  insert into public.cart_items (user_id, variant_id, quantity) values (buyer, variant, 2);
  perform set_config('kontrat.fixture_checkout_variant', variant::text, true);
  perform set_config('kontrat.fixture_checkout_next_variant', next_variant::text, true);

  checkout := jsonb_build_object('items', jsonb_build_array(jsonb_build_array(variant, 2, 900)),
      'shipping', jsonb_build_object(seller::text, jsonb_build_array('pickup', 0)));
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', outsider, 'role', 'authenticated')::text, true);
  begin
    perform public.create_product_orders(checkout);
    raise exception 'checkout accepted another buyer cart';
  exception when raise_exception then
    if sqlerrm <> 'DOKE_CART_EMPTY' then raise; end if;
  end;
  if exists (select 1 from public.cart_items where user_id = buyer) then raise exception 'cart RLS failed'; end if;

  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin
    perform public.create_product_orders(checkout);
    raise exception 'anonymous checkout accepted';
  exception when insufficient_privilege then null;
  end;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  begin
    perform public.create_product_orders(jsonb_set(checkout, '{items,0,0}', to_jsonb(next_variant)));
    raise exception 'checkout accepted a different item at the same price';
  exception when raise_exception then
    if sqlerrm <> 'DOKE_CART_CHANGED' then raise; end if;
  end;
  begin
    perform public.create_product_orders(jsonb_set(checkout, array['shipping', seller::text, '0'], '"delivery"'));
    raise exception 'checkout silently switched unavailable delivery to pickup';
  exception when raise_exception then
    if sqlerrm <> 'DOKE_ORDER_METHOD_UNAVAILABLE' then raise; end if;
  end;

  if public.create_product_orders(checkout) <> 1 then raise exception 'expected one order'; end if;
  select o.id into v_order_id from public.product_orders o
    where o.buyer_id = buyer and o.items_cents = 1800 and o.shipping_cents = 0 and o.method = 'pickup';
  if v_order_id is null or not exists (select 1 from public.product_order_items i
    where i.order_id = v_order_id and i.variant_id = variant and i.unit_cents = 900 and i.quantity = 2)
    then raise exception 'persisted order disagrees with the checked snapshot'; end if;
  if (select count(*) from public.cart_items where user_id = buyer) <> 1
     or not exists (select 1 from public.cart_items where user_id = buyer and variant_id = next_variant)
    then raise exception 'checkout deleted a line added after the snapshot'; end if;
  reset role;
end;
$$;

rollback;
