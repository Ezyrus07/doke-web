-- Kontrat — Produtos: carrinho e endereço de entrega. Sem pedido nem pagamento nesta etapa.
-- O carrinho guarda só a opção e a quantidade: preço e estoque são sempre lidos do produto.
-- Cada pessoa só vê e muda o próprio carrinho e o próprio endereço; quem vende não lê nenhum dos dois.
-- Reversão: drop table public.cart_items, public.delivery_addresses; drop function private.cart_size(uuid);
begin;

create table public.cart_items (
  user_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  quantity smallint not null default 1 check (quantity between 1 and 99),
  created_at timestamptz not null default now(),
  primary key (user_id, variant_id)
);
create index cart_items_variant_idx on public.cart_items (variant_id);

create table public.delivery_addresses (
  user_id uuid primary key default auth.uid() references public.users(id) on delete cascade,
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

create function private.cart_size(p_user uuid) returns bigint
language sql stable security definer set search_path = ''
as $$ select count(*) from public.cart_items where user_id = p_user $$;
revoke all on function private.cart_size(uuid) from public, anon;
grant execute on function private.cart_size(uuid) to authenticated;

alter table public.cart_items enable row level security;
alter table public.delivery_addresses enable row level security;
revoke all on public.cart_items, public.delivery_addresses from public, anon, authenticated;
grant select, delete on public.cart_items to authenticated;
grant insert (user_id, variant_id, quantity), update (quantity) on public.cart_items to authenticated;
grant select, delete on public.delivery_addresses to authenticated;
grant insert (user_id, recipient, postal_code, street, number, complement, district, city, state, updated_at),
  update (recipient, postal_code, street, number, complement, district, city, state, updated_at)
  on public.delivery_addresses to authenticated;

create policy cart_items_read on public.cart_items for select to authenticated using (user_id = (select auth.uid()));
-- Só entra o que está à venda e não é da própria pessoa; o teto é de 30 opções.
create policy cart_items_add on public.cart_items for insert to authenticated with check (
  user_id = (select auth.uid()) and private.cart_size(user_id) < 30
  and exists (select 1 from public.product_variants v join public.products p on p.id = v.product_id
    where v.id = variant_id and p.review_status = 'approved' and not p.paused and p.seller_id <> (select auth.uid()))
);
create policy cart_items_edit on public.cart_items for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy cart_items_delete on public.cart_items for delete to authenticated using (user_id = (select auth.uid()));

create policy delivery_addresses_own on public.delivery_addresses for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

commit;
