-- O job processa até 100 aluguéis por prazo a cada cinco minutos.
-- Reversão: remover o job doke-rental-deadlines, restaurar expire_rentals
-- de 20261230190000 e remover a função e os índices desta migration.
begin;

create index rental_deadline_unpaid_idx on public.rental_requests (pay_by, id)
  where status = 'accepted' and paid_at is null;
create index rental_deadline_deposit_idx on public.rental_requests (returned_at, id)
  where deposit_returned_at is null and problem_at is null and returned_at is not null;
create index rental_deadline_dispute_idx on public.rental_requests (problem_at, id)
  where deposit_returned_at is null and team_requested_at is null and problem_at is not null;

create function private.process_rental_deadlines(p_product_id uuid, p_user_id uuid, p_batch_size integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_request public.rental_requests;
  v_background boolean := p_batch_size is not null and p_product_id is null and p_user_id is null;
  v_limit integer := case when p_batch_size is not null then greatest(1, least(100, p_batch_size)) end;
begin
  for v_request in
    with due as (
      select r.id from public.rental_requests r
      where r.status = 'accepted' and r.paid_at is null and r.pay_by < now()
        and (v_background or r.product_id = p_product_id or p_user_id in (r.renter_id, r.owner_id))
      order by r.pay_by, r.id limit v_limit for update skip locked
    )
    update public.rental_requests r set status = 'cancelled', decided_at = now()
    from due where r.id = due.id returning r.*
  loop
    insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
    select person, 'rental_decision', 'system', 'Aluguel cancelado por falta de pagamento', left(v_request.item_name, 140),
           coalesce('produto.html?id=' || v_request.product_id || '#aluguel', 'produtos.html'), 'Ver item'
      from unnest(array[v_request.renter_id, v_request.owner_id]) as person;
  end loop;

  for v_request in
    with due as (
      select r.id from public.rental_requests r
      where r.deposit_returned_at is null and r.problem_at is null and r.returned_at < now() - interval '48 hours'
        and (v_background or r.product_id = p_product_id or p_user_id in (r.renter_id, r.owner_id))
      order by r.returned_at, r.id limit v_limit for update skip locked
    )
    update public.rental_requests r set deposit_returned_at = now()
    from due where r.id = due.id returning r.*
  loop
    insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
    values (v_request.renter_id, 'rental_decision', 'system', 'Caução devolvida (teste)', left(v_request.item_name, 140),
            'pedidos.html?tipo=alugueis', 'Ver pedido'),
           (v_request.owner_id, 'rental_decision', 'system', 'Caução devolvida (teste)', left(v_request.item_name, 140),
            'pedidos.html?aba=vendas&tipo=alugueis', 'Ver pedido');
  end loop;

  with due as (
    select r.id from public.rental_requests r
    where r.team_requested_at is null and r.team_decided_at is null and r.deposit_returned_at is null
      and r.problem_at < now() - interval '48 hours'
      and (v_background or r.product_id = p_product_id or p_user_id in (r.renter_id, r.owner_id))
    order by r.problem_at, r.id limit v_limit for update skip locked
  )
  update public.rental_requests r set team_requested_at = now()
  from due where r.id = due.id;
end $$;

revoke all on function private.process_rental_deadlines(uuid, uuid, integer)
  from public, anon, authenticated, service_role;

create or replace function private.expire_rentals(p_product_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.process_rental_deadlines(p_product_id, p_user_id, null);
end $$;

select cron.schedule(
  'doke-rental-deadlines',
  '*/5 * * * *',
  $cron$select private.process_rental_deadlines(null, null, 100);$cron$
);

commit;
