-- Motivo (opcional) ao recusar ou cancelar aluguel e produto, aviso ao cancelar um pedido de produto e
-- tirar da própria lista um aluguel em que não há mais nada a fazer.
-- Permissões: as funções continuam só para as duas pessoas do pedido. rental_hidden: cada um lê apenas as
-- próprias linhas; grava só pela função, que exige ser parte do aluguel.
-- Reversão: recriar decide_rental (20261230140000), cancel_rental (20261230220000) e cancel_product_order
-- (20261229300000); drop function public.hide_rental(uuid); drop table public.rental_hidden;
-- drop column rental_requests.close_reason e product_orders.cancel_reason.
begin;

alter table public.rental_requests add column close_reason text check (char_length(close_reason) <= 280);
alter table public.product_orders add column cancel_reason text check (char_length(cancel_reason) <= 280);
-- A leitura de product_orders é liberada coluna por coluna.
grant select (cancel_reason) on public.product_orders to authenticated;

drop function public.decide_rental(uuid, boolean);
drop function public.cancel_rental(uuid);
drop function public.cancel_product_order(uuid);

create function public.decide_rental(p_id uuid, p_accept boolean, p_reason text default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests; v_other public.rental_requests;
  v_reason text := left(nullif(btrim(coalesce(p_reason, '')), ''), 280);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into v_request from public.rental_requests r where r.id = p_id;
  if v_request.id is null or v_request.owner_id is distinct from v_me or not private.can_rent_out(v_me) then
    raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  -- O item é a trava: duas respostas ao mesmo tempo entram em fila.
  perform 1 from public.products p where p.id = v_request.product_id for update;
  select * into v_request from public.rental_requests r where r.id = p_id for update;
  if v_request.status <> 'requested' then
    raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  if p_accept then
    if v_request.product_id is null or v_request.starts_on < v_today or not private.can_rent_out(v_request.renter_id) then
      raise exception 'DOKE_RENTAL_NOT_AVAILABLE' using errcode = 'P0001'; end if;
    if exists (select 1 from public.rental_requests r where r.product_id = v_request.product_id and r.status = 'accepted'
        and daterange(r.starts_on, r.ends_on, '[]') && daterange(v_request.starts_on, v_request.ends_on, '[]')) then
      raise exception 'DOKE_RENTAL_BUSY' using errcode = 'P0001'; end if;
    if exists (select 1 from public.rental_blocked_days b where b.product_id = v_request.product_id
        and b.day between v_request.starts_on and v_request.ends_on) then
      raise exception 'DOKE_RENTAL_BUSY' using errcode = 'P0001'; end if;
  end if;
  update public.rental_requests set status = case when p_accept then 'accepted' else 'declined' end, decided_at = now(),
    close_reason = case when p_accept then null else v_reason end
   where id = p_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_request.renter_id, v_me, 'rental_decision', 'system',
          case when p_accept then 'Aluguel aceito' else 'Aluguel recusado' end,
          left(v_request.item_name, 140) || case when not p_accept and v_reason is not null then ' · Motivo: ' || v_reason else '' end,
          coalesce('produto.html?id=' || v_request.product_id || '#aluguel', 'produtos.html'), 'Ver pedido');
  if p_accept then
    for v_other in
      update public.rental_requests r set status = 'declined', decided_at = now()
       where r.product_id = v_request.product_id and r.status = 'requested'
         and daterange(r.starts_on, r.ends_on, '[]') && daterange(v_request.starts_on, v_request.ends_on, '[]')
      returning r.*
    loop
      insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
      values (v_other.renter_id, v_me, 'rental_decision', 'system', 'Essas datas já foram reservadas',
              left(v_other.item_name, 140), 'produto.html?id=' || v_other.product_id || '#aluguel', 'Escolher outras');
    end loop;
  end if;
end $$;

