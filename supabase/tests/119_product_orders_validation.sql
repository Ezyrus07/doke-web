-- Pedido de produto: total conferido no banco, um por vendedor, frete só de quem vende, aviso a quem vende. Termina em rollback.
begin;
do $$
declare v_seller uuid; v_buyer uuid; v_other uuid; v_variant uuid; v_order uuid; n int;
begin
  -- Cria o próprio produto, de quem tem perfil profissional ativo.
  select u.id into v_seller from public.users u join public.professional_profiles pp on pp.user_id = u.id
   where u.status = 'active' and pp.setup_status = 'active' and u.role <> 'admin' limit 1;
  if v_seller is null then raise exception 'falta um profissional de teste'; end if;
  insert into public.products (seller_id, category_id, name, description, city, state, offers_delivery)
  values (v_seller, 'comidas', 'Bolo de pedido', 'Produto usado só neste teste.', 'Salvador', 'BA', true) returning id into v_order;
  insert into public.product_variants (product_id, price_cents, stock) values (v_order, 900, 5) returning id into v_variant;
  update public.products set review_status = 'approved', delivery_fee_cents = 1500 where id = v_order;
  v_order := null;
  select u.id into v_buyer from public.users u where u.id <> v_seller and u.status = 'active'
    and not exists (select 1 from public.cart_items c where c.user_id = u.id)
    and not exists (select 1 from public.product_orders o where o.buyer_id = u.id) limit 1;
  select u.id into v_other from public.users u where u.id not in (v_seller, v_buyer) and u.status = 'active' limit 1;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  begin
    perform public.create_product_orders(jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 2, 900)),
      'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('delivery', 1500))));
    raise exception 'pediu com carrinho vazio';
  exception when raise_exception then if sqlerrm <> 'DOKE_CART_EMPTY' then raise; end if; end;
  insert into public.cart_items (variant_id, quantity) values (v_variant, 2);
  begin
    perform public.create_product_orders(jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 2, 900)),
      'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('delivery', 0))));
    raise exception 'aceitou total diferente';
  exception when raise_exception then if sqlerrm <> 'DOKE_CART_CHANGED' then raise; end if; end;
  insert into public.delivery_addresses (recipient, postal_code, street, number, district, city, state)
  values ('Pessoa Teste', '41810000', 'Rua das Flores', '10', 'Pituba', 'Salvador', 'BA')
  on conflict (user_id) do update set number = excluded.number;
  update public.delivery_addresses set city = 'Feira de Santana' where user_id = v_buyer;
  begin
    perform public.create_product_orders(jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 2, 900)),
      'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('delivery', 1500))));
    raise exception 'aceitou entrega fora da cidade';
  exception when raise_exception then if sqlerrm <> 'DOKE_DELIVERY_OUT_OF_AREA' then raise; end if; end;
  -- Maiúsculas e espaços não mudam a cidade.
  update public.delivery_addresses set city = ' salvador ' where user_id = v_buyer;
  if public.create_product_orders(jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 2, 900)),
      'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('delivery', 1500)))) <> 1 then raise exception 'esperava um pedido'; end if;
  select id into v_order from public.product_orders where status = 'awaiting_payment' and items_cents = 1800 and shipping_cents = 1500;
  if v_order is null then raise exception 'comprador não vê o pedido'; end if;
  select count(*) into n from public.cart_items; if n <> 0 then raise exception 'carrinho não esvaziou'; end if;
  select count(*) into n from public.product_order_addresses; if n <> 1 then raise exception 'comprador sem o endereço'; end if;
  begin
    perform public.set_product_order_shipping(v_order, 0);
    raise exception 'comprador definiu o frete';
  exception when insufficient_privilege then null; end;
  begin
    update public.product_orders set items_cents = 1 where id = v_order;
    raise exception 'mudou o pedido direto';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  select count(*) into n from public.product_orders where id = v_order; if n <> 0 then raise exception 'pedido alheio visível'; end if;
  select count(*) into n from public.product_order_items where order_id = v_order; if n <> 0 then raise exception 'itens alheios visíveis'; end if;
  begin
    perform public.cancel_product_order(v_order);
    raise exception 'cancelou pedido alheio';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  select count(*) into n from public.product_order_items where order_id = v_order; if n <> 1 then raise exception 'quem vende não vê os itens'; end if;
  select count(*) into n from public.product_order_addresses where order_id = v_order; if n <> 0 then raise exception 'rua visível antes de pagar'; end if;
  select count(*) into n from public.notifications
   where type = 'product_order' and user_id = v_seller and actor_id = v_buyer and created_at = now();
  if n <> 1 then raise exception 'quem vende não foi avisado'; end if;
  -- O valor combinado não muda depois do pedido.
  begin
    perform public.set_product_order_shipping(v_order, 9000);
    raise exception 'mudou o frete combinado';
  exception when insufficient_privilege then null; end;
  perform public.cancel_product_order(v_order);
  begin
    perform public.set_product_order_shipping(v_order, 100);
    raise exception 'frete em pedido cancelado';
  exception when insufficient_privilege then null; end;

  set local role anon;
  begin
    perform public.create_product_orders('{}'::jsonb);
    raise exception 'visitante fez pedido';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'product orders: PASS';
end $$;
rollback;
