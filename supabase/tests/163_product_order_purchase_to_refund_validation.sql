-- Jornada de produto em banco de testes com pagamento sandbox autorizado. Termina em rollback.
begin;

do $test$
declare
  v_buyer uuid := gen_random_uuid();
  v_seller uuid := gen_random_uuid();
  v_staff uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_actor uuid;
  v_role text;
  v_email text;
  v_product uuid;
  v_variant uuid;
  v_order uuid;
  v_path text;
  v_checkout jsonb;
begin
  if to_regclass('cron.job') is not null then
    if not exists (select 1 from cron.job where jobname = 'doke-product-refund-escalation'
      and active and database = current_database()) then
      raise exception 'job de encaminhamento de reembolso não está ativo neste banco';
    end if;
  end if;

  for v_actor, v_role in
    select * from (values (v_buyer, 'client'), (v_seller, 'professional'),
      (v_staff, 'admin'), (v_other, 'client')) as actors(id, role)
  loop
    v_email := v_actor::text || '@example.test';
    insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
    values (v_actor, v_email, '{"name":"Teste pedido de produto"}', now(), now());
    insert into public.users (id, email, role, status, onboarding_status)
    values (v_actor, v_email, v_role, 'active', 'completed')
    on conflict (id) do update set role = excluded.role, status = excluded.status;
  end loop;
  insert into public.professional_profiles (user_id, setup_status) values (v_seller, 'active')
  on conflict (user_id) do update set setup_status = 'active';
  insert into private.account_cpfs (user_id, digest, last2)
  values (v_buyer, decode(replace(v_buyer::text, '-', ''), 'hex'), '00');
  insert into public.products (seller_id, category_id, name, description, city, state,
    offers_delivery, delivery_fee_cents, review_status)
  values (v_seller, 'comidas', 'Produto de teste', 'Item descartável da jornada.', 'Salvador', 'BA',
    true, 500, 'approved') returning id into v_product;
  insert into public.product_variants (product_id, price_cents, stock)
  values (v_product, 900, 5) returning id into v_variant;
  -- Incluir a variação devolve o anúncio para análise; aprova de novo para a jornada.
  update public.products set review_status = 'approved' where id = v_product;

  -- Histórico não consome a cota. Uma disputa aberta conta mesmo após o recebimento.
  insert into public.product_orders (buyer_id, seller_id, method, status, items_cents, received_at)
  select v_buyer, v_seller, 'pickup', case when n <= 15 then 'refunded' else 'paid' end,
    900, now() - interval '8 days'
  from generate_series(1, 30) n;
  insert into public.product_orders (buyer_id, seller_id, method, status, items_cents)
  select v_buyer, v_seller, 'pickup', 'awaiting_payment', 900 from generate_series(1, 29);
  insert into public.product_orders (buyer_id, seller_id, method, status, items_cents,
    received_at, refund_requested_at, team_requested_at)
  values (v_buyer, v_seller, 'pickup', 'paid', 900, now() - interval '8 days',
    now() - interval '7 days', now() - interval '4 days');

  set local role authenticated;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  insert into public.delivery_addresses (recipient, postal_code, street, number, district, city, state)
  values ('Pessoa Teste', '41810000', 'Rua de Teste', '10', 'Pituba', 'Salvador', 'BA');
  insert into public.cart_items (variant_id, quantity) values (v_variant, 2);
  v_checkout := jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 2, 900)),
    'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('delivery', 500)));
  begin
    perform public.create_product_orders(jsonb_set(v_checkout, '{items,0,2}', '1'));
    raise exception 'o checkout aceitou um preço divergente';
  exception when raise_exception then
    if sqlerrm <> 'DOKE_CART_CHANGED' then raise; end if;
  end;
  begin
    perform public.create_product_orders(v_checkout);
    raise exception 'checkout ignorou a disputa aberta na cota';
  exception when raise_exception then
    if sqlerrm <> 'DOKE_ORDER_LIMIT' then raise; end if;
  end;
  reset role;
  delete from public.product_orders where buyer_id = v_buyer and status = 'awaiting_payment';
  update public.product_orders set team_decided_at = now()
  where buyer_id = v_buyer and team_requested_at is not null;
  set local role authenticated;
  if public.create_product_orders(v_checkout) <> 1 then
    raise exception 'checkout não criou o pedido';
  end if;
  select id into strict v_order from public.product_orders
  where buyer_id = v_buyer and seller_id = v_seller and status = 'awaiting_payment'
    and items_cents = 1800 and shipping_cents = 500;
  v_path := v_buyer::text || '/' || v_order::text;
  if exists (select 1 from public.cart_items where user_id = v_buyer) then
    raise exception 'carrinho não esvaziou depois do checkout';
  end if;
  begin
    insert into storage.objects (bucket_id, name) values ('product-problem-media', v_path);
    raise exception 'pedido sem pagamento aceitou foto';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  if exists (select 1 from public.product_order_addresses where order_id = v_order) then
    raise exception 'vendedor leu o endereço antes do pagamento';
  end if;
  begin
    perform public.pay_product_order_test(v_order, 2300, 'pix');
    raise exception 'vendedor pagou pelo comprador';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  begin
    perform public.pay_product_order_test(v_order, 1800, 'pix');
    raise exception 'o pagamento aceitou o total sem frete';
  exception when raise_exception then
    if sqlerrm <> 'DOKE_ORDER_CHANGED' then raise; end if;
  end;
  perform public.pay_product_order_test(v_order, 2300, 'pix');
  perform public.pay_product_order_test(v_order, 2300, 'pix');
  reset role;
  if (select stock from public.product_variants where id = v_variant) <> 3 then
    raise exception 'o estoque não foi debitado exatamente uma vez';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  begin
    insert into storage.objects (bucket_id, name) values ('product-problem-media', v_path);
    raise exception 'terceiro enviou foto para pedido alheio';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.request_product_refund(v_order, 'Pedido alheio');
    raise exception 'terceiro abriu disputa em pedido alheio';
  exception when insufficient_privilege then null;
  end;
  begin
    perform private.escalate_product_refunds(null::uuid);
    raise exception 'navegador acionou a fila global';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  begin
    insert into storage.objects (bucket_id, name)
    values ('product-problem-media', v_buyer::text || '/' || gen_random_uuid()::text);
    raise exception 'pedido pago aceitou foto fora da vaga';
  exception when insufficient_privilege then null;
  end;
  insert into storage.objects (bucket_id, name) values ('product-problem-media', v_path);
  begin
    insert into storage.objects (bucket_id, name) values ('product-problem-media', v_path);
    raise exception 'foi possível ocupar a mesma vaga duas vezes';
  exception when unique_violation then null;
  end;
  delete from storage.objects where bucket_id = 'product-problem-media' and name = v_path;
  if not found then raise exception 'rascunho abandonado não pôde ser substituído'; end if;
  insert into storage.objects (bucket_id, name) values ('product-problem-media', v_path);
  begin
    perform public.request_product_refund(v_order, 'Produto não chegou', gen_random_uuid());
    raise exception 'aceitou foto desvinculada do pedido';
  exception when invalid_parameter_value then null;
  end;
  perform public.request_product_refund(v_order, 'Produto não chegou', v_order);
  delete from storage.objects where bucket_id = 'product-problem-media' and name = v_path;
  if found then raise exception 'a prova anexada pôde ser apagada'; end if;

  reset role;
  perform private.escalate_product_refunds(null::uuid);
  if (select team_requested_at from public.product_orders where id = v_order) is not null then
    raise exception 'a rotina antecipou o prazo de 48 horas';
  end if;
  update public.product_orders set refund_requested_at = now() - interval '48 hours' where id = v_order;
  perform private.escalate_product_refunds(null::uuid);
  perform private.escalate_product_refunds(null::uuid);
  if (select team_requested_at from public.product_orders where id = v_order) is null
     or (select count(*) from public.notifications where user_id = v_staff
       and title = 'Problema de produto para analisar') <> 1 then
    raise exception 'a rotina não encaminhou e notificou exatamente uma vez';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  if not exists (select 1 from storage.objects where bucket_id = 'product-problem-media' and name = v_path) then
    raise exception 'equipe não viu a prova na disputa aberta';
  end if;
  perform public.decide_product_refund_case(v_order, true, 'Reembolso de teste aprovado');
  if exists (select 1 from storage.objects where bucket_id = 'product-problem-media' and name = v_path) then
    raise exception 'equipe viu a prova após reembolso';
  end if;
  reset role;
  if not exists (select 1 from public.product_orders where id = v_order
    and status = 'refunded' and refunded_at is not null and team_decided_at is not null)
    or (select stock from public.product_variants where id = v_variant) <> 5 then
    raise exception 'reembolso não encerrou o pedido e não repôs o estoque não entregue';
  end if;
end;
$test$;

rollback;
