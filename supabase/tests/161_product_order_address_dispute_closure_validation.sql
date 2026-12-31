-- Valida a política de leitura em um pedido sintético. Execute em banco de teste.
begin;

do $test$
declare
  v_buyer uuid := gen_random_uuid();
  v_seller uuid := gen_random_uuid();
  v_staff uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_order uuid := gen_random_uuid();
  v_actor uuid;
  v_role text;
  v_email text;
begin
  for v_actor, v_role in
    select * from (values (v_buyer, 'client'), (v_seller, 'professional'),
      (v_staff, 'admin'), (v_other, 'client')) as actors(id, role)
  loop
    v_email := v_actor::text || '@example.test';
    insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
    values (v_actor, v_email, jsonb_build_object('name', 'Teste de endereço'), now(), now());

    insert into public.users (id, email, role, status, onboarding_status)
    values (v_actor, v_email, v_role, 'active', 'completed')
    on conflict (id) do update set role = excluded.role, status = excluded.status;
  end loop;

  -- Cadastro sintético para satisfazer a exigência de CPF sem usar dados pessoais.
  insert into private.account_cpfs (user_id, digest, last2)
  values (v_buyer, decode(replace(v_buyer::text, '-', ''), 'hex'), '00');

  insert into public.product_orders (id, buyer_id, seller_id, method, status,
    items_cents, shipping_cents, paid_at, payment_method)
  values (v_order, v_buyer, v_seller, 'delivery', 'paid', 1200, 500, now(), 'sandbox_pix');
  insert into public.product_order_addresses
    (order_id, recipient, postal_code, street, number, district, city, state)
  values (v_order, 'Pessoa Teste', '41810000', 'Rua de Teste', '10', 'Pituba', 'Salvador', 'BA');

  set local role authenticated;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.product_order_addresses where order_id = v_order) then
    raise exception 'o vendedor perdeu o endereço antes do recebimento';
  end if;

  reset role;
  update public.product_orders set received_at = now() - interval '6 days' where id = v_order;
  set local role authenticated;
  if not exists (select 1 from public.product_order_addresses where order_id = v_order) then
    raise exception 'o vendedor perdeu o endereço dentro do prazo de 7 dias';
  end if;

  reset role;
  update public.product_orders set received_at = now() - interval '7 days' where id = v_order;
  set local role authenticated;
  if exists (select 1 from public.product_order_addresses where order_id = v_order) then
    raise exception 'o vendedor lê o endereço após 7 dias sem disputa aberta';
  end if;

  reset role;
  update public.product_orders
    set refund_requested_at = now() - interval '49 hours', refund_reason = 'Produto chegou danificado'
    where id = v_order;
  set local role authenticated;
  if not exists (select 1 from public.product_order_addresses where order_id = v_order) then
    raise exception 'a disputa pendente de resposta não preservou o acesso do vendedor';
  end if;

  perform public.sync_product_refunds();
  if not exists (select 1 from public.product_order_addresses where order_id = v_order)
     or not exists (select 1 from public.product_orders
       where id = v_order and team_requested_at is not null and refund_declined_at is null) then
    raise exception 'a disputa com a equipe, sem recusa do vendedor, deve manter o endereço';
  end if;

  reset role;
  update public.product_orders set refund_declined_at = now() where id = v_order;
  set local role authenticated;
  if not exists (select 1 from public.product_order_addresses where order_id = v_order) then
    raise exception 'a recusa do vendedor retirou o endereço durante a análise da equipe';
  end if;

  reset role;
  update public.product_orders set refund_declined_at = null where id = v_order;
  set local role authenticated;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  perform public.decide_product_refund_case(v_order, false, 'Reembolso negado no teste');

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.product_orders where id = v_order and status = 'paid'
    and team_decided_at is not null and refund_declined_at is null) then
    raise exception 'a decisão deve manter o pedido pago e no histórico do vendedor';
  end if;
  if exists (select 1 from public.product_order_addresses where order_id = v_order) then
    raise exception 'o vendedor ainda lê o endereço após a decisão da equipe e o prazo de 7 dias';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.product_order_addresses where order_id = v_order) then
    raise exception 'o comprador perdeu acesso ao próprio endereço';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  if exists (select 1 from public.product_order_addresses where order_id = v_order) then
    raise exception 'terceiro autenticado leu o endereço';
  end if;

  reset role;
  update public.product_orders set received_at = now() - interval '6 days' where id = v_order;
  set local role authenticated;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.product_order_addresses where order_id = v_order) then
    raise exception 'a decisão da equipe encerrou antes da hora o prazo de 7 dias';
  end if;
  reset role;
end;
$test$;

rollback;