create function public.cancel_rental(p_id uuid, p_reason text default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests;
  v_reason text := left(nullif(btrim(coalesce(p_reason, '')), ''), 280);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into v_request from public.rental_requests r where r.id = p_id for update;
  if v_request.id is null or v_me is null or v_me not in (v_request.renter_id, v_request.owner_id)
     or not exists (select 1 from public.users u where u.id = v_me and u.status = 'active') then
    raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  -- Pedido sem resposta: quem pediu cancela; o dono recusa. Aceito: antes do dia da retirada.
  if not ((v_request.status = 'requested' and v_me = v_request.renter_id)
       or (v_request.status = 'accepted' and v_request.starts_on > v_today
           and v_request.received_at is null and v_request.deposit_returned_at is null)) then
    raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  update public.rental_requests set status = 'cancelled', cancelled_by = v_me, decided_at = now(), close_reason = v_reason,
    deposit_returned_at = case when paid_at is not null then now() end,
    deposit_to_owner_cents = case when paid_at is not null then 0 end,
    rent_refund_cents = case when paid_at is not null then rent_cents end
    where id = p_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  select person, v_me, 'rental_decision', 'system',
         case when v_request.paid_at is not null then 'Aluguel cancelado: valor devolvido' else 'Aluguel cancelado' end,
         left(v_request.item_name, 140) || coalesce(' · Motivo: ' || v_reason, ''),
         case when person = v_request.owner_id then 'pedidos.html?aba=vendas&tipo=alugueis' else 'pedidos.html?tipo=alugueis' end, 'Ver pedido'
    from (select case when v_me = v_request.renter_id then v_request.owner_id else v_request.renter_id end as person
          -- Com dinheiro envolvido, quem alugou é avisado mesmo quando foi quem cancelou.
          union select v_request.renter_id where v_request.paid_at is not null) people;
end $$;

create function public.cancel_product_order(p_order_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_order public.product_orders; v_reason text := left(nullif(btrim(coalesce(p_reason, '')), ''), 280);
begin
  update public.product_orders set status = 'cancelled', cancelled_by = v_me, cancel_reason = v_reason, updated_at = now()
  where id = p_order_id and v_me in (buyer_id, seller_id) and status in ('awaiting_shipping', 'awaiting_payment')
  returning * into v_order;
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (case when v_me = v_order.buyer_id then v_order.seller_id else v_order.buyer_id end, v_me, 'product_order', 'system',
          'Pedido cancelado', 'Um pedido de produto foi cancelado.' || coalesce(' · Motivo: ' || v_reason, ''),
          'produtos.html?ver=pedidos' || case when v_me = v_order.buyer_id then '&aba=vendas' else '' end, 'Ver pedido');
end $$;

-- A pessoa tira do próprio histórico; se o aluguel mudar de situação, ele volta a aparecer.
create table public.rental_hidden (
  rental_id uuid not null references public.rental_requests (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  state text not null check (state in ('returned', 'finished', 'declined', 'cancelled', 'expired')),
  primary key (rental_id, user_id)
);
alter table public.rental_hidden enable row level security;
revoke all on public.rental_hidden from public, anon, authenticated;
grant select on public.rental_hidden to authenticated;
create policy rental_hidden_own on public.rental_hidden for select to authenticated using (user_id = (select auth.uid()));

create function public.hide_rental(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests; v_state text;
begin
  select * into v_request from public.rental_requests r where r.id = p_id;
  if v_request.id is null or v_me is null or v_me not in (v_request.renter_id, v_request.owner_id) then
    raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  v_state := case
    when v_request.status in ('declined', 'cancelled') then v_request.status
    when v_request.status <> 'accepted' then null
    when v_request.deposit_returned_at is not null then 'finished'
    when v_request.problem_at is not null or v_request.team_requested_at is not null then null
    -- Devolvido: quem alugou já fez a sua parte; o dono ainda precisa encerrar.
    when v_request.returned_at is not null and v_me = v_request.renter_id then 'returned'
    when v_request.paid_at is null and v_request.pay_by < now() then 'expired'
    else null end;
  if v_state is null then raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  insert into public.rental_hidden (rental_id, user_id, state) values (p_id, v_me, v_state)
  on conflict (rental_id, user_id) do update set state = excluded.state;
end $$;

revoke all on function public.decide_rental(uuid, boolean, text), public.cancel_rental(uuid, text),
  public.cancel_product_order(uuid, text), public.hide_rental(uuid) from public, anon;
grant execute on function public.decide_rental(uuid, boolean, text), public.cancel_rental(uuid, text),
  public.cancel_product_order(uuid, text), public.hide_rental(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
