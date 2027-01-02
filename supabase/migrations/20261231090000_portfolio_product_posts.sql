-- Foto e vídeo de produto nas publicações: quem vende ou aluga publica o próprio produto aprovado,
-- mesmo sem ser profissional verificado. Serviço continua só para profissional verificado.
-- Voltar: apagar as publicações com product_id e as duas políticas novas, recriar as duas alteradas,
--         drop column product_id e devolver a chave de professional_id a professional_profiles(user_id).
begin;

-- Quem só aluga não tem perfil profissional: o autor passa a ser a conta.
alter table public.professional_portfolio_posts
  drop constraint professional_portfolio_posts_professional_id_fkey,
  add constraint professional_portfolio_posts_professional_id_fkey
    foreign key (professional_id) references public.users(id) on delete cascade,
  add column product_id uuid references public.products(id) on delete cascade,
  -- O selo de serviço concluído não se mistura com anúncio de produto.
  add constraint portfolio_product_without_order check (product_id is null or order_id is null);
create index professional_portfolio_posts_product_idx
  on public.professional_portfolio_posts (product_id) where product_id is not null;
grant insert (product_id) on public.professional_portfolio_posts to authenticated;

-- Publicar serviço: como era, e sem produto.
alter policy portfolio_posts_publish on public.professional_portfolio_posts
  with check (
    product_id is null
    and professional_id = (select auth.uid())
    and exists (select 1 from public.professional_profiles p
      where p.user_id = professional_id and p.setup_status = 'active' and p.verification_status = 'verified')
    and exists (select 1 from storage.objects o
      where o.bucket_id = 'professional-portfolio'
        and o.name = professional_portfolio_posts.professional_id::text || '/' || professional_portfolio_posts.id::text)
  );

-- Publicar produto: meu, aprovado, no ar, com o arquivo já enviado.
create policy portfolio_product_posts_publish on public.professional_portfolio_posts
  for insert to authenticated with check (
    professional_id = (select auth.uid())
    and exists (select 1 from public.products x
      where x.id = product_id and x.seller_id = (select auth.uid())
        and x.review_status = 'approved' and not x.paused
        and case when x.mode = 'rent' then private.can_rent_out(x.seller_id) else public.can_sell_products(x.seller_id) end)
    and exists (select 1 from storage.objects o
      where o.bucket_id = 'professional-portfolio'
        and o.name = professional_portfolio_posts.professional_id::text || '/' || professional_portfolio_posts.id::text)
  );

create policy portfolio_product_photos_upload on storage.objects
  for insert to authenticated with check (
    bucket_id = 'professional-portfolio'
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(-[2-4])?$'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.products x
      where x.seller_id = (select auth.uid()) and x.review_status = 'approved' and not x.paused
        and case when x.mode = 'rent' then private.can_rent_out(x.seller_id) else public.can_sell_products(x.seller_id) end)
  );

-- A publicação de produto aparece enquanto o produto aparece. Roda com as permissões de quem consulta
-- (security invoker), então valem as regras de products; em plpgsql para o Postgres não ver ciclo entre
-- as regras de publicação e de arquivo.
create function private.product_visible(p_product uuid) returns boolean
language plpgsql stable set search_path = ''
as $$ begin return exists (select 1 from public.products where id = p_product); end $$;
revoke all on function private.product_visible(uuid) from public;
grant execute on function private.product_visible(uuid) to anon, authenticated;

-- "restrictive" soma-se às regras de leitura que já existem (ocultada por denúncia, autorização retirada).
create policy portfolio_posts_product_visible on public.professional_portfolio_posts
  as restrictive for select to anon, authenticated using (
    product_id is null or professional_id = auth.uid() or public.is_admin_or_moderator()
    or private.product_visible(product_id)
  );

-- Ocultada pela equipe, a publicação fica (com as denúncias) quando o dono apaga o produto.
-- Sem produto ela continua oculta: hidden_at não muda. A cascata leva só as outras.
create function private.keep_hidden_product_posts() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.professional_portfolio_posts set product_id = null
   where product_id = old.id and hidden_at is not null;
  return old;
end $$;
revoke all on function private.keep_hidden_product_posts() from public, anon, authenticated;

create trigger products_keep_hidden_posts before delete on public.products
  for each row execute function private.keep_hidden_product_posts();

commit;
