-- Pagamento de teste do pedido de produto: só o comprador, pelo total certo, uma vez; baixa o estoque. Termina em rollback.
begin;
do $$
declare v_seller uuid; v_buyer uuid; v_other uuid; v_variant uuid; v_order uuid; n int;
begin
  select u.id into v_seller from public.users u join public.professional_profiles pp on pp.user_id = u.id
   where u.status = 'active' and pp.setup_status = 'active' and u.role <> 'admin' limit 1;
  if v_seller is null then raise exception 'falta um profissional de teste'; end if;
  insert into public.products (seller_id, category_id, name, description, city, state, offers_delivery)
  values (v_seller, 'comidas', 'Bolo de pagamento', 'Produto usado só neste teste.', 'Salvador', 'BA', true) returning id into v_order;
  insert into public.product_variants (product_id, price_cents, stock) values (v_order, 900, 5) returning id into v_variant;
  update public.products set review_status = 'approved', delivery_fee_cents = 1500 where id = v_order;
  v_order := null;
  select u.id into v_buyer from public.users u where u.id <> v_seller and u.status = 'active'
    and not exists (select 1 from public.cart_items c where c.user_id = u.id)
    and not exists (select 1 from public.product_orders o where o.buyer_id = u.id) limit 1;
  select u.id into v_other from public.users u where u.id not in (v_seller, v_buyer) and u.status = 'active' limit 1;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  insert into public.cart_items (variant_id, quantity) values (v_variant, 2);
  insert into public.delivery_addresses (recipient, postal_code, street, number, district, city, state)
  values ('Pessoa Teste', '41810000', 'Rua das Flores', '10', 'Pituba', 'Salvador', 'BA')
  on conflict (user_id) do update set city = excluded.city, state = excluded.state;
  perform public.create_product_orders(jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 2, 900)),
      'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('delivery', 1500))));
  select id into v_order from public.product_orders where buyer_id = v_buyer and items_cents = 1800;

  begin
    perform public.pay_product_order_test(v_order, 1800, 'pix');
    raise exception 'pagou com valor errado';
  exception when raise_exception then if sqlerrm <> 'DOKE_ORDER_CHANGED' then raise; end if; end;
  begin
    perform public.pay_product_order_test(v_order, 3300, 'dinheiro');
    raise exception 'aceitou forma inválida';
  exception when invalid_parameter_value then null; end;
  begin
    update public.product_orders set status = 'paid' where id = v_order;
    raise exception 'marcou pago direto';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  begin
    perform public.pay_product_order_test(v_order, 3300, 'pix');
    raise exception 'quem vende pagou';
  exception when insufficient_privilege then null; end;
  select count(*) into n from public.product_order_addresses where order_id = v_order; if n <> 0 then raise exception 'rua visível antes de pagar'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  begin
    perform public.pay_product_order_test(v_order, 3300, 'pix');
    raise exception 'outra pessoa pagou';
  exception when insufficient_privilege then null; end;

  -- Anúncio retirado depois do pedido não pode ser pago.
  reset role;
  update public.products set review_status = 'removed' where id = (select product_id from public.product_order_items where order_id = v_order);
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  begin
    perform public.pay_product_order_test(v_order, 3300, 'pix');
    raise exception 'pagou anúncio retirado';
  exception when raise_exception then if sqlerrm <> 'DOKE_ORDER_NOT_PAYABLE' then raise; end if; end;
  reset role;
  update public.products set review_status = 'approved' where id = (select product_id from public.product_order_items where order_id = v_order);
  set local role authenticated;

  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  perform public.pay_product_order_test(v_order, 3300, 'pix');
  perform public.pay_product_order_test(v_order, 3300, 'pix');
  select count(*) into n from public.product_orders where id = v_order and status = 'paid' and payment_method = 'sandbox_pix' and paid_at is not null;
  if n <> 1 then raise exception 'não ficou pago'; end if;
  begin
    perform public.cancel_product_order(v_order);
    raise exception 'cancelou pedido pago';
  exception when insufficient_privilege then null; end;
  reset role;
  select stock into n from public.product_variants where id = v_variant;
  if n <> 3 then raise exception 'estoque errado: %', n; end if;
  set local role authenticated;

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  select count(*) into n from public.product_order_addresses where order_id = v_order; if n <> 1 then raise exception 'quem vende sem o endereço do pedido pago'; end if;
  select count(*) into n from public.notifications where user_id = v_seller and title = 'Pedido pago (teste)' and created_at = now();
  if n <> 1 then raise exception 'quem vende não foi avisado uma vez'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  select count(*) into n from public.product_order_addresses where order_id = v_order; if n <> 0 then raise exception 'endereço alheio visível'; end if;

  set local role anon;
  begin
    perform public.pay_product_order_test(v_order, 3300, 'pix');
    raise exception 'visitante pagou';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'product order test payment: PASS';
end $$;
rollback;
