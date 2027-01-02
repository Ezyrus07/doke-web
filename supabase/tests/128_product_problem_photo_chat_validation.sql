-- Foto do problema e conversa do pedido: quem envia, quem vê, quando a equipe entra. Termina em rollback.
begin;
do $$
declare v_seller uuid; v_buyer uuid; v_staff uuid; v_product uuid; v_variant uuid; v_order uuid; v_photo uuid; v_name text; v_chat uuid; n int;
begin
  select u.id into v_seller from public.users u join public.professional_profiles pp on pp.user_id = u.id
   where u.status = 'active' and pp.setup_status = 'active' and u.role <> 'admin' limit 1;
  if v_seller is null then raise exception 'falta um profissional de teste'; end if;
  insert into public.products (seller_id, category_id, name, description, city, state, offers_delivery)
  values (v_seller, 'comidas', 'Bolo com foto', 'Produto usado só neste teste.', 'Salvador', 'BA', true) returning id into v_product;
  insert into public.product_variants (product_id, price_cents, stock) values (v_product, 900, 5) returning id into v_variant;
  update public.products set review_status = 'approved', delivery_fee_cents = 1500 where id = v_product;
  select u.id into v_buyer from public.users u where u.id <> v_seller and u.status = 'active' and u.role = 'user'
    and not exists (select 1 from public.cart_items c where c.user_id = u.id)
    and not exists (select 1 from public.product_orders o where o.buyer_id = u.id) limit 1;
  if v_buyer is null then
    select u.id into v_buyer from public.users u where u.id <> v_seller and u.status = 'active' and u.role not in ('moderator', 'support', 'admin')
      and not exists (select 1 from public.cart_items c where c.user_id = u.id) limit 1;
  end if;
  select u.id into v_staff from public.users u where u.status = 'active' and u.role = 'admin' limit 1;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  insert into public.cart_items (variant_id, quantity) values (v_variant, 2);
  insert into public.delivery_addresses (recipient, postal_code, street, number, district, city, state)
  values ('Pessoa Teste', '41810000', 'Rua das Flores', '10', 'Pituba', 'Salvador', 'BA')
  on conflict (user_id) do update set city = excluded.city, state = excluded.state;
  perform public.create_product_orders(jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 2, 900)),
    'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('delivery', 1500))));
  select id into v_order from public.product_orders where buyer_id = v_buyer and items_cents = 1800 and status = 'awaiting_payment' order by created_at desc limit 1;

  perform public.pay_product_order_test(v_order, 3300, 'pix');
  v_photo := v_order;
  v_name := v_buyer::text || '/' || v_photo::text;
  begin
    perform public.open_product_order_conversation(v_order);
    raise exception 'conversou sem problema informado';
  exception when raise_exception then if sqlerrm <> 'DOKE_CHAT_NOT_AVAILABLE' then raise; end if; end;
  begin
    perform public.request_product_refund(v_order, 'Chegou quebrado', v_photo);
    raise exception 'aceitou foto que não existe';
  exception when invalid_parameter_value then null; end;
  insert into storage.objects (bucket_id, name) values ('product-problem-media', v_name);
  perform public.request_product_refund(v_order, 'Chegou quebrado', v_photo);
  v_chat := public.open_product_order_conversation(v_order);
  insert into public.messages (conversation_id, sender_id, body) values (v_chat, v_buyer, 'A tampa veio aberta');

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  select count(*) into n from storage.objects where bucket_id = 'product-problem-media' and name = v_name;
  if n <> 1 then raise exception 'quem vende não vê a foto'; end if;
  begin
    insert into storage.objects (bucket_id, name) values ('product-problem-media', v_buyer::text || '/' || gen_random_uuid());
    raise exception 'quem vende enviou na pasta de outro';
  exception when insufficient_privilege then null; end;
  if public.open_product_order_conversation(v_order) <> v_chat then raise exception 'abriu outra conversa'; end if;
  insert into public.messages (conversation_id, sender_id, body) values (v_chat, v_seller, 'Pode mandar outra foto?');
  begin
    perform public.list_product_order_messages(v_order);
    raise exception 'participante usou a leitura da equipe';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  if v_staff not in (v_buyer, v_seller) then
    begin
      perform public.list_product_order_messages(v_order);
      raise exception 'equipe leu antes do pedido de ajuda';
    exception when insufficient_privilege then null; end;
    select count(*) into n from storage.objects where bucket_id = 'product-problem-media' and name = v_name;
    if n <> 0 then raise exception 'equipe viu a foto antes da hora'; end if;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  perform public.answer_product_refund(v_order, false, 'Saiu inteiro daqui');
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  perform public.request_product_refund_help(v_order);

  perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  select count(*) into n from public.list_product_refund_cases() c where c.order_id = v_order and c.photo_path = v_name;
  if n <> 1 then raise exception 'fila sem a foto'; end if;
  select count(*) into n from public.list_product_order_messages(v_order); if n <> 2 then raise exception 'equipe não leu: %', n; end if;
  select count(*) into n from storage.objects where bucket_id = 'product-problem-media' and name = v_name;
  if n <> 1 then raise exception 'equipe não vê a foto'; end if;
  begin
    perform public.open_product_order_conversation(v_order);
    if v_staff not in (v_buyer, v_seller) then raise exception 'equipe abriu a conversa dos dois'; end if;
  exception when insufficient_privilege then null; end;

  set local role anon;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  begin
    perform public.open_product_order_conversation(v_order);
    raise exception 'visitante abriu';
  exception when insufficient_privilege then null; end;
  reset role;
end $$;
rollback;
select 'PASS 128' as resultado, (select count(*) from public.products where name = 'Bolo com foto') as sobras;
