-- Kontrat — Produtos: "Recebi o produto" e avaliação com até 3 fotos de como chegou.
-- Só quem comprou e confirmou o recebimento avalia, uma vez por produto do pedido. Sem edição.
-- A avaliação aparece para quem pode ver o produto; a escrita passa só pelas funções abaixo (RLS).
-- Reversão: drop function public.rate_product(uuid, uuid, integer, text, uuid[]), public.confirm_product_received(uuid);
--           drop table public.product_reviews; remover as políticas e o bucket product-review-media;
--           voltar private.is_closed_account_file e private.drop_closed_account_showcase (20261227120000);
--           alter table public.product_orders drop column received_at.
begin;

alter table public.product_orders add column received_at timestamptz;

create table public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.product_orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  reviewer_id uuid not null references public.users(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text check (char_length(comment) between 1 and 1000),
  photos uuid[] not null default '{}' check (cardinality(photos) <= 3),
  created_at timestamptz not null default now(),
  unique (order_id, product_id)
);
create index product_reviews_product_idx on public.product_reviews (product_id, created_at desc);
create index product_reviews_reviewer_idx on public.product_reviews (reviewer_id);
alter table public.product_reviews enable row level security;
revoke all on public.product_reviews from anon, authenticated;
grant select on public.product_reviews to anon, authenticated;
-- A consulta a products passa pela regra de leitura dele: produto fora do ar esconde as avaliações.
create policy product_reviews_read on public.product_reviews for select to anon, authenticated
  using (reviewer_id = (select auth.uid()) or exists (select 1 from public.products p where p.id = product_id));

create function public.confirm_product_received(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.product_orders; v_name text;
begin
  select * into v_order from public.product_orders
   where id = p_order_id and buyer_id = v_actor
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
  if v_order.status <> 'paid' then raise exception using errcode = 'P0001', message = 'DOKE_ORDER_NOT_PAID'; end if;
  if v_order.received_at is not null then return; end if;
  update public.product_orders set received_at = now(), updated_at = now() where id = v_order.id;
  select '@' || username into v_name from public.user_profiles where user_id = v_actor and username <> '';
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_order.seller_id, v_actor, 'product_order', 'system', 'Produto recebido',
          coalesce(v_name, 'Um cliente') || ' confirmou que recebeu o pedido.',
          'produtos.html?ver=pedidos&aba=vendas', 'Ver pedido');
end $$;
revoke all on function public.confirm_product_received(uuid) from public, anon;
grant execute on function public.confirm_product_received(uuid) to authenticated;

create function public.rate_product(p_order_id uuid, p_product_id uuid, p_rating integer, p_comment text, p_photos uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_order public.product_orders;
  v_photos uuid[] := coalesce(p_photos, '{}');
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
  v_name text;
begin
  select * into v_order from public.product_orders
   where id = p_order_id and buyer_id = v_actor
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
  if v_order.received_at is null then raise exception using errcode = 'P0001', message = 'DOKE_ORDER_NOT_RECEIVED'; end if;
  if not exists (select 1 from public.product_order_items where order_id = v_order.id and product_id = p_product_id) then
    raise exception using errcode = '22023', message = 'DOKE_REVIEW_INVALID';
  end if;
  if p_rating is null or p_rating not between 1 and 5 or char_length(coalesce(v_comment, '')) > 1000 or cardinality(v_photos) > 3 then
    raise exception using errcode = '22023', message = 'DOKE_REVIEW_INVALID';
  end if;
  -- Cada foto precisa já estar na pasta de quem avalia.
  if exists (select 1 from unnest(v_photos) photo where not exists (select 1 from storage.objects o
      where o.bucket_id = 'product-review-media' and o.name = v_actor::text || '/' || photo::text)) then
    raise exception using errcode = '22023', message = 'DOKE_REVIEW_PHOTO_MISSING';
  end if;
  insert into public.product_reviews (order_id, product_id, reviewer_id, rating, comment, photos)
  values (v_order.id, p_product_id, v_actor, p_rating, v_comment, v_photos)
  on conflict (order_id, product_id) do nothing;
  if not found then raise exception using errcode = 'P0001', message = 'DOKE_REVIEW_EXISTS'; end if;
  select '@' || username into v_name from public.user_profiles where user_id = v_actor and username <> '';
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_order.seller_id, v_actor, 'product_order', 'system', 'Nova avaliação',
          coalesce(v_name, 'Um cliente') || ' avaliou seu produto com ' || p_rating || ' de 5.',
          'produto.html?id=' || p_product_id, 'Ver avaliação');
end $$;
revoke all on function public.rate_product(uuid, uuid, integer, text, uuid[]) from public, anon;
grant execute on function public.rate_product(uuid, uuid, integer, text, uuid[]) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-review-media', 'product-review-media', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

-- Sem política de troca: a foto avaliada não pode ser substituída nem apagada.
create policy product_review_files_read on storage.objects for select to anon, authenticated using (
  bucket_id = 'product-review-media'
  and ((storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.product_reviews r cross join unnest(r.photos) photo
      where storage.objects.name = r.reviewer_id::text || '/' || photo::text))
);
create policy product_review_files_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'product-review-media'
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.product_orders o where o.buyer_id = (select auth.uid()) and o.received_at is not null)
);
create policy product_review_files_remove on storage.objects for delete to authenticated using (
  bucket_id = 'product-review-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and not exists (select 1 from public.product_reviews r cross join unnest(r.photos) photo
    where storage.objects.name = r.reviewer_id::text || '/' || photo::text)
);

-- Conta excluída: as avaliações saem e as fotos podem ser apagadas.
create or replace function private.is_closed_account_file(p_bucket text, p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_bucket in ('profile-media', 'service-media', 'professional-portfolio',
      'professional-certificates', 'professional-verification-media', 'product-review-media')
    and (
      split_part(p_name, '/', 1) = (select auth.uid())::text
      or (split_part(p_name, '/', 1) in ('pending', 'locked') and split_part(p_name, '/', 2) = (select auth.uid())::text)
    )
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.status = 'deleted');
$$;
create or replace function private.drop_closed_account_showcase()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.professional_portfolio_posts where professional_id = new.id;
  delete from public.professional_certificates where professional_id = new.id;
  delete from public.product_reviews where reviewer_id = new.id;
  return null;
end;
$$;

commit;
