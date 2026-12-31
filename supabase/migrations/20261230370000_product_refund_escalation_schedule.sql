-- Reversão: remover o job doke-product-refund-escalation e o índice novo,
-- depois restaurar a função privada de 20261230250000.
begin;

create index product_orders_refund_escalation_pending_idx
  on public.product_orders (refund_requested_at, id)
  where status = 'paid' and team_requested_at is null
    and team_decided_at is null and refund_requested_at is not null;

create or replace function private.escalate_product_refunds(p_user_id uuid, p_order_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  with due as (
    select o.id from public.product_orders o
    where (p_order_id is null or o.id = p_order_id)
      and o.status = 'paid' and o.team_requested_at is null and o.team_decided_at is null
      and o.refund_requested_at is not null
      and (o.refund_declined_at is not null or o.refund_requested_at <= now() - interval '48 hours')
      and (p_user_id is null or p_user_id in (o.buyer_id, o.seller_id)
        or exists (select 1 from public.users u where u.id = p_user_id and u.role = 'admin'))
    order by o.refund_requested_at, o.id
    limit case when p_user_id is null then 100 end
    for update of o skip locked
  ), escalated as (
    update public.product_orders o set team_requested_at = now(), updated_at = now()
    from due where o.id = due.id
    returning o.id
  )
  insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
  select u.id, 'product_order', 'system', 'Problema de produto para analisar',
         'Um pedido sem acordo aguarda a equipe.', 'admin.html', 'Abrir'
    from escalated cross join public.users u
   where u.role = 'admin' and u.status = 'active';
end $$;

-- NULL é reservado ao job interno. O navegador continua usando sync_product_refunds,
-- que verifica o ator ativo e passa seu ID à função.
revoke all on function private.escalate_product_refunds(uuid, uuid) from public, anon, authenticated, service_role;

select cron.schedule(
  'doke-product-refund-escalation',
  '*/5 * * * *',
  $cron$select private.escalate_product_refunds(null::uuid);$cron$
);

commit;
