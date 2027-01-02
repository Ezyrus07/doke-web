-- Kontrat — Endereços: cada pessoa guarda outros endereços além do que está em uso.
-- delivery_addresses continua sendo o endereço em uso (a compra lê só ele); saved_addresses guarda os outros.
-- Cada um só vê e muda os próprios; quem vende e visitantes não leem nada. No máximo cinco guardados.
-- Reversão: drop function public.use_saved_address(uuid); drop table public.saved_addresses; drop function private.saved_address_count(uuid);
-- drop trigger release_addresses_on_account_deletion on public.users; drop function private.release_addresses();
begin;

create table public.saved_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  recipient text not null check (char_length(btrim(recipient)) between 3 and 80),
  postal_code text not null check (postal_code ~ '^[0-9]{8}$'),
  street text not null check (char_length(btrim(street)) between 2 and 120),
  number text not null check (char_length(btrim(number)) between 1 and 20),
  complement text check (complement is null or char_length(complement) <= 80),
  district text not null check (char_length(btrim(district)) between 2 and 100),
  city text not null check (char_length(btrim(city)) between 2 and 80),
  state text not null check (state ~ '^[A-Z]{2}$'),
  updated_at timestamptz not null default now()
);
create index saved_addresses_user_idx on public.saved_addresses (user_id);

-- Conta só os da própria pessoa; serve ao limite da regra de inserção.
create function private.saved_address_count(p_user uuid) returns bigint
language sql stable security definer set search_path = ''
as $$ select count(*) from public.saved_addresses where user_id = p_user and p_user = auth.uid() $$;
revoke all on function private.saved_address_count(uuid) from public, anon;
grant execute on function private.saved_address_count(uuid) to authenticated;

alter table public.saved_addresses enable row level security;
revoke all on public.saved_addresses from public, anon, authenticated;
grant select, delete on public.saved_addresses to authenticated;
grant insert (user_id, recipient, postal_code, street, number, complement, district, city, state, updated_at),
  update (recipient, postal_code, street, number, complement, district, city, state, updated_at)
  on public.saved_addresses to authenticated;

create policy saved_addresses_read on public.saved_addresses for select to authenticated using (user_id = (select auth.uid()));
create policy saved_addresses_add on public.saved_addresses for insert to authenticated
  with check (user_id = (select auth.uid()) and private.saved_address_count(user_id) < 5);
create policy saved_addresses_edit on public.saved_addresses for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy saved_addresses_delete on public.saved_addresses for delete to authenticated using (user_id = (select auth.uid()));

-- Troca o endereço em uso por um guardado, de uma vez só. Roda com as permissões de quem chama.
create function public.use_saved_address(p_address uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_next public.saved_addresses;
  v_now public.delivery_addresses;
begin
  select * into v_next from public.saved_addresses where id = p_address and user_id = auth.uid() for update;
  if not found then raise exception using errcode = 'P0002', message = 'DOKE_ADDRESS_NOT_FOUND'; end if;
  select * into v_now from public.delivery_addresses where user_id = auth.uid() for update;
  if found then
    update public.delivery_addresses set (recipient, postal_code, street, number, complement, district, city, state, updated_at)
      = (v_next.recipient, v_next.postal_code, v_next.street, v_next.number, v_next.complement, v_next.district, v_next.city, v_next.state, now())
      where user_id = auth.uid();
    update public.saved_addresses set (recipient, postal_code, street, number, complement, district, city, state, updated_at)
      = (v_now.recipient, v_now.postal_code, v_now.street, v_now.number, v_now.complement, v_now.district, v_now.city, v_now.state, now())
      where id = p_address;
  else
    insert into public.delivery_addresses (recipient, postal_code, street, number, complement, district, city, state)
    values (v_next.recipient, v_next.postal_code, v_next.street, v_next.number, v_next.complement, v_next.district, v_next.city, v_next.state);
    delete from public.saved_addresses where id = p_address;
  end if;
end $$;
revoke all on function public.use_saved_address(uuid) from public, anon;
grant execute on function public.use_saved_address(uuid) to authenticated;

-- Conta excluída não deixa endereços para trás; o pedido já feito guarda a própria cópia do lugar de entrega.
create function private.release_addresses() returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.saved_addresses where user_id = new.id;
  delete from public.delivery_addresses where user_id = new.id;
  return new;
end;
$$;
revoke all on function private.release_addresses() from public, anon, authenticated;
create trigger release_addresses_on_account_deletion after update of status on public.users
  for each row when (new.status = 'deleted') execute function private.release_addresses();

commit;
