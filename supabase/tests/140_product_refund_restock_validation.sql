-- Reposição sob o teto, excedente, produto recebido e permissões das duas entradas. Termina em rollback.
begin;
do $$
declare
  v_seller uuid;
  v_buyer uuid;
  v_admin uuid;
  v_product uuid;
  v_overflow uuid;
  v_normal uuid;
  v_order uuid;
  v_received uuid;
  v_cancelled uuid;
begin
  select id into strict v_seller from public.users where public.can_sell_products(id)
    and role not in ('admin', 'moderator', 'support') order by id limit 1;
  select id into strict v_buyer from public.users where id <> v_seller and status = 'active'
    and role not in ('admin', 'moderator', 'support') order by id limit 1;
  select id into strict v_admin from public.users where role = 'admin' and status = 'active' order by id limit 1;

  insert into public.products (seller_id, category_id, name, description, city, state, offers_pickup)
  values (v_seller, 'comidas', 'Estoque após reembolso', 'Produto usado só neste teste.', 'Salvador', 'BA', true)
  returning id into v_product;
  insert into public.product_variants (product_id, label, price_cents, stock)
  values (v_product, 'Quase cheio', 900, 99999) returning id into v_overflow;
  insert into public.product_variants (product_id, label, price_cents, stock)
  values (v_product, 'Com espaço', 900, 10) returning id into v_normal;
  insert into public.product_orders (buyer_id, seller_id, method, status, items_cents, shipping_cents, paid_at)
  values (v_buyer, v_seller, 'pickup', 'paid', 4500, 0, now()) returning id into v_order;
  insert into public.product_orders
    (buyer_id, seller_id, method, status, items_cents, shipping_cents, paid_at, received_at, team_requested_at)
  values (v_buyer, v_seller, 'pickup', 'paid', 900, 0, now(), now(), now()) returning id into v_received;
  insert into public.product_orders (buyer_id, seller_id, method, status, items_cents, shipping_cents)
  values (v_buyer, v_seller, 'pickup', 'cancelled', 900, 0) returning id into v_cancelled;
  insert into public.product_order_items (order_id, line, product_id, variant_id, name, variant_label, unit_cents, quantity)
  values (v_order, 1, v_product, v_overflow, 'Produto', 'Quase cheio', 900, 3),
         (v_order, 2, v_product, v_normal, 'Produto', 'Com espaço', 900, 2),
         (v_received, 1, v_product, v_overflow, 'Produto', 'Quase cheio', 900, 1),
         (v_cancelled, 1, v_product, v_normal, 'Produto', 'Com espaço', 900, 1);

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  begin
    perform public.answer_product_refund(v_order, true, null);
    raise exception 'O comprador reembolsou pelo vendedor.';
  exception when insufficient_privilege then
    if sqlerrm <> 'DOKE_ORDER_NOT_AVAILABLE' then raise; end if;
  end;
  begin
    perform public.decide_product_refund_case(v_received, true, null);
    raise exception 'O comprador decidiu pela equipe.';
  exception when insufficient_privilege then
    if sqlerrm <> 'DOKE_REFUND_NOT_ALLOWED' then raise; end if;
  end;
  begin
    perform private.refund_product_order(v_order);
    raise exception 'O comprador chamou o auxiliar privado.';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from private.product_refund_stock_excess where order_id = v_order;
    raise exception 'A conta autenticada consultou o registro interno.';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  begin
    perform public.answer_product_refund(v_cancelled, true, null);
    raise exception 'O vendedor reembolsou pedido cancelado.';
  exception when raise_exception then
    if sqlerrm <> 'DOKE_REFUND_NOT_AVAILABLE' then raise; end if;
  end;
  perform public.answer_product_refund(v_order, true, null);
  perform public.answer_product_refund(v_order, true, null);

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform public.decide_product_refund_case(v_received, true, null);
  reset role;

  if (select stock from public.product_variants where id = v_overflow) is distinct from 100000
     or (select stock from public.product_variants where id = v_normal) is distinct from 12 then
    raise exception 'A reposição ficou incorreta, duplicou ou atingiu pedido recusado.';
  end if;
  if (select quantity from private.product_refund_stock_excess
         where order_id = v_order and variant_id = v_overflow) is distinct from 2::bigint
     or exists (select 1 from private.product_refund_stock_excess where order_id in (v_received, v_cancelled)
                     or (order_id = v_order and variant_id <> v_overflow)) then
    raise exception 'O excedente registrado não corresponde ao pedido.';
  end if;
  if (select count(*) from public.product_orders where id in (v_order, v_received)
        and status = 'refunded' and refunded_at is not null) <> 2
     or (select status from public.product_orders where id = v_cancelled) is distinct from 'cancelled' then
    raise exception 'Os pedidos não ficaram nos estados esperados.';
  end if;
end $$;
rollback;
