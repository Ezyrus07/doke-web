-- Punição de quem vende: o que conta, quando pausa, quem vê e quem libera. Termina em rollback.
begin;
do $$
declare v_seller uuid; v_buyer uuid; v_staff uuid; v_service uuid := gen_random_uuid(); v_version uuid := gen_random_uuid();
  v_product uuid; v_variant uuid; v_order uuid; v_pedido uuid; v_dispute uuid; n int; i int;
begin
  select u.id into v_seller from public.users u join public.professional_profiles pp on pp.user_id = u.id
   where u.status = 'active' and pp.setup_status = 'active' and u.role <> 'admin' limit 1;
  select u.id into v_buyer from public.users u where u.id <> v_seller and u.status = 'active'
    and u.role not in ('admin', 'support', 'moderator')
    and not exists (select 1 from public.cart_items c where c.user_id = u.id) limit 1;
  select u.id into v_staff from public.users u where u.status = 'active' and u.role = 'admin' limit 1;
  if v_seller is null or v_buyer is null or v_staff is null then raise exception 'faltam contas de teste'; end if;
  delete from public.seller_penalties where user_id = v_seller;
  delete from public.seller_suspensions where user_id = v_seller;

  insert into public.services (id, professional_id, title, slug, description, price_mode, price_cents, currency,
    status, moderation_status, city, state)
  values (v_service, v_seller, 'Serviço punido', 'punido-' || v_service, 'Serviço usado só neste teste.',
    'fixed', 12500, 'BRL', 'published', 'published', 'Salvador', 'BA');
  insert into public.service_versions (id, service_id, professional_id, version_number, source, change_class,
    review_status, snapshot, change_summary, submitted_at, reviewed_at, risk_flags, classification_reasons, visibility_action)
  values (v_version, v_service, v_seller, 1, 'create', 'critical', 'approved', '{"title":"Serviço punido","priceValue":125}',
    '{}', now(), now(), '[]', '[]', 'not_public_until_approved');
  perform set_config('doke.service_moderation_apply', 'on', true);
  update public.services set approved_version_id = v_version, status = 'published', moderation_status = 'published' where id = v_service;
  perform set_config('doke.service_moderation_apply', '', true);

  insert into public.products (seller_id, category_id, name, description, city, state, offers_delivery)
  values (v_seller, 'comidas', 'Bolo punido', 'Produto usado só neste teste.', 'Salvador', 'BA', true) returning id into v_product;
  insert into public.product_variants (product_id, price_cents, stock) values (v_product, 900, 9) returning id into v_variant;
  update public.products set review_status = 'approved', delivery_fee_cents = 1500 where id = v_product;

  -- Reembolso feito por quem vende não conta.
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  insert into public.delivery_addresses (recipient, postal_code, street, number, district, city, state)
  values ('Pessoa Teste', '41810000', 'Rua das Flores', '10', 'Pituba', 'Salvador', 'BA')
  on conflict (user_id) do update set city = excluded.city, state = excluded.state;
  for i in 1..2 loop
    insert into public.cart_items (variant_id, quantity) values (v_variant, 1);
    perform public.create_product_orders(jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 1, 900)),
    'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('delivery', 1500))));
    select o.id into v_order from public.product_orders o where o.buyer_id = v_buyer and o.status = 'awaiting_payment'
      and exists (select 1 from public.product_order_items it where it.order_id = o.id and it.variant_id = v_variant);
    perform public.pay_product_order_test(v_order, 2400, 'pix');
    perform public.request_product_refund(v_order, 'Chegou quebrado');
    perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
    perform public.answer_product_refund(v_order, i = 1, case when i = 2 then 'Saiu inteiro daqui' end);
    perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  end loop;
  select count(*) into n from public.seller_penalties;
  if n <> 0 then raise exception 'reembolso por conta própria contou'; end if;

  -- A equipe decide a favor do cliente: 1º aviso.
  perform public.request_product_refund_help(v_order);
  perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  perform public.decide_product_refund_case(v_order, true, '');
  reset role;
  select count(*) into n from public.seller_penalties where user_id = v_seller;
  if n <> 1 or not public.can_sell_products(v_seller) then raise exception 'primeiro aviso errado: %', n; end if;

  -- Contestações de serviço: a 2ª avisa, a 3ª pausa.
  for i in 1..2 loop
    insert into public.orders (client_id, professional_id, service_id, title, status)
    values (v_buyer, v_seller, v_service, 'Pedido contestado', 'disputed') returning id into v_pedido;
    insert into public.payment_disputes (order_id, client_id, professional_id, opened_by, reason)
    values (v_pedido, v_buyer, v_seller, v_buyer, 'Contestação de teste') returning id into v_dispute;
    update public.payment_disputes set status = 'refunded', resolved_by = v_staff, resolved_at = now() where id = v_dispute;
    if i = 1 and not public.can_sell_products(v_seller) then raise exception 'pausou no segundo'; end if;
  end loop;
  if public.can_sell_products(v_seller) then raise exception 'não pausou no terceiro'; end if;
  select count(*) into n from public.services where id = v_service and status = 'paused';
  if n <> 1 then raise exception 'anúncio continuou no ar'; end if;

  -- Pausado não reativa o anúncio nem libera a si mesmo.
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  perform set_config('doke.service_moderation_apply', 'on', true);
  begin
    update public.services set status = 'published' where id = v_service;
    raise exception 'reativou pausado';
  exception when insufficient_privilege then null; end;
  set local role authenticated;
  select count(*) into n from public.products where id = v_product;
  if n <> 1 then raise exception 'dono deixou de ver o produto'; end if;
  select count(*) into n from public.seller_suspensions;
  if n <> 1 then raise exception 'dono não vê a própria pausa'; end if;
  begin
    perform public.list_seller_penalties();
    raise exception 'quem vende viu a lista';
  exception when insufficient_privilege then null; end;
  begin
    perform public.lift_seller_suspension(v_seller);
    raise exception 'quem vende liberou a si mesmo';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.seller_penalties;
    raise exception 'apagou o aviso';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  select count(*) into n from public.products where id = v_product;
  if n <> 0 then raise exception 'produto pausado continua à venda'; end if;
  select count(*) into n from public.seller_penalties;
  if n <> 0 then raise exception 'outra pessoa viu os avisos'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  select l.warnings into n from public.list_seller_penalties() l where l.user_id = v_seller and l.suspended_at is not null;
  if n is distinct from 3 then raise exception 'lista errada: %', n; end if;
  perform public.lift_seller_suspension(v_seller);
  reset role;
  if not public.can_sell_products(v_seller) then raise exception 'não liberou'; end if;
  select count(*) into n from public.services where id = v_service and status = 'published';
  if n <> 1 then raise exception 'anúncio não voltou'; end if;

  set local role anon;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  begin
    perform public.lift_seller_suspension(v_seller);
    raise exception 'visitante liberou';
  exception when insufficient_privilege then null; end;
  reset role;
end $$;
rollback;
select 'PASS 130' as resultado, (select count(*) from public.products where name = 'Bolo punido') as sobras;
