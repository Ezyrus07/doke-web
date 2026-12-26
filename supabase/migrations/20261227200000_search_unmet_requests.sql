-- Quem procura e não acha fica registrado, para saber que profissionais chamar.
-- A pessoa logada grava e lê só o que é dela; admin e moderador leem tudo. Ninguém altera ou apaga pelo site.
begin;

create table public.search_unmet_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  query text not null default '' check (char_length(query) <= 120),
  category text not null default '' check (char_length(category) <= 80),
  state text not null default '' check (state ~ '^([A-Z]{2})?$'),
  city text not null default '' check (char_length(city) <= 120),
  neighborhood text not null default '' check (char_length(neighborhood) <= 120),
  created_at timestamptz not null default now(),
  check (query <> '' or category <> '' or city <> '' or state <> '')
);

-- O mesmo pedido da mesma pessoa conta uma vez.
create unique index search_unmet_requests_once
  on public.search_unmet_requests (user_id, lower(query), lower(category), state, lower(city), lower(neighborhood));

alter table public.search_unmet_requests enable row level security;
revoke all on public.search_unmet_requests from anon, authenticated;
grant select on public.search_unmet_requests to authenticated;
grant insert (query, category, state, city, neighborhood) on public.search_unmet_requests to authenticated;

create policy search_unmet_requests_insert_own on public.search_unmet_requests
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy search_unmet_requests_read on public.search_unmet_requests
  for select to authenticated using (user_id = (select auth.uid()) or public.is_admin_or_moderator());

commit;
