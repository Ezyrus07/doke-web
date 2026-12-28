-- Frete informado: quem compra é avisado uma vez por valor novo; quem vende não. Termina em rollback.
begin;
do $$
declare v_seller uuid; v_buyer uuid; v_other uuid; v_variant uuid; v_total int; v_order uuid; n int;
begin
  -- Cria o próprio produto, de quem tem perfil profissional ativo.
  select u.id into v_seller from public.users u join public.professional_profiles pp on pp.user_id = u.id
   where u.status = 'active' and pp.setup_status = 'active' and u.role <> 'admin' limit 1;
  if v_seller is null then raise exception 'falta um profissional de teste'; end if;
  insert into public.products (seller_id, category_id, name, description, city, state, offers_delivery)
  values (v_seller, 'comidas', 'Bolo de pedido', 'Produto usado só neste teste.', 'Salvador', 'BA', true) returning id into v_order;
  insert into public.product_variants (product_id, price_cents, stock) values (v_order, 900, 5) returning id into v_variant;
  update public.products set review_status = 'approved' where id = v_order;
  v_total := 1800; v_order := null;
  select u.id into v_buyer from public.users u where u.id <> v_seller and u.status = 'active'
    and not exists (select 1 from public.cart_items c where c.user_id = u.id)
    and not exists (select 1 from public.product_orders o where o.buyer_id = u.id) limit 1;
  select u.id into v_other from public.users u where u.id not in (v_seller, v_buyer) and u.status = 'active' limit 1;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  begin
    perform public.create_product_orders(jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 2, 900)),
      'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('delivery', 0))));
    raise exception 'pediu com carrinho vazio';
  exception when raise_exception then if sqlerrm <> 'DOKE_CART_EMPTY' then raise; end if; end;
  insert into public.cart_items (variant_id, quantity) values (v_variant, 2);
  begin
    perform public.create_product_orders(jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 2, 899)),
      'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('delivery', 0))));
    raise exception 'aceitou total diferente';
  exception when raise_exception then if sqlerrm <> 'DOKE_CART_CHANGED' then raise; end if; end;
  insert into public.delivery_addresses (recipient, postal_code, street, number, district, city, state)
  values ('Pessoa Teste', '41810000', 'Rua das Flores', '10', 'Pituba', 'Salvador', 'BA')
  on conflict (user_id) do update set number = excluded.number;
  if public.create_product_orders(jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 2, 900)),
      'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('delivery', 0)))) <> 1 then raise exception 'esperava um pedido'; end if;
  select id into v_order from public.product_orders where buyer_id = v_buyer and items_cents = v_total;
  if v_order is null then raise exception 'comprador não vê o pedido'; end if;
  -- Pedido antigo: nasceu sem o valor da entrega.
  reset role;
  update public.product_orders set status = 'awaiting_shipping', shipping_cents = null where id = v_order;
  set local role authenticated;
  select count(*) into n from public.cart_items; if n <> 0 then raise exception 'carrinho não esvaziou'; end if;
  select count(*) into n from public.product_order_addresses; if n <> 1 then raise exception 'comprador sem o endereço'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  perform public.set_product_order_shipping(v_order, 1500);
  select count(*) into n from public.notifications where type = 'product_order' and user_id = v_buyer and created_at = now();
  if n <> 0 then raise exception 'quem vende enxerga o aviso de quem compra'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  select count(*) into n from public.notifications
   where type = 'product_order' and user_id = v_buyer and actor_id = v_seller and created_at = now()
     and title = 'Frete informado' and body like '% informou o frete: R$ 15,00.';
  if n <> 1 then raise exception 'quem compra não foi avisado uma vez'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  reset role;
  update public.product_orders set shipping_cents = 0 where id = v_order;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  select count(*) into n from public.notifications
   where type = 'product_order' and user_id = v_buyer and created_at = now() and title = 'O frete mudou' and body like '% frete grátis%';
  if n <> 1 then raise exception 'mudança de frete sem aviso'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  select count(*) into n from public.notifications where user_id = v_buyer;
  if n <> 0 then raise exception 'aviso alheio visível'; end if;
  reset role;
  raise notice 'product order shipping notice: PASS';
end $$;
rollback;
