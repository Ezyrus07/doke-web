-- Aluguel, entrega 2: pedido com datas. O dono aceita ou recusa; um item não fica com duas pessoas nas mesmas datas.
-- Ainda sem pagamento. Valores são copiados do anúncio pelo banco, nunca enviados pela tela.
-- Permissões: a tabela só é lida pelas duas pessoas do pedido; ninguém grava direto, só pelas funções.
-- Reversão: drop trigger products_keep_rented on public.products; drop function private.keep_rented_product();
--           drop function public.request_rental(uuid, date, date), public.decide_rental(uuid, boolean),
--           public.cancel_rental(uuid), public.rental_busy_dates(uuid); drop table public.rental_requests.
begin;

create table public.rental_requests (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products(id) on delete set null,
  renter_id uuid not null references public.users(id) on delete cascade,
  owner_id uuid not null references public.users(id) on delete cascade,
  item_name text not null,
  starts_on date not null,
  ends_on date not null,
  day_cents integer not null check (day_cents > 0),
  deposit_cents integer not null check (deposit_cents >= 0),
  status text not null default 'requested' check (status in ('requested', 'accepted', 'declined', 'cancelled')),
  cancelled_by uuid,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check (ends_on > starts_on and ends_on - starts_on <= 30),
  check (renter_id <> owner_id)
);
create index rental_requests_product_idx on public.rental_requests (product_id, status);
create index rental_requests_renter_idx on public.rental_requests (renter_id, created_at desc);
create index rental_requests_owner_idx on public.rental_requests (owner_id, created_at desc);
create unique index rental_requests_one_waiting on public.rental_requests (product_id, renter_id) where status = 'requested';

alter table public.rental_requests enable row level security;
revoke all on public.rental_requests from public, anon, authenticated;
grant select on public.rental_requests to authenticated;
create policy rental_requests_read on public.rental_requests for select to authenticated
  using ((select auth.uid()) in (renter_id, owner_id));

create function public.request_rental(p_product_id uuid, p_starts_on date, p_ends_on date) returns uuid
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
  perform pg_advisory_xact_lock(hashtextextended('rental:' || v_me::text, 0));
  if exists (select 1 from public.rental_requests r where r.product_id = p_product_id and r.renter_id = v_me and r.status = 'requested') then
    raise exception 'DOKE_RENTAL_ALREADY_ASKED' using errcode = 'P0001'; end if;
  -- Limites para não encher o dono de avisos.
  if (select count(*) from public.rental_requests r where r.renter_id = v_me and r.status = 'requested') >= 5
     or (select count(*) from public.rental_requests r where r.renter_id = v_me and r.product_id = p_product_id
           and r.created_at > now() - interval '1 day') >= 3 then
    raise exception 'DOKE_RENTAL_LIMIT' using errcode = '54000'; end if;
  insert into public.rental_requests (product_id, renter_id, owner_id, item_name, starts_on, ends_on, day_cents, deposit_cents)
  values (p_product_id, v_me, v_item.seller_id, v_item.name, p_starts_on, p_ends_on, v_item.rental_day_cents, v_item.rental_deposit_cents)
  returning id into v_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_item.seller_id, v_me, 'rental_request', 'system', 'Pedido para alugar ' || left(v_item.name, 60),
          'Retirada ' || to_char(p_starts_on, 'DD/MM') || ', devolução ' || to_char(p_ends_on, 'DD/MM'),
          'produto.html?id=' || p_product_id || '#aluguel', 'Responder');
  return v_id;
end $$;

-- Só o dono responde. Ao aceitar, os outros pedidos das mesmas datas são recusados.
create function public.decide_rental(p_id uuid, p_accept boolean) returns void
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

-- Qualquer uma das duas pessoas desiste antes do dia da retirada.
create function public.cancel_rental(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into v_request from public.rental_requests r where r.id = p_id for update;
  if v_request.id is null or v_me is null or v_me not in (v_request.renter_id, v_request.owner_id)
     or not exists (select 1 from public.users u where u.id = v_me and u.status = 'active') then
    raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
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

-- Datas já reservadas, sem dizer quem reservou.
create function public.rental_busy_dates(p_product_id uuid)
returns table (starts_on date, ends_on date)
language sql stable security definer set search_path = '' as $$
  select r.starts_on, r.ends_on from public.rental_requests r
    join public.products p on p.id = r.product_id
   where r.product_id = p_product_id and r.status = 'accepted' and p.review_status = 'approved' and not p.paused
     and r.ends_on >= (now() at time zone 'America/Sao_Paulo')::date
   order by r.starts_on
$$;

-- Quem anuncia não apaga um item com aluguel aceito em andamento. A exclusão da conta segue normal.
create function private.keep_rented_product() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and exists (select 1 from public.rental_requests r
      where r.product_id = old.id and r.status = 'accepted' and r.ends_on >= (now() at time zone 'America/Sao_Paulo')::date) then
    raise exception 'DOKE_RENTAL_IN_PROGRESS' using errcode = 'P0001'; end if;
  return old;
end $$;
revoke all on function private.keep_rented_product() from public;
create trigger products_keep_rented before delete on public.products
  for each row execute function private.keep_rented_product();

revoke all on function public.request_rental(uuid, date, date) from public, anon, authenticated;
revoke all on function public.decide_rental(uuid, boolean) from public, anon, authenticated;
revoke all on function public.cancel_rental(uuid) from public, anon, authenticated;
revoke all on function public.rental_busy_dates(uuid) from public, anon, authenticated;
grant execute on function public.request_rental(uuid, date, date) to authenticated;
grant execute on function public.decide_rental(uuid, boolean) to authenticated;
grant execute on function public.cancel_rental(uuid) to authenticated;
grant execute on function public.rental_busy_dates(uuid) to anon, authenticated;

commit;
