-- Ajuda da equipe no problema de um pedido: quem pede, quem decide, quem é contatado. Termina em rollback.
begin;
do $$
declare v_seller uuid; v_buyer uuid; v_staff uuid; v_product uuid; v_variant uuid; v_order uuid; v_ticket uuid; n int;
begin
  select u.id into v_seller from public.users u join public.professional_profiles pp on pp.user_id = u.id
   where u.status = 'active' and pp.setup_status = 'active' and u.role <> 'admin' limit 1;
  if v_seller is null then raise exception 'falta um profissional de teste'; end if;
  insert into public.products (seller_id, category_id, name, description, city, state, offers_delivery)
  values (v_seller, 'comidas', 'Bolo em disputa', 'Produto usado só neste teste.', 'Salvador', 'BA', true) returning id into v_product;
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
  begin
    perform public.request_product_refund_help(v_order);
    raise exception 'chamou a equipe sem problema informado';
  exception when raise_exception then if sqlerrm <> 'DOKE_REFUND_HELP_NOT_AVAILABLE' then raise; end if; end;
  perform public.request_product_refund(v_order, 'Chegou quebrado');
  begin
    perform public.request_product_refund_help(v_order);
    raise exception 'chamou a equipe antes da hora';
  exception when raise_exception then if sqlerrm <> 'DOKE_REFUND_HELP_NOT_AVAILABLE' then raise; end if; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  perform public.answer_product_refund(v_order, false, 'Saiu inteiro daqui');
  begin
    perform public.request_product_refund_help(v_order);
    raise exception 'quem vende chamou a equipe';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  perform public.request_product_refund_help(v_order);
  perform public.request_product_refund_help(v_order);
  begin
    perform public.list_product_refund_cases();
    raise exception 'cliente viu a fila';
  exception when insufficient_privilege then null; end;
  begin
    perform public.decide_product_refund_case(v_order, true, '');
    raise exception 'cliente decidiu';
  exception when insufficient_privilege then null; end;
  begin
    perform public.open_product_support_ticket(v_order, 'seller');
    raise exception 'cliente abriu atendimento';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  select count(*) into n from public.list_product_refund_cases() c where c.order_id = v_order;
  if n <> 1 then raise exception 'fila errada: %', n; end if;
  v_ticket := public.open_product_support_ticket(v_order, 'buyer');
  if v_ticket is distinct from public.open_product_support_ticket(v_order, 'buyer') then raise exception 'atendimento duplicado'; end if;
  perform public.reply_support_ticket(v_ticket, 'Pode mandar mais detalhes?');
  begin
    perform public.decide_product_refund_case(v_order, false, '');
    raise exception 'manteve a recusa sem motivo';
  exception when invalid_parameter_value then null; end;
  perform public.decide_product_refund_case(v_order, true, '');
  begin
    perform public.decide_product_refund_case(v_order, true, '');
    raise exception 'decidiu duas vezes';
  exception when raise_exception then if sqlerrm <> 'DOKE_REFUND_NOT_AVAILABLE' then raise; end if; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  if public.get_support_ticket(v_ticket)->>'mine' <> 'true' then raise exception 'cliente não lê o atendimento'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  begin
    perform public.get_support_ticket(v_ticket);
    raise exception 'o outro lado leu o atendimento';
  exception when insufficient_privilege then null; end;

  set local role anon;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  begin
    perform public.request_product_refund_help(v_order);
    raise exception 'visitante chamou a equipe';
  exception when insufficient_privilege then null; end;
  reset role;
  select stock into n from public.product_variants where id = v_variant;
  if n <> 5 then raise exception 'estoque errado: %', n; end if;
end $$;
rollback;
select 'PASS 127' as resultado, (select count(*) from public.products where name = 'Bolo em disputa') as sobras;
