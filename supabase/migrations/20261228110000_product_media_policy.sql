-- Kontrat — Produtos: gravar foto dava "infinite recursion detected in policy" (42P17).
-- A regra de product_media consultava storage.objects, cuja regra de leitura consulta product_media.
-- A conferência do arquivo passa para uma função, que não reaplica a regra de leitura.
-- Reversão: recriar a política anterior (em 20261228100000) e drop function private.product_file_sent(uuid).
begin;

create function private.product_file_sent(p_media_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from storage.objects o where o.bucket_id = 'product-media'
    and o.name = auth.uid()::text || '/' || p_media_id::text)
$$;
revoke all on function private.product_file_sent(uuid) from public, anon;
grant execute on function private.product_file_sent(uuid) to authenticated;

drop policy product_media_add on public.product_media;
create policy product_media_add on public.product_media for insert to authenticated with check (
  private.product_child_count(product_id, 'media') < 8
  and exists (select 1 from public.products p where p.id = product_id and p.seller_id = (select auth.uid()))
  -- A foto precisa já ter sido enviada para a pasta do dono.
  and private.product_file_sent(product_media.id)
);

commit;
