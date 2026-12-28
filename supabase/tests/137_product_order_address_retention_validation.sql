-- Endereço do cliente: até quando quem vende vê. Termina em rollback.
begin;
do $$
declare v_seller uuid; v_buyer uuid; v_product uuid; v_variant uuid; v_order uuid; n int;
begin
  select u.id into v_seller from public.users u join public.professional_profiles pp on pp.user_id = u.id
   where u.status = 'active' and pp.setup_status = 'active' and public.can_sell_products(u.id) limit 1;
  select u.id into v_buyer from public.users u where u.id <> v_seller and u.status = 'active'
    and u.role not in ('admin', 'support', 'moderator')
    and not exists (select 1 from public.cart_items c where c.user_id = u.id) limit 1;
  if v_seller is null or v_buyer is null then raise exception 'faltam contas de teste'; end if;
  insert into public.products (seller_id, category_id, name, description, city, state, offers_delivery)
  values (v_seller, 'comidas', 'Bolo com endereço', 'Produto usado só neste teste.', 'Salvador', 'BA', true) returning id into v_product;
  insert into public.product_variants (product_id, price_cents, stock) values (v_product, 900, 5) returning id into v_variant;
  update public.products set review_status = 'approved', delivery_fee_cents = 1500 where id = v_product;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  insert into public.delivery_addresses (recipient, postal_code, street, number, district, city, state)
  values ('Pessoa Teste', '41810000', 'Rua das Flores', '10', 'Pituba', 'Salvador', 'BA')
  on conflict (user_id) do update set city = excluded.city, state = excluded.state;
  insert into public.cart_items (variant_id, quantity) values (v_variant, 1);
  perform public.create_product_orders(jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 1, 900)),
    'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('delivery', 1500))));
  select o.id into v_order from public.product_orders o where o.buyer_id = v_buyer and o.status = 'awaiting_payment'
    and exists (select 1 from public.product_order_items i where i.order_id = o.id and i.variant_id = v_variant);
  perform public.pay_product_order_test(v_order, 2400, 'pix');

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  select count(*) into n from public.product_order_addresses where order_id = v_order;
  if n <> 1 then raise exception 'quem vende sem o endereço para entregar'; end if;
  begin
    perform o.postal_code from public.product_orders o where o.id = v_order;
    raise exception 'o CEP continua legível no pedido';
  exception when insufficient_privilege then null; end;

  reset role;
  update public.product_orders set received_at = now() - interval '6 days' where id = v_order;
  set local role authenticated;
  select count(*) into n from public.product_order_addresses where order_id = v_order;
  if n <> 1 then raise exception 'sumiu antes dos 7 dias'; end if;

  reset role;
  update public.product_orders set received_at = now() - interval '8 days' where id = v_order;
  set local role authenticated;
  select count(*) into n from public.product_order_addresses where order_id = v_order;
  if n <> 0 then raise exception 'continua visível depois de 7 dias'; end if;
  select count(*) into n from public.product_orders where id = v_order;
  if n <> 1 then raise exception 'quem vende deixou de ver o pedido'; end if;

  reset role;
  update public.product_orders set refund_requested_at = now(), refund_reason = 'Chegou quebrado' where id = v_order;
  set local role authenticated;
  select count(*) into n from public.product_order_addresses where order_id = v_order;
  if n <> 1 then raise exception 'problema aberto sem o endereço'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  select count(*) into n from public.product_order_addresses where order_id = v_order;
  if n <> 1 then raise exception 'cliente sem o próprio endereço'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  select count(*) into n from public.product_order_addresses where order_id = v_order;
  if n <> 0 then raise exception 'outra pessoa viu o endereço'; end if;
  reset role;
end $$;
rollback;
