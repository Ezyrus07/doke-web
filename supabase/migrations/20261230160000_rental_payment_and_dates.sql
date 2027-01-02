-- Aluguel: pagamento de TESTE (diárias + caução) em até 24h do aceite, e mudança de data antes de pagar.
-- Nenhum valor é cobrado e nada vai para a carteira. O pagamento só funciona no projeto de teste.
-- "Aceito" continua sendo a situação; pago é paid_at preenchido. Sem pagar no prazo, o pedido é cancelado.
-- Permissões: a tabela segue sem escrita direta. Só quem aluga paga e pede outra data; só o dono aceita a
-- mudança (quem pediu pode desistir dela). Só acrescenta colunas.
-- Reversão: drop function public.pay_rental_test(uuid, integer, text), public.ask_rental_change(uuid, date, date),
--   public.decide_rental_change(uuid, boolean, date, date), public.sync_rentals(), private.expire_rentals(uuid, uuid);
--   drop trigger rental_requests_deadline on public.rental_requests; drop function private.rental_deadline();
--   recriar cancel_rental como em 20261230120000 e rental_busy_dates como em 20261230140000;
--   alter table public.rental_requests drop column pay_by, drop column paid_at, drop column payment_method,
--   drop column new_starts_on, drop column new_ends_on, drop column new_rent_cents, drop column change_asks.
begin;

alter table public.rental_requests
  add column pay_by timestamptz,
  add column paid_at timestamptz,
  add column payment_method text check (payment_method in ('sandbox_pix', 'sandbox_credit_card')),
  add column new_starts_on date,
  add column new_ends_on date,
  add column new_rent_cents integer check (new_rent_cents > 0),
  add column change_asks smallint not null default 0;

-- Quem já estava aceito ganha as 24h a partir de agora.
update public.rental_requests set pay_by = now() + interval '24 hours'
 where status = 'accepted' and ends_on >= (now() at time zone 'America/Sao_Paulo')::date;

-- Ao mudar de situação: o aceite abre o prazo, e uma proposta de data que ficou para trás some.
create function private.rental_deadline() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'accepted' then new.pay_by := now() + interval '24 hours'; end if;
    new.new_starts_on := null; new.new_ends_on := null; new.new_rent_cents := null;
  end if;
  return new;
end $$;
revoke all on function private.rental_deadline() from public;
create trigger rental_requests_deadline before update on public.rental_requests
  for each row execute function private.rental_deadline();

