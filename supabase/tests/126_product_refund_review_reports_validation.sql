-- Reembolso e denúncia de avaliação: quem pode, uma vez só, estoque certo. Termina em rollback.
begin;
do $$
declare v_seller uuid; v_buyer uuid; v_other uuid; v_staff uuid; v_product uuid; v_variant uuid; v_order uuid; v_review uuid; v_report uuid; n int;
begin
  select u.id into v_seller from public.users u join public.professional_profiles pp on pp.user_id = u.id
   where u.status = 'active' and pp.setup_status = 'active' and u.role <> 'admin' limit 1;
  if v_seller is null then raise exception 'falta um profissional de teste'; end if;
  insert into public.products (seller_id, category_id, name, description, city, state, offers_delivery)
  values (v_seller, 'comidas', 'Bolo devolvido', 'Produto usado só neste teste.', 'Salvador', 'BA', true) returning id into v_product;
  insert into public.product_variants (product_id, price_cents, stock) values (v_product, 900, 5) returning id into v_variant;
  update public.products set review_status = 'approved', delivery_fee_cents = 1500 where id = v_product;
  select u.id into v_buyer from public.users u where u.id <> v_seller and u.status = 'active' and u.role = 'user'
    and not exists (select 1 from public.cart_items c where c.user_id = u.id)
    and not exists (select 1 from public.product_orders o where o.buyer_id = u.id) limit 1;
  if v_buyer is null then
    select u.id into v_buyer from public.users u where u.id <> v_seller and u.status = 'active' and u.role not in ('moderator', 'support', 'admin')
      and not exists (select 1 from public.cart_items c where c.user_id = u.id) limit 1;
  end if;
  select u.id into v_other from public.users u where u.id not in (v_seller, v_buyer) and u.status = 'active'
    and u.role not in ('moderator', 'support', 'admin') limit 1;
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

  begin
    perform public.request_product_refund(v_order, 'Mudei de ideia');
    raise exception 'pediu reembolso sem pagar';
  exception when raise_exception then if sqlerrm <> 'DOKE_REFUND_NOT_AVAILABLE' then raise; end if; end;
  perform public.pay_product_order_test(v_order, 3300, 'pix');
  begin
    perform public.answer_product_refund(v_order, true, '');
    raise exception 'quem comprou se reembolsou';
  exception when insufficient_privilege then null; end;
  begin
    perform public.request_product_refund(v_order, ' a ');
    raise exception 'motivo curto';
  exception when invalid_parameter_value then null; end;
  perform public.request_product_refund(v_order, 'Mudei de ideia');

  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  begin
    perform public.answer_product_refund(v_order, true, '');
    raise exception 'outra pessoa reembolsou';
  exception when insufficient_privilege then null; end;
  begin
    perform public.request_product_refund(v_order, 'Não é meu');
    raise exception 'outra pessoa pediu';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  begin
    perform public.answer_product_refund(v_order, false, '');
    raise exception 'recusou sem motivo';
  exception when invalid_parameter_value then null; end;
  perform public.answer_product_refund(v_order, true, '');
  perform public.answer_product_refund(v_order, true, '');
  select count(*) into n from public.product_order_addresses where order_id = v_order; if n <> 0 then raise exception 'endereço continua visível'; end if;
  reset role;
  select stock into n from public.product_variants where id = v_variant;
  if n <> 5 then raise exception 'estoque errado depois do reembolso: %', n; end if;

  -- Segundo pedido: chega, é avaliado, o reembolso é recusado e a avaliação é denunciada.
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  insert into public.cart_items (variant_id, quantity) values (v_variant, 1);
  perform public.create_product_orders(jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 1, 900)),
      'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('delivery', 1500))));
  select id into v_order from public.product_orders where buyer_id = v_buyer and items_cents = 900 and status = 'awaiting_payment' order by created_at desc limit 1;
  perform public.pay_product_order_test(v_order, 2400, 'pix');
  perform public.confirm_product_received(v_order);
  perform public.rate_product(v_order, v_product, 1, 'Texto a denunciar', '{}');
  select id into v_review from public.product_reviews where product_id = v_product and reviewer_id = v_buyer;
  perform public.request_product_refund(v_order, 'Veio quebrado');
  begin
    perform public.report_product_review(v_review, 'É a minha');
    raise exception 'denunciou a própria';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  perform public.answer_product_refund(v_order, false, 'Saiu inteiro daqui');
  begin
    perform public.answer_product_refund(v_order, false, 'De novo');
    raise exception 'recusou duas vezes';
  exception when raise_exception then if sqlerrm <> 'DOKE_REFUND_NOT_AVAILABLE' then raise; end if; end;
  perform public.report_product_review(v_review, 'Ofensiva');
  perform public.report_product_review(v_review, 'Ofensiva');
  begin
    perform public.list_product_review_reports();
    raise exception 'quem vende viu a fila';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.product_review_reports;
    raise exception 'leu a tabela de denúncias';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  begin
    perform public.request_product_refund(v_order, 'De novo');
    raise exception 'pediu duas vezes';
  exception when raise_exception then if sqlerrm <> 'DOKE_REFUND_NOT_AVAILABLE' then raise; end if; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  select count(*), min(report_id::text)::uuid into n, v_report from public.list_product_review_reports() where product_name = 'Bolo devolvido';
  if n <> 1 then raise exception 'fila errada: %', n; end if;
  perform public.resolve_product_review_report(v_report, true);

  set local role anon;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select count(*) into n from public.product_reviews where id = v_review; if n <> 0 then raise exception 'avaliação ocultada continua pública'; end if;
  begin
    perform public.report_product_review(v_review, 'Visitante');
    raise exception 'visitante denunciou';
  exception when insufficient_privilege then null; end;
  reset role;
end $$;
rollback;
select 'PASS 126' as resultado, (select count(*) from public.products where name = 'Bolo devolvido') as sobras;
