-- Recebimento e avaliação de produto: só quem comprou e recebeu, uma vez, com foto própria. Termina em rollback.
begin;
do $$
declare v_seller uuid; v_buyer uuid; v_other uuid; v_product uuid; v_variant uuid; v_order uuid; v_photo uuid := gen_random_uuid(); n int;
begin
  select u.id into v_seller from public.users u join public.professional_profiles pp on pp.user_id = u.id
   where u.status = 'active' and pp.setup_status = 'active' and u.role <> 'admin' limit 1;
  if v_seller is null then raise exception 'falta um profissional de teste'; end if;
  insert into public.products (seller_id, category_id, name, description, city, state, offers_delivery)
  values (v_seller, 'comidas', 'Bolo avaliado', 'Produto usado só neste teste.', 'Salvador', 'BA', true) returning id into v_product;
  insert into public.product_variants (product_id, price_cents, stock) values (v_product, 900, 5) returning id into v_variant;
  update public.products set review_status = 'approved', delivery_fee_cents = 1500 where id = v_product;
  select u.id into v_buyer from public.users u where u.id <> v_seller and u.status = 'active'
    and not exists (select 1 from public.cart_items c where c.user_id = u.id)
    and not exists (select 1 from public.product_orders o where o.buyer_id = u.id) limit 1;
  select u.id into v_other from public.users u where u.id not in (v_seller, v_buyer) and u.status = 'active' limit 1;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  insert into public.cart_items (variant_id, quantity) values (v_variant, 1);
  insert into public.delivery_addresses (recipient, postal_code, street, number, district, city, state)
  values ('Pessoa Teste', '41810000', 'Rua das Flores', '10', 'Pituba', 'Salvador', 'BA')
  on conflict (user_id) do update set city = excluded.city, state = excluded.state;
  perform public.create_product_orders(jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 1, 900)),
      'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('delivery', 1500))));
  select id into v_order from public.product_orders where buyer_id = v_buyer and items_cents = 900;

  begin
    perform public.confirm_product_received(v_order);
    raise exception 'recebeu sem pagar';
  exception when raise_exception then if sqlerrm <> 'DOKE_ORDER_NOT_PAID' then raise; end if; end;
  perform public.pay_product_order_test(v_order, 2400, 'pix');
  begin
    perform public.rate_product(v_order, v_product, 5, null, '{}');
    raise exception 'avaliou antes de receber';
  exception when raise_exception then if sqlerrm <> 'DOKE_ORDER_NOT_RECEIVED' then raise; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  begin
    perform public.confirm_product_received(v_order);
    raise exception 'quem vende confirmou';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  perform public.confirm_product_received(v_order);
  perform public.confirm_product_received(v_order);

  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  begin
    perform public.rate_product(v_order, v_product, 5, null, '{}');
    raise exception 'outra pessoa avaliou';
  exception when insufficient_privilege then null; end;
  begin
    insert into storage.objects (bucket_id, name) values ('product-review-media', v_buyer::text || '/' || v_photo::text);
    raise exception 'enviou foto na pasta de outra pessoa';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  begin
    insert into public.product_reviews (order_id, product_id, reviewer_id, rating) values (v_order, v_product, v_buyer, 5);
    raise exception 'gravou direto';
  exception when insufficient_privilege then null; end;
  begin
    perform public.rate_product(v_order, v_product, 6, null, '{}');
    raise exception 'nota 6';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.rate_product(v_order, v_product, 5, null, array[v_photo]);
    raise exception 'foto que não existe';
  exception when invalid_parameter_value then null; end;
  insert into storage.objects (bucket_id, name) values ('product-review-media', v_buyer::text || '/' || v_photo::text);
  perform public.rate_product(v_order, v_product, 4, '  Chegou bem.  ', array[v_photo]);
  begin
    perform public.rate_product(v_order, v_product, 1, null, '{}');
    raise exception 'avaliou duas vezes';
  exception when raise_exception then if sqlerrm <> 'DOKE_REVIEW_EXISTS' then raise; end if; end;

  set local role anon;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select count(*) into n from public.product_reviews where product_id = v_product and comment = 'Chegou bem.';
  if n <> 1 then raise exception 'visitante não vê a avaliação'; end if;
  select count(*) into n from storage.objects where bucket_id = 'product-review-media' and name = v_buyer::text || '/' || v_photo::text;
  if n <> 1 then raise exception 'visitante não vê a foto'; end if;
  begin
    perform public.rate_product(v_order, v_product, 5, null, '{}');
    raise exception 'visitante avaliou';
  exception when insufficient_privilege then null; end;
  reset role;
  update public.products set review_status = 'removed' where id = v_product;
  set local role anon;
  select count(*) into n from public.product_reviews where product_id = v_product;
  if n <> 0 then raise exception 'avaliação de produto retirado continua à mostra'; end if;
  reset role;
  select count(*) into n from public.notifications where user_id = v_seller and title in ('Produto recebido', 'Nova avaliação') and created_at = now();
  if n <> 2 then raise exception 'avisos errados: %', n; end if;
end $$;
rollback;
select 'PASS 125' as resultado, (select count(*) from public.products where name = 'Bolo avaliado') as sobras;