-- Cancela o que passou do prazo, de um item ou de uma pessoa, e avisa os dois uma vez.
create function private.expire_rentals(p_product_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_request public.rental_requests;
begin
  for v_request in
    update public.rental_requests r set status = 'cancelled', decided_at = now()
     where r.status = 'accepted' and r.paid_at is null and r.pay_by < now()
       and (r.product_id = p_product_id or p_user_id in (r.renter_id, r.owner_id))
    returning r.*
  loop
    insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
    select person, 'rental_decision', 'system', 'Aluguel cancelado por falta de pagamento', left(v_request.item_name, 140),
           coalesce('produto.html?id=' || v_request.product_id || '#aluguel', 'produtos.html'), 'Ver item'
      from unnest(array[v_request.renter_id, v_request.owner_id]) as person;
  end loop;
end $$;
revoke all on function private.expire_rentals(uuid, uuid) from public;

-- A tela chama antes de listar os aluguéis de quem está vendo.
create function public.sync_rentals() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'DOKE_RENTAL_NOT_ALLOWED'; end if;
  perform private.expire_rentals(null, auth.uid());
end $$;
revoke all on function public.sync_rentals() from public, anon;
grant execute on function public.sync_rentals() to authenticated;

-- O calendário do item também derruba o que venceu, antes de dizer quais dias estão ocupados.
create or replace function public.rental_busy_dates(p_product_id uuid)
returns table (starts_on date, ends_on date)
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.expire_rentals(p_product_id, null);
  return query
    select busy.starts_on, busy.ends_on from (
      select r.product_id, r.starts_on, r.ends_on from public.rental_requests r where r.status = 'accepted'
      union all
      select b.product_id, b.day, b.day from public.rental_blocked_days b
    ) busy join public.products p on p.id = busy.product_id
     where busy.product_id = p_product_id and p.review_status = 'approved' and not p.paused
       and busy.ends_on >= (now() at time zone 'America/Sao_Paulo')::date
     order by busy.starts_on;
end $$;

-- Aluguel pago não se cancela sozinho: ainda não há devolução do valor.
create or replace function public.cancel_rental(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into v_request from public.rental_requests r where r.id = p_id for update;
  if v_request.id is null or v_me is null or v_me not in (v_request.renter_id, v_request.owner_id)
     or not exists (select 1 from public.users u where u.id = v_me and u.status = 'active') then
    raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  if v_request.paid_at is not null then
    raise exception 'DOKE_RENTAL_PAID' using errcode = 'P0001'; end if;
  -- Pedido sem resposta: quem pediu cancela; o dono recusa.
  if not ((v_request.status = 'requested' and v_me = v_request.renter_id)
       or (v_request.status = 'accepted' and v_request.starts_on > v_today)) then
    raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  update public.rental_requests set status = 'cancelled', cancelled_by = v_me, decided_at = now() where id = p_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (case when v_me = v_request.renter_id then v_request.owner_id else v_request.renter_id end, v_me,
          'rental_decision', 'system', 'Aluguel cancelado', left(v_request.item_name, 140),
          coalesce('produto.html?id=' || v_request.product_id || '#aluguel', 'produtos.html'), 'Ver pedido');
end $$;

create function public.pay_rental_test(p_id uuid, p_expected_cents integer, p_method text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests; v_name text;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  perform private.assert_staging_finance_sandbox();
  if p_method is null or p_method not in ('pix', 'credit_card') then
    raise exception using errcode = '22023', message = 'DOKE_PAYMENT_METHOD_INVALID'; end if;
  select * into v_request from public.rental_requests r
   where r.id = p_id and r.renter_id = v_me and private.can_rent_out(v_me)
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_RENTAL_NOT_ALLOWED'; end if;
  -- Um segundo toque encontra o aluguel pago e não repete nada.
  if v_request.paid_at is not null then return; end if;
  if v_request.status <> 'accepted' or v_request.ends_on < v_today then
    raise exception using errcode = 'P0001', message = 'DOKE_RENTAL_CHANGED'; end if;
  if v_request.pay_by < now() then
    raise exception using errcode = 'P0001', message = 'DOKE_RENTAL_EXPIRED'; end if;
  if p_expected_cents is distinct from v_request.rent_cents + v_request.deposit_cents then
    raise exception using errcode = 'P0001', message = 'DOKE_RENTAL_CHANGED'; end if;
  perform 1 from public.products p where p.id = v_request.product_id and p.review_status = 'approved' and not p.paused for share;
  if not found or not private.can_rent_out(v_request.owner_id) then
    raise exception using errcode = 'P0001', message = 'DOKE_RENTAL_NOT_AVAILABLE'; end if;
  -- Pagar mantém as datas atuais: a proposta de mudança que houver é descartada.
  update public.rental_requests set paid_at = now(), payment_method = 'sandbox_' || p_method,
    new_starts_on = null, new_ends_on = null, new_rent_cents = null where id = p_id;
  select '@' || username into v_name from public.user_profiles where user_id = v_me and username <> '';
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_request.owner_id, v_me, 'rental_decision', 'system', 'Aluguel pago (teste)',
          coalesce(v_name, 'Um cliente') || ' pagou o aluguel. Nenhum valor real foi cobrado.',
          'pedidos.html?aba=vendas&tipo=alugueis', 'Ver pedido');
end $$;
revoke all on function public.pay_rental_test(uuid, integer, text) from public, anon;
grant execute on function public.pay_rental_test(uuid, integer, text) to authenticated;

-- Quem aluga propõe outras datas. Nada muda até o dono aceitar.
create function public.ask_rental_change(p_id uuid, p_starts_on date, p_ends_on date) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests; v_item public.products;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into v_request from public.rental_requests r where r.id = p_id and r.renter_id = v_me for update;
  if v_request.id is null or not private.can_rent_out(v_me) then
    raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  if v_request.status not in ('requested', 'accepted') or v_request.paid_at is not null or v_request.pay_by < now() then
    raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  if v_request.new_starts_on is not null then
    raise exception 'DOKE_RENTAL_CHANGE_PENDING' using errcode = 'P0001'; end if;
  -- Cada proposta avisa o dono: há um teto por pedido.
  if v_request.change_asks >= 5 then
    raise exception 'DOKE_RENTAL_LIMIT' using errcode = '54000'; end if;
  select * into v_item from public.products p where p.id = v_request.product_id for share;
  if v_item.id is null or v_item.mode <> 'rent' or v_item.review_status <> 'approved' or v_item.paused then
    raise exception 'DOKE_RENTAL_NOT_AVAILABLE' using errcode = 'P0001'; end if;
  if p_starts_on is null or p_ends_on is null or p_starts_on < v_today or p_starts_on > v_today + 90
     or p_ends_on <= p_starts_on or p_ends_on - p_starts_on > 30
     or (p_starts_on = v_request.starts_on and p_ends_on = v_request.ends_on) then
    raise exception 'DOKE_RENTAL_DATES' using errcode = '22023'; end if;
  if exists (select 1 from public.rental_requests r where r.product_id = v_item.id and r.id <> p_id and r.status = 'accepted'
        and daterange(r.starts_on, r.ends_on, '[]') && daterange(p_starts_on, p_ends_on, '[]'))
     or exists (select 1 from public.rental_blocked_days b where b.product_id = v_item.id and b.day between p_starts_on and p_ends_on) then
    raise exception 'DOKE_RENTAL_BUSY' using errcode = 'P0001'; end if;
  update public.rental_requests set new_starts_on = p_starts_on, new_ends_on = p_ends_on, change_asks = change_asks + 1,
    new_rent_cents = private.rental_price(p_ends_on - p_starts_on, v_item.rental_day_cents, v_item.rental_week_cents, v_item.rental_month_cents)
   where id = p_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_request.owner_id, v_me, 'rental_request', 'system', 'Pedido para mudar a data',
          'Retirada ' || to_char(p_starts_on, 'DD/MM') || ', devolução ' || to_char(p_ends_on, 'DD/MM'),
          'pedidos.html?aba=vendas&tipo=alugueis', 'Responder');
end $$;
revoke all on function public.ask_rental_change(uuid, date, date) from public, anon;
grant execute on function public.ask_rental_change(uuid, date, date) to authenticated;

-- O dono aceita ou recusa as datas que viu; quem pediu só pode desistir da proposta.
create function public.decide_rental_change(p_id uuid, p_accept boolean, p_starts_on date, p_ends_on date) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests; v_other public.rental_requests;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_accept is null then raise exception 'DOKE_RENTAL_ANSWER' using errcode = '22023'; end if;
  select * into v_request from public.rental_requests r where r.id = p_id;
  if v_request.id is null or v_me is null or v_me not in (v_request.owner_id, v_request.renter_id)
     or (p_accept and v_me <> v_request.owner_id) or not private.can_rent_out(v_me) then
    raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  -- A mesma trava de quem aceita um pedido ou fecha um dia.
  perform 1 from public.products p where p.id = v_request.product_id for update;
  select * into v_request from public.rental_requests r where r.id = p_id for update;
  if v_request.new_starts_on is null or v_request.new_starts_on is distinct from p_starts_on
     or v_request.new_ends_on is distinct from p_ends_on or v_request.paid_at is not null then
    raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  if not p_accept then
    update public.rental_requests set new_starts_on = null, new_ends_on = null, new_rent_cents = null where id = p_id;
  else
    if v_request.product_id is null or p_starts_on < v_today or v_request.pay_by < now()
       or not private.can_rent_out(v_request.renter_id) then
      raise exception 'DOKE_RENTAL_NOT_AVAILABLE' using errcode = 'P0001'; end if;
    if exists (select 1 from public.rental_requests r where r.product_id = v_request.product_id and r.id <> p_id and r.status = 'accepted'
          and daterange(r.starts_on, r.ends_on, '[]') && daterange(p_starts_on, p_ends_on, '[]'))
       or exists (select 1 from public.rental_blocked_days b where b.product_id = v_request.product_id and b.day between p_starts_on and p_ends_on) then
      raise exception 'DOKE_RENTAL_BUSY' using errcode = 'P0001'; end if;
    -- Aceitar a mudança é aceitar o aluguel com as datas novas, com um prazo novo para pagar.
    update public.rental_requests set starts_on = p_starts_on, ends_on = p_ends_on, rent_cents = v_request.new_rent_cents,
      status = 'accepted', pay_by = now() + interval '24 hours', decided_at = now(),
      new_starts_on = null, new_ends_on = null, new_rent_cents = null where id = p_id;
    for v_other in
      update public.rental_requests r set status = 'declined', decided_at = now()
       where r.product_id = v_request.product_id and r.status = 'requested'
         and daterange(r.starts_on, r.ends_on, '[]') && daterange(p_starts_on, p_ends_on, '[]')
      returning r.*
    loop
      insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
      values (v_other.renter_id, v_me, 'rental_decision', 'system', 'Essas datas já foram reservadas',
              left(v_other.item_name, 140), 'produto.html?id=' || v_other.product_id || '#aluguel', 'Escolher outras');
    end loop;
  end if;
  if v_me = v_request.owner_id then
    insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
    values (v_request.renter_id, v_me, 'rental_decision', 'system',
            case when p_accept then 'Nova data aceita' else 'Nova data recusada' end, left(v_request.item_name, 140),
            'pedidos.html?tipo=alugueis', 'Ver pedido');
  end if;
end $$;
revoke all on function public.decide_rental_change(uuid, boolean, date, date) from public, anon;
grant execute on function public.decide_rental_change(uuid, boolean, date, date) to authenticated;

notify pgrst, 'reload schema';
commit;
