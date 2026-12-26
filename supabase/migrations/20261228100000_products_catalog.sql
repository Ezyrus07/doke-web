-- Kontrat — Produtos, etapa 1: catálogo. O prestador publica; o admin confere antes de aparecer.
-- Variação (tamanho, cor) guarda preço e estoque. Sem compra nesta etapa.
-- Reversão: drop table public.product_media, public.product_variants, public.products, public.product_categories cascade;
--           drop das funções *product* e das políticas product_media_files*; esvaziar e remover o bucket product-media.
begin;

create table public.product_categories (
  id text primary key check (id ~ '^[a-z-]{2,40}$'),
  name text not null check (char_length(name) between 2 and 60),
  sort_order smallint not null default 0
);
insert into public.product_categories (id, name, sort_order) values
  ('comidas', 'Comidas e doces', 1), ('beleza', 'Beleza e cuidados', 2), ('limpeza', 'Limpeza', 3),
  ('casa', 'Casa e decoração', 4), ('moda', 'Roupas e acessórios', 5), ('artesanato', 'Artesanato', 6),
  ('ferramentas', 'Ferramentas e materiais', 7), ('eletronicos', 'Eletrônicos e peças', 8), ('outros', 'Outros', 99);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.users(id) on delete cascade,
  category_id text not null references public.product_categories(id),
  name text not null check (char_length(btrim(name)) between 3 and 120),
  description text not null check (char_length(btrim(description)) between 10 and 4000),
  city text not null check (char_length(btrim(city)) between 2 and 80),
  state text not null check (state ~ '^[A-Z]{2}$'),
  district text check (district is null or char_length(district) <= 100),
  offers_pickup boolean not null default true,
  offers_delivery boolean not null default false,
  delivery_fee_cents integer not null default 0 check (delivery_fee_cents between 0 and 100000),
  paused boolean not null default false,
  review_status text not null default 'pending' check (review_status in ('pending', 'approved', 'rejected', 'removed')),
  reviewed_at timestamptz,
  reviewed_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (offers_pickup or offers_delivery)
);
create index products_listing_idx on public.products (category_id, created_at desc) where review_status = 'approved' and not paused;
create index products_seller_idx on public.products (seller_id, created_at desc);
create index products_pending_idx on public.products (updated_at) where review_status = 'pending';

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  label text not null default 'Único' check (char_length(btrim(label)) between 1 and 60),
  price_cents integer not null check (price_cents between 100 and 10000000),
  stock integer not null default 0 check (stock between 0 and 100000),
  sort_order smallint not null default 0,
  unique (product_id, label)
);

create table public.product_media (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  sort_order smallint not null default 0,
  created_at timestamptz not null default now()
);
create index product_media_product_idx on public.product_media (product_id, sort_order);

-- Quem pode vender: conta ativa com perfil profissional ativo.
create function public.can_sell_products(p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.users u
    join public.professional_profiles p on p.user_id = u.id
   where u.id = p_user_id and u.status = 'active' and p.setup_status = 'active')
$$;
revoke all on function public.can_sell_products(uuid) from public;
grant execute on function public.can_sell_products(uuid) to anon, authenticated;

create function public.can_review_products() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.users u where u.id = auth.uid() and u.status = 'active' and u.role = 'admin')
$$;
revoke all on function public.can_review_products() from public;
grant execute on function public.can_review_products() to anon, authenticated;

-- Tetos.
create function private.product_count(p_seller uuid) returns bigint
language sql stable security definer set search_path = ''
as $$ select count(*) from public.products where seller_id = p_seller $$;
create function private.product_child_count(p_product uuid, p_kind text) returns bigint
language sql stable security definer set search_path = ''
as $$
  select case p_kind when 'media' then (select count(*) from public.product_media where product_id = p_product)
                     else (select count(*) from public.product_variants where product_id = p_product) end
$$;
revoke all on function private.product_count(uuid), private.product_child_count(uuid, text) from public, anon;
grant execute on function private.product_count(uuid), private.product_child_count(uuid, text) to authenticated;

-- Mudar o que se lê no anúncio volta para a revisão. Preço, estoque e pausa não.
create function private.product_text_changed() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.updated_at := now();
  if (new.name, new.description, new.category_id, new.city, new.state, new.district)
       is distinct from (old.name, old.description, old.category_id, old.city, old.state, old.district)
     and old.review_status <> 'removed' then
    new.review_status := 'pending';
  end if;
  return new;
end $$;
create trigger products_text_changed before update on public.products
  for each row when (current_user = 'authenticated') execute function private.product_text_changed();

create function private.product_content_changed() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.products set review_status = 'pending', updated_at = now()
   where id = new.product_id and review_status in ('approved', 'rejected');
  return new;
end $$;
create trigger product_media_added after insert on public.product_media
  for each row execute function private.product_content_changed();
create trigger product_variant_named after insert or update of label on public.product_variants
  for each row execute function private.product_content_changed();
revoke all on function private.product_text_changed(), private.product_content_changed() from public, anon, authenticated;

alter table public.product_categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.product_media enable row level security;
revoke all on public.product_categories, public.products, public.product_variants, public.product_media from public, anon, authenticated;

