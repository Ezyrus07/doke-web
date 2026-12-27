-- Kontrat — Produtos: pagamento de TESTE do pedido. Nenhum valor é cobrado e nada vai para a carteira.
-- Só funciona no projeto de teste (private.assert_staging_finance_sandbox); em outro, o banco recusa.
-- Só quem comprou paga, pelo total gravado no pedido. O estoque é baixado aqui.
-- Depois de pago: o pedido não é mais cancelado e quem vende passa a ler o endereço completo.
-- Reversão: drop function public.pay_product_order_test(uuid, integer, text); recriar a política
--           product_order_addresses_read (20261229300000); voltar o check de status e remover paid_at e payment_method
--           (antes, resolver os pedidos já marcados como pagos).
begin;

alter table public.product_orders drop constraint product_orders_status_check;
alter table public.product_orders
  add constraint product_orders_status_check check (status in ('awaiting_shipping', 'awaiting_payment', 'paid', 'cancelled')),
  add column paid_at timestamptz,
  add column payment_method text check (payment_method in ('sandbox_pix', 'sandbox_credit_card'));

create function public.pay_product_order_test(p_order_id uuid, p_expected_cents integer, p_method text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_order public.product_orders;
  v_item record;
  v_name text;
begin
  perform private.assert_staging_finance_sandbox();
  if p_method is null or p_method not in ('pix', 'credit_card') then
    raise exception using errcode = '22023', message = 'DOKE_PAYMENT_METHOD_INVALID';
  end if;
  select * into v_order from public.product_orders
   where id = p_order_id and buyer_id = v_actor
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
  -- Um segundo toque encontra o pedido pago e não repete nada.
  if v_order.status = 'paid' then return; end if;
  if v_order.status <> 'awaiting_payment' then
    raise exception using errcode = 'P0001', message = 'DOKE_ORDER_NOT_PAYABLE';
  end if;
  if p_expected_cents is distinct from v_order.items_cents + coalesce(v_order.shipping_cents, 0) then
    raise exception using errcode = 'P0001', message = 'DOKE_ORDER_CHANGED';
  end if;

  -- Anúncio retirado da loja ou vendedor bloqueado depois do pedido: não se paga.
  if exists (select 1 from public.product_order_items i left join public.products p on p.id = i.product_id
              where i.order_id = v_order.id and p.review_status is distinct from 'approved')
     or not public.can_sell_products(v_order.seller_id) then
    raise exception using errcode = 'P0001', message = 'DOKE_ORDER_NOT_PAYABLE';
  end if;

  for v_item in select variant_id, sum(quantity)::integer as quantity from public.product_order_items
                 where order_id = v_order.id group by variant_id order by variant_id loop
    update public.product_variants set stock = stock - v_item.quantity
     where id = v_item.variant_id and stock >= v_item.quantity;
    if not found then raise exception using errcode = 'P0001', message = 'DOKE_ORDER_OUT_OF_STOCK'; end if;
  end loop;

  update public.product_orders set status = 'paid', paid_at = now(), payment_method = 'sandbox_' || p_method,
    updated_at = now() where id = v_order.id;

  select '@' || username into v_name from public.user_profiles where user_id = v_actor and username <> '';
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_order.seller_id, v_actor, 'product_order', 'system', 'Pedido pago (teste)',
          coalesce(v_name, 'Um cliente') || case when v_order.method = 'pickup'
            then ' pagou o pedido e vai retirar.' else ' pagou o pedido. Pode separar para entrega.' end
            || ' Nenhum valor real foi cobrado.',
          'produtos.html?ver=pedidos&aba=vendas', 'Ver pedido');
end $$;
revoke all on function public.pay_product_order_test(uuid, integer, text) from public, anon;
grant execute on function public.pay_product_order_test(uuid, integer, text) to authenticated;

alter policy product_order_addresses_read on public.product_order_addresses
  using (exists (select 1 from public.product_orders o where o.id = order_id
    and (o.buyer_id = (select auth.uid()) or (o.seller_id = (select auth.uid()) and o.status = 'paid'))));

commit;
