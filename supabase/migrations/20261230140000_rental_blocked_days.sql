-- Aluguel: o dono marca os dias em que o item não pode sair. Esses dias contam como ocupados. Só acrescenta.
-- Permissões: só o dono lê os dias marcados; ninguém grava direto, só pela função. Os outros veem apenas "ocupado".
-- Reversão: recriar request_rental como em 20261230130000, decide_rental e rental_busy_dates como em 20261230120000;
--           drop function public.set_rental_blocked(uuid, date, boolean); drop table public.rental_blocked_days.
begin;

create table public.rental_blocked_days (
  product_id uuid not null references public.products(id) on delete cascade,
  day date not null,
  primary key (product_id, day)
);
alter table public.rental_blocked_days enable row level security;
revoke all on public.rental_blocked_days from public, anon, authenticated;
grant select on public.rental_blocked_days to authenticated;
create policy rental_blocked_days_read on public.rental_blocked_days for select to authenticated
  using (exists (select 1 from public.products p where p.id = product_id and p.seller_id = (select auth.uid())));

create function public.set_rental_blocked(p_product_id uuid, p_day date, p_blocked boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_item public.products;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  -- A mesma trava de quem aceita um pedido: não dá para aceitar e bloquear o dia ao mesmo tempo.
  select * into v_item from public.products p where p.id = p_product_id for update;
  if v_item.id is null or v_item.seller_id is distinct from v_me or v_item.mode <> 'rent' or not private.can_rent_out(v_me) then
    raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_day is null or p_blocked is null or p_day < v_today or p_day > v_today + 120 then
    raise exception 'DOKE_RENTAL_DATES' using errcode = '22023'; end if;
  if not p_blocked then
    delete from public.rental_blocked_days b where b.product_id = p_product_id and b.day = p_day;
    return;
  end if;
  if exists (select 1 from public.rental_requests r where r.product_id = p_product_id and r.status = 'accepted'
      and p_day between r.starts_on and r.ends_on) then
    raise exception 'DOKE_RENTAL_BUSY' using errcode = 'P0001'; end if;
  insert into public.rental_blocked_days (product_id, day) values (p_product_id, p_day) on conflict do nothing;
end $$;
revoke all on function public.set_rental_blocked(uuid, date, boolean) from public, anon, authenticated;
grant execute on function public.set_rental_blocked(uuid, date, boolean) to authenticated;

-- Datas ocupadas, sem dizer por quê nem por quem.
create or replace function public.rental_busy_dates(p_product_id uuid)
returns table (starts_on date, ends_on date)
language sql stable security definer set search_path = '' as $$
  select busy.starts_on, busy.ends_on from (
    select r.product_id, r.starts_on, r.ends_on from public.rental_requests r where r.status = 'accepted'
    union all
    select b.product_id, b.day, b.day from public.rental_blocked_days b
  ) busy join public.products p on p.id = busy.product_id
   where busy.product_id = p_product_id and p.review_status = 'approved' and not p.paused
     and busy.ends_on >= (now() at time zone 'America/Sao_Paulo')::date
   order by busy.starts_on
$$;

create or replace function public.request_rental(p_product_id uuid, p_starts_on date, p_ends_on date) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_item public.products; v_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_me is null or not private.can_rent_out(v_me) then
    raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  select * into v_item from public.products p where p.id = p_product_id for share;
  if v_item.id is null or v_item.mode <> 'rent' or v_item.review_status <> 'approved' or v_item.paused
     or v_item.seller_id = v_me or not private.can_rent_out(v_item.seller_id) then
    raise exception 'DOKE_RENTAL_NOT_AVAILABLE' using errcode = 'P0001'; end if;
  if p_starts_on is null or p_ends_on is null or p_starts_on < v_today or p_starts_on > v_today + 90
     or p_ends_on <= p_starts_on or p_ends_on - p_starts_on > 30 then
    raise exception 'DOKE_RENTAL_DATES' using errcode = '22023'; end if;
  -- O dia da devolução ainda é de quem alugou: a próxima retirada é no dia seguinte.
  if exists (select 1 from public.rental_requests r where r.product_id = p_product_id and r.status = 'accepted'
      and daterange(r.starts_on, r.ends_on, '[]') && daterange(p_starts_on, p_ends_on, '[]')) then
    raise exception 'DOKE_RENTAL_BUSY' using errcode = 'P0001'; end if;
  if exists (select 1 from public.rental_blocked_days b where b.product_id = p_product_id and b.day between p_starts_on and p_ends_on) then
    raise exception 'DOKE_RENTAL_BUSY' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('rental:' || v_me::text, 0));
  if exists (select 1 from public.rental_requests r where r.product_id = p_product_id and r.renter_id = v_me and r.status = 'requested') then
    raise exception 'DOKE_RENTAL_ALREADY_ASKED' using errcode = 'P0001'; end if;
  -- Limites para não encher o dono de avisos.
  if (select count(*) from public.rental_requests r where r.renter_id = v_me and r.status = 'requested') >= 5
     or (select count(*) from public.rental_requests r where r.renter_id = v_me and r.product_id = p_product_id
           and r.created_at > now() - interval '1 day') >= 3 then
    raise exception 'DOKE_RENTAL_LIMIT' using errcode = '54000'; end if;
  insert into public.rental_requests (product_id, renter_id, owner_id, item_name, starts_on, ends_on, day_cents, deposit_cents, rent_cents)
  values (p_product_id, v_me, v_item.seller_id, v_item.name, p_starts_on, p_ends_on, v_item.rental_day_cents, v_item.rental_deposit_cents,
    private.rental_price(p_ends_on - p_starts_on, v_item.rental_day_cents, v_item.rental_week_cents, v_item.rental_month_cents))
  returning id into v_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_item.seller_id, v_me, 'rental_request', 'system', 'Pedido para alugar ' || left(v_item.name, 60),
          'Retirada ' || to_char(p_starts_on, 'DD/MM') || ', devolução ' || to_char(p_ends_on, 'DD/MM'),
          'produto.html?id=' || p_product_id || '#aluguel', 'Responder');
  return v_id;
end $$;

create or replace function public.decide_rental(p_id uuid, p_accept boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests; v_other public.rental_requests;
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
  update public.rental_requests set status = case when p_accept then 'accepted' else 'declined' end, decided_at = now()
   where id = p_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_request.renter_id, v_me, 'rental_decision', 'system',
          case when p_accept then 'Aluguel aceito' else 'Aluguel recusado' end, left(v_request.item_name, 140),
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

commit;
