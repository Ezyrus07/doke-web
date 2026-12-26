-- Kontrat — corrige as duas políticas de leitura da capa (20261218100000_community_cover.sql).
-- Causa: dentro de "exists (select ... from public.communities c ...)" o nome solto "name" é o da comunidade
-- (communities.name), e não o do arquivo. A pasta era calculada a partir do nome da comunidade, então visitante
-- não via capa de comunidade pública e membro não via a de privada. O dono/moderação não era afetado.
-- Aqui o nome do arquivo é qualificado (objects.name). Achado pelo teste do banco 054.
-- Reversão: recriar as políticas como na migração anterior (com o defeito) — não recomendado.
begin;

drop policy community_covers_read_public on storage.objects;
drop policy community_covers_read_member on storage.objects;

create policy community_covers_read_public on storage.objects
  for select to anon, authenticated using (
    bucket_id = 'community-covers'
    and exists (select 1 from public.communities c
      where c.id::text = (storage.foldername(objects.name))[1] and c.visibility = 'public')
  );

create policy community_covers_read_member on storage.objects
  for select to authenticated using (
    bucket_id = 'community-covers'
    and (private.can_manage_community_cover((storage.foldername(objects.name))[1])
      or exists (select 1 from public.communities c
        where c.id::text = (storage.foldername(objects.name))[1]
          and private.is_community_member(c.id, (select auth.uid()))))
  );

commit;
