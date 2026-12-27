-- A notificação fala em problema no pedido; as regras e permissões da função não mudam.
begin;

create or replace function public.request_product_refund(p_order_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.product_orders; v_reason text := btrim(coalesce(p_reason, '')); v_name text;
begin
  select * into v_order from public.product_orders
   where id = p_order_id and buyer_id = v_actor
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
  if char_length(v_reason) not between 3 and 500 then raise exception using errcode = '22023', message = 'DOKE_REASON_REQUIRED'; end if;
  if v_order.status <> 'paid' or v_order.refund_requested_at is not null
     or v_order.received_at < now() - interval '7 days' then
    raise exception using errcode = 'P0001', message = 'DOKE_REFUND_NOT_AVAILABLE';
  end if;
  update public.product_orders set refund_requested_at = now(), refund_reason = v_reason, updated_at = now() where id = v_order.id;
  select '@' || username into v_name from public.user_profiles where user_id = v_actor and username <> '';
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_order.seller_id, v_actor, 'product_order', 'system', 'Problema no pedido',
          coalesce(v_name, 'Um cliente') || ' informou um problema em um pedido.',
          'produtos.html?ver=pedidos&aba=vendas', 'Responder');
end $$;

commit;
