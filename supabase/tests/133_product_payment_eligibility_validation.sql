-- Requer banco de teste com sandbox habilitado e três contas ativas.
-- A preparação privilegiada insere o pedido. O pagamento é testado como authenticated.
begin;
do $$
declare
  v_seller uuid;
  v_buyer uuid;
  v_other uuid;
  v_product uuid;
  v_variant uuid;
  v_order uuid;
begin
  select u.id into strict v_seller from public.users u
    where public.can_sell_products(u.id) and u.role <> 'admin' order by u.id limit 1;
  select u.id into strict v_buyer from public.users u
    where u.status = 'active' and u.id <> v_seller order by u.id limit 1;
  select u.id into strict v_other from public.users u
    where u.status = 'active' and u.id not in (v_seller, v_buyer) order by u.id limit 1;

  insert into public.products (seller_id, category_id, name, description, city, state, offers_pickup)
    values (v_seller, 'comidas', 'Produto para teste de pausa', 'Usado só na verificação de pagamento.', 'Salvador', 'BA', true)
    returning id into v_product;
  insert into public.product_variants (product_id, price_cents, stock)
    values (v_product, 900, 5) returning id into v_variant;
  update public.products set review_status = 'approved', paused = true where id = v_product;
  insert into public.product_orders (buyer_id, seller_id, method, status, items_cents, shipping_cents)
    values (v_buyer, v_seller, 'pickup', 'awaiting_payment', 1800, 0) returning id into v_order;
  insert into public.product_order_items (order_id, line, product_id, variant_id, name, variant_label, unit_cents, quantity)
    values (v_order, 1, v_product, v_variant, 'Produto para teste de pausa', 'Única', 900, 2);

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  begin
    perform public.pay_product_order_test(v_order, 1800, 'pix');
    raise exception 'produto pausado aceitou pagamento';
  exception when raise_exception then
    if sqlerrm <> 'DOKE_ORDER_NOT_PAYABLE' then raise; end if;
  end;
  reset role;
  if not exists (select 1 from public.product_orders where id = v_order and status = 'awaiting_payment' and paid_at is null)
     or (select stock from public.product_variants where id = v_variant) is distinct from 5 then
    raise exception 'a recusa alterou o pedido ou estoque';
  end if;
  update public.products set paused = false where id = v_product;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  begin
    perform public.pay_product_order_test(v_order, 1800, 'pix');
    raise exception 'conta alheia pagou pedido';
  exception when insufficient_privilege then
    if sqlerrm <> 'DOKE_ORDER_NOT_AVAILABLE' then raise; end if;
  end;
  if exists (select 1 from public.product_orders where id = v_order) then
    raise exception 'RLS mostrou pedido para conta alheia';
  end if;

  set local role anon;
  if has_function_privilege(current_user, 'public.pay_product_order_test(uuid,integer,text)', 'execute') then
    raise exception 'visitante recebeu EXECUTE';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  perform public.pay_product_order_test(v_order, 1800, 'pix');
  perform public.pay_product_order_test(v_order, 1800, 'pix');
  reset role;
  if not exists (select 1 from public.product_orders where id = v_order and status = 'paid' and payment_method = 'sandbox_pix')
     or (select stock from public.product_variants where id = v_variant) is distinct from 3 then
    raise exception 'pagamento válido não baixou o estoque exatamente uma vez';
  end if;

  -- O reembolso de uma compra ainda não recebida preserva o contrato de devolução do estoque.
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  perform public.answer_product_refund(v_order, true, null);
  perform public.answer_product_refund(v_order, true, null);
  reset role;
  if not exists (select 1 from public.product_orders where id = v_order and status = 'refunded')
     or (select stock from public.product_variants where id = v_variant) is distinct from 5 then
    raise exception 'reembolso não restaurou o estoque exatamente uma vez';
  end if;
end $$;
rollback;
