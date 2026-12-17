-- Kontrat — comunidades: capa da comunidade (imagem enviada pelo dono).
-- O que entra:
--   * coluna communities.cover_path (caminho do arquivo no bucket privado community-covers);
--   * bucket privado community-covers (JPG, PNG, WebP, até 5 MB), arquivo em <id da comunidade>/<uuid>;
--   * quem lê a imagem: qualquer pessoa se a comunidade é pública; membros e dono/moderação nas demais;
--   * quem envia e apaga: dono da comunidade ou moderação da plataforma (a mesma regra de update_community);
--   * função set_community_cover (grava ou remove a capa e devolve o caminho antigo para o app apagar o arquivo);
--   * list_communities passa a devolver cover_path.
-- Sem política de UPDATE no storage: trocar a capa é enviar outro arquivo (nome novo) e gravar o caminho novo.
-- Limite conhecido: apagar a comunidade não apaga os arquivos da pasta dela no storage.
-- Reversão: drop function public.set_community_cover(uuid, text); drop function private.can_manage_community_cover(text);
--   drop policy community_covers_read_public/_read_member/_upload/_delete on storage.objects;
--   delete from storage.buckets where id = 'community-covers' (só depois de esvaziar o bucket);
--   alter table public.communities drop column cover_path;
--   e recriar public.list_communities como em 20261217120000_communities_server.sql.
begin;

alter table public.communities
  add column cover_path text,
  add constraint communities_cover_path_own_folder check (
    cover_path is null
    or cover_path ~ ('^' || id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  );

-- Políticas de storage rodam como a pessoa logada, então a verificação precisa de uma função que ela possa chamar.
create function private.can_manage_community_cover(p_folder text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null
    and p_folder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and private.is_community_owner_or_staff(p_folder::uuid, auth.uid())
$$;
revoke all on function private.can_manage_community_cover(text) from public, anon;
grant execute on function private.can_manage_community_cover(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('community-covers', 'community-covers', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

-- Comunidade pública: a capa aparece para qualquer visitante (a lista pública também aparece).
create policy community_covers_read_public on storage.objects
  for select to anon, authenticated using (
    bucket_id = 'community-covers'
    and exists (select 1 from public.communities c
      where c.id::text = (storage.foldername(name))[1] and c.visibility = 'public')
  );

-- Comunidade privada ou só por convite: membros e quem a administra.
create policy community_covers_read_member on storage.objects
  for select to authenticated using (
    bucket_id = 'community-covers'
    and (private.can_manage_community_cover((storage.foldername(name))[1])
      or exists (select 1 from public.communities c
        where c.id::text = (storage.foldername(name))[1]
          and private.is_community_member(c.id, (select auth.uid()))))
  );

create policy community_covers_upload on storage.objects
  for insert to authenticated with check (
    bucket_id = 'community-covers'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and private.can_manage_community_cover((storage.foldername(name))[1])
  );

create policy community_covers_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'community-covers'
    and private.can_manage_community_cover((storage.foldername(name))[1])
  );

create function public.set_community_cover(p_community_id uuid, p_path text) returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_old text;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not private.is_community_owner_or_staff(p_community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_path is not null and (
       p_path !~ ('^' || p_community_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'community-covers' and o.name = p_path)
     ) then
    raise exception 'DOKE_COMMUNITY_INVALID_COVER' using errcode = '22023'; end if;
  select c.cover_path into v_old from public.communities c where c.id = p_community_id for update;
  if not found then raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  update public.communities set cover_path = p_path where id = p_community_id;
  return v_old;
end $$;
revoke all on function public.set_community_cover(uuid, text) from public, anon;
grant execute on function public.set_community_cover(uuid, text) to authenticated;

-- Mudar as colunas devolvidas exige recriar a função; o corpo é o mesmo de 20261217120000, com cover_path no fim.
drop function public.list_communities(text, text, text, uuid, int, int);
create function public.list_communities(
  p_search text default null, p_category text default null, p_scope text default 'all',
  p_id uuid default null, p_limit int default 24, p_offset int default 0
) returns table (
  id uuid, name text, slug text, description text, visibility text, category text, city text, state text,
  created_at timestamptz, member_count bigint, is_member boolean, my_role text, cover_path text
)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.name, c.slug, c.description, c.visibility, c.category, c.city, c.state, c.created_at,
         (select count(*) from public.community_members m where m.community_id = c.id),
         mine.user_id is not null, mine.role, c.cover_path
    from public.communities c
    left join public.community_members mine on mine.community_id = c.id and mine.user_id = auth.uid()
   where (c.visibility = 'public' or mine.user_id is not null)
     and (coalesce(p_scope, 'all') = 'all'
          or (p_scope = 'mine' and mine.user_id is not null)
          or (p_scope = 'others' and mine.user_id is null))
     and (p_id is null or c.id = p_id)
     and (p_category is null or c.category = p_category)
     and (nullif(btrim(p_search), '') is null
          or c.name ilike '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%'
          or c.description ilike '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%')
   order by c.created_at desc
   limit least(greatest(coalesce(p_limit, 24), 1), 50) offset greatest(coalesce(p_offset, 0), 0)
$$;
revoke all on function public.list_communities(text, text, text, uuid, int, int) from public;
grant execute on function public.list_communities(text, text, text, uuid, int, int) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
