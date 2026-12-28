-- Pagamento de teste e estoque compartilham a mesma verificação de elegibilidade.
-- A RLS continua sem escrita direta no pedido. A função SECURITY DEFINER exige
-- comprador ativo e sandbox habilitado. EXECUTE permanece restrito a authenticated.
-- Reversão: restaurar apenas a função de 20261229950000. A política de endereço permanece intacta.
begin;

create or replace function public.pay_product_order_test(p_order_id uuid, p_expected_cents integer, p_method text)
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

  -- Estoque é bloqueado na mesma ordem usada por vendas e reembolsos.
  perform v.id from public.product_variants v
    where v.id in (select i.variant_id from public.product_order_items i where i.order_id = v_order.id)
    order by v.id for no key update of v;

  -- Serializa a checagem com pausa e revisão do anúncio até a confirmação do pagamento.
  perform p.id from public.products p
    where p.id in (select i.product_id from public.product_order_items i where i.order_id = v_order.id)
    order by p.id for no key update of p;

  -- Os registros de elegibilidade permanecem estáveis durante o débito.
  perform u.id from public.users u
    join public.professional_profiles pp on pp.user_id = u.id
    where u.id = v_order.seller_id
    for share of u, pp;
  if not found or not public.can_sell_products(v_order.seller_id) or exists (
    select 1 from public.product_order_items i left join public.products p on p.id = i.product_id
    where i.order_id = v_order.id
      and (p.review_status is distinct from 'approved' or p.paused is distinct from false)
  ) then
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

commit;
