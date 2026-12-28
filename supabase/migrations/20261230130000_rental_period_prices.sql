-- Aluguel: preço opcional por semana e por mês. O total do pedido é calculado pelo banco.
-- Vale sempre a combinação mais barata: ninguém paga mais por ficar menos dias. Só acrescenta.
-- Reversão: recriar request_rental como em 20261230120000; drop function private.rental_price(integer, integer, integer, integer);
--           alter table public.rental_requests drop column rent_cents;
--           alter table public.products drop column rental_week_cents, drop column rental_month_cents.
begin;

alter table public.products
  add column rental_week_cents integer,
  add column rental_month_cents integer,
  add constraint products_rental_periods check (
    case when mode = 'rent'
      then (rental_week_cents is null or rental_week_cents between rental_day_cents and rental_day_cents::bigint * 7)
       and (rental_month_cents is null or rental_month_cents between coalesce(rental_week_cents, rental_day_cents) and rental_day_cents::bigint * 30)
      else rental_week_cents is null and rental_month_cents is null
    end);
grant select (rental_week_cents, rental_month_cents) on public.products to anon, authenticated;
grant insert (rental_week_cents, rental_month_cents) on public.products to authenticated;
grant update (rental_week_cents, rental_month_cents) on public.products to authenticated;

-- Semanas inteiras mais os dias que sobram (sem passar de outra semana); o mês é o teto. Pedido vai até 30 dias.
create function private.rental_price(p_days integer, p_day integer, p_week integer, p_month integer) returns integer
language sql immutable set search_path = ''
as $$
  select least(
    case when p_week is null then p_days::bigint * p_day
      else (p_days / 7)::bigint * p_week + least((p_days % 7)::bigint * p_day, p_week) end,
    p_month)::integer
$$;
revoke all on function private.rental_price(integer, integer, integer, integer) from public;

alter table public.rental_requests add column rent_cents integer check (rent_cents > 0);
update public.rental_requests set rent_cents = (ends_on - starts_on) * day_cents;
alter table public.rental_requests alter column rent_cents set not null;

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

commit;
