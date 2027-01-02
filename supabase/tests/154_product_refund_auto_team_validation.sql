-- A equipe entra sozinha no problema de produto: na recusa, ou em 48 horas sem resposta. Termina em rollback.
begin;
do $$
declare v_seller uuid; v_buyer uuid; v_staff uuid; v_product uuid; v_variant uuid; v_order uuid; v_other uuid; v_team timestamptz;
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
  perform public.request_product_refund(v_order, 'Chegou quebrado');

  -- Recente: ninguém consegue adiantar a equipe.
  perform public.sync_product_refunds();
  select team_requested_at into v_team from public.product_orders where id = v_order;
  if v_team is not null then raise exception 'a equipe entrou antes da hora'; end if;

  -- Passadas 48 horas, quem não participa não mexe no pedido; quem participa, sim.
  reset role;
  update public.product_orders set refund_requested_at = now() - interval '49 hours' where id = v_order;
  select u.id into v_other from public.users u where u.status = 'active' and u.role <> 'admin' and u.id not in (v_buyer, v_seller) limit 1;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  perform public.sync_product_refunds();
  reset role;
  if (select team_requested_at from public.product_orders where id = v_order) is not null then raise exception 'estranho mexeu no pedido'; end if;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  perform public.sync_product_refunds();
  reset role;
  if (select team_requested_at from public.product_orders where id = v_order) is null then raise exception 'a equipe não entrou depois de 48 horas'; end if;

  -- Recusa: a equipe entra na hora.
  update public.product_orders set team_requested_at = null, refund_requested_at = now() where id = v_order;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  perform public.answer_product_refund(v_order, false, 'Saiu inteiro daqui');
  reset role;
  if (select team_requested_at from public.product_orders where id = v_order) is null then raise exception 'a recusa não chamou a equipe'; end if;

  -- A função interna não fica disponível para ninguém de fora, e visitante não sincroniza.
  set local role authenticated;
  begin
    perform private.escalate_product_refunds(v_buyer);
    raise exception 'função interna aberta';
  exception when insufficient_privilege then null; end;
  reset role;
  set local role anon;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  begin
    perform public.sync_product_refunds();
    raise exception 'visitante sincronizou';
  exception when insufficient_privilege then null; end;
  reset role;
end $$;
rollback;
