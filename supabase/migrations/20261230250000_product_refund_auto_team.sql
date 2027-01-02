-- Problema em pedido de produto: a equipe entra sozinha, como no aluguel.
-- Recusa de quem vende: na hora. Sem resposta: depois de 48 horas.
-- Reversão: recriar answer_product_refund (20261229995000); drop de sync_product_refunds e private.escalate_product_refunds(uuid, uuid).
begin;

-- Só leva para a equipe o que já passou do ponto; quem chama não escolhe o pedido.
create function private.escalate_product_refunds(p_user_id uuid, p_order_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order record;
begin
  for v_order in
    update public.product_orders o set team_requested_at = now(), updated_at = now()
     where (p_order_id is null or o.id = p_order_id) and o.status = 'paid' and o.team_requested_at is null and o.team_decided_at is null
       and o.refund_requested_at is not null
       and (o.refund_declined_at is not null or o.refund_requested_at <= now() - interval '48 hours')
       and (p_user_id in (o.buyer_id, o.seller_id)
            or exists (select 1 from public.users u where u.id = p_user_id and u.role = 'admin'))
    returning o.id
  loop
    insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
    select u.id, 'product_order', 'system', 'Problema de produto para analisar',
           'Um pedido sem acordo aguarda a equipe.', 'admin.html', 'Abrir'
      from public.users u where u.role = 'admin' and u.status = 'active';
  end loop;
end $$;
revoke all on function private.escalate_product_refunds(uuid, uuid) from public, anon, authenticated;

create function public.sync_product_refunds()
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid();
begin
  if not exists (select 1 from public.users where id = v_actor and status = 'active') then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE';
  end if;
  perform private.escalate_product_refunds(v_actor);
end $$;
revoke all on function public.sync_product_refunds() from public, anon;
grant execute on function public.sync_product_refunds() to authenticated;

create or replace function public.answer_product_refund(p_order_id uuid, p_accept boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.product_orders; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into v_order from public.product_orders
   where id = p_order_id and seller_id = v_actor
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
  if v_order.status = 'refunded' and p_accept then return; end if;
  if v_order.status <> 'paid' or p_accept is null then
    raise exception using errcode = 'P0001', message = 'DOKE_REFUND_NOT_AVAILABLE';
  end if;

  if p_accept then
    perform private.refund_product_order(v_order.id);
  else
    if v_order.refund_requested_at is null or v_order.refund_declined_at is not null or v_order.team_decided_at is not null then
      raise exception using errcode = 'P0001', message = 'DOKE_REFUND_NOT_AVAILABLE';
    end if;
    if char_length(v_reason) not between 3 and 500 then raise exception using errcode = '22023', message = 'DOKE_REASON_REQUIRED'; end if;
    update public.product_orders set refund_declined_at = now(), refund_declined_reason = v_reason, updated_at = now() where id = v_order.id;
    -- Só este pedido: mexer nos outros aqui poderia travar com uma leitura ao mesmo tempo.
    perform private.escalate_product_refunds(v_actor, v_order.id);
  end if;

  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_order.buyer_id, v_actor, 'product_order', 'system',
          case when p_accept then 'Pedido reembolsado (teste)' else 'Reembolso recusado' end,
          case when p_accept then 'Quem vende reembolsou o pedido. Nenhum valor real foi movimentado.'
               else 'Motivo: ' || v_reason || ' A equipe vai decidir.' end,
          'produtos.html?ver=pedidos', 'Ver pedido');
end $$;

notify pgrst, 'reload schema';
commit;