grant select on public.product_categories to anon, authenticated;
-- reviewed_by fica de fora; review_status não se grava direto.
grant select (id, seller_id, category_id, name, description, city, state, district, offers_pickup, offers_delivery,
  delivery_fee_cents, paused, review_status, created_at, updated_at) on public.products to anon, authenticated;
grant insert (id, seller_id, category_id, name, description, city, state, district, offers_pickup, offers_delivery, delivery_fee_cents)
  on public.products to authenticated;
grant update (category_id, name, description, city, state, district, offers_pickup, offers_delivery, delivery_fee_cents, paused)
  on public.products to authenticated;
grant delete on public.products to authenticated;
grant select on public.product_variants, public.product_media to anon, authenticated;
grant insert (id, product_id, label, price_cents, stock, sort_order), update (label, price_cents, stock, sort_order), delete
  on public.product_variants to authenticated;
grant insert (id, product_id, sort_order), update (sort_order), delete on public.product_media to authenticated;

create policy product_categories_read on public.product_categories for select to anon, authenticated using (true);

create policy products_read on public.products for select to anon, authenticated using (
  (review_status = 'approved' and not paused and public.can_sell_products(seller_id))
  or seller_id = (select auth.uid())
  or public.can_review_products()
);
create policy products_add on public.products for insert to authenticated with check (
  seller_id = (select auth.uid()) and public.can_sell_products(seller_id) and private.product_count(seller_id) < 100
);
create policy products_edit on public.products for update to authenticated
  using (seller_id = (select auth.uid()) and review_status <> 'removed')
  with check (seller_id = (select auth.uid()));
create policy products_delete on public.products for delete to authenticated
  using (seller_id = (select auth.uid()) and review_status <> 'removed');

-- Variações e fotos seguem o que a pessoa pode ver do produto.
create policy product_variants_read on public.product_variants for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id));
create policy product_media_read on public.product_media for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id));
create policy product_variants_add on public.product_variants for insert to authenticated with check (
  private.product_child_count(product_id, 'variant') < 30
  and exists (select 1 from public.products p where p.id = product_id and p.seller_id = (select auth.uid()))
);
create policy product_variants_edit on public.product_variants for update to authenticated
  using (exists (select 1 from public.products p where p.id = product_id and p.seller_id = (select auth.uid())))
  with check (exists (select 1 from public.products p where p.id = product_id and p.seller_id = (select auth.uid())));
create policy product_variants_delete on public.product_variants for delete to authenticated
  using (exists (select 1 from public.products p where p.id = product_id and p.seller_id = (select auth.uid())));
create policy product_media_add on public.product_media for insert to authenticated with check (
  private.product_child_count(product_id, 'media') < 8
  and exists (select 1 from public.products p where p.id = product_id and p.seller_id = (select auth.uid()))
  -- A foto precisa já ter sido enviada para a pasta do dono.
  and exists (select 1 from storage.objects o where o.bucket_id = 'product-media'
    and o.name = (select auth.uid())::text || '/' || product_media.id::text)
);
create policy product_media_edit on public.product_media for update to authenticated
  using (exists (select 1 from public.products p where p.id = product_id and p.seller_id = (select auth.uid())))
  with check (exists (select 1 from public.products p where p.id = product_id and p.seller_id = (select auth.uid())));
create policy product_media_delete on public.product_media for delete to authenticated
  using (exists (select 1 from public.products p where p.id = product_id and p.seller_id = (select auth.uid())));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-media', 'product-media', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

-- Sem política de troca: uma foto aprovada não pode ser substituída por outra no mesmo endereço.
create policy product_media_files_read on storage.objects for select to anon, authenticated using (
  bucket_id = 'product-media'
  and ((storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.product_media m join public.products p on p.id = m.product_id
      where storage.objects.name = p.seller_id::text || '/' || m.id::text))
);
create policy product_media_files_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'product-media'
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and public.can_sell_products((select auth.uid()))
);
-- Apagar o arquivo só depois de tirar a foto do produto: senão daria para pôr outra no lugar sem revisão.
create policy product_media_files_remove on storage.objects for delete to authenticated using (
  bucket_id = 'product-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and not exists (select 1 from public.product_media m
    where storage.objects.name = (select auth.uid())::text || '/' || m.id::text)
);

create function public.review_product(p_id uuid, p_decision text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare v_p public.products;
begin
  if not public.can_review_products() then raise exception 'DOKE_PRODUCT_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_decision not in ('approved', 'rejected', 'removed') then
    raise exception 'DOKE_PRODUCT_DECISION_INVALID' using errcode = '22023';
  end if;
  update public.products set review_status = p_decision, reviewed_at = now(), reviewed_by = auth.uid()
   where id = p_id returning * into v_p;
  if not found then raise exception 'DOKE_PRODUCT_NOT_FOUND' using errcode = 'P0002'; end if;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_p.seller_id, auth.uid(), 'product_review', 'system',
          case p_decision when 'approved' then 'Produto aprovado' when 'rejected' then 'Produto recusado' else 'Produto retirado' end,
          '"' || v_p.name || case p_decision when 'approved' then '" já aparece na loja.'
            when 'rejected' then '" precisa de ajustes antes de aparecer.' else '" foi retirado da loja.' end,
          'perfil-profissional.html', 'Ver produtos');
end $$;
revoke all on function public.review_product(uuid, text) from public, anon;
grant execute on function public.review_product(uuid, text) to authenticated;

commit;
