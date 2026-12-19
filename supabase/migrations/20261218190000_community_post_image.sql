-- Kontrat — comunidades: uma imagem por publicação.
-- O que entra:
--   * coluna community_posts.image_path, só no INSERT, presa à pasta <comunidade>/<autor>/<uuid> e a um arquivo que existe;
--   * bucket privado community-post-images (JPG, PNG, WebP, até 5 MB);
--   * envia: membro com conta ativa, apenas na própria pasta; ninguém troca um arquivo (sem política de UPDATE);
--   * vê: quem vê a publicação que usa a imagem (a RLS de community_posts decide), o próprio autor e quem modera;
--   * apaga: o próprio autor ou quem modera as publicações da comunidade;
--   * list_community_posts e list_community_reports passam a devolver image_path.
-- Limites conhecidos: apagar a comunidade ou a conta não apaga os arquivos; publicação ocultada mantém o arquivo, invisível aos demais.
-- Reversão: drop trigger community_post_image on public.community_posts; drop function private.check_post_image();
--   drop policy community_post_images_read/_read_own/_upload/_delete on storage.objects;
--   delete from storage.buckets where id = 'community-post-images' (só depois de esvaziar);
--   recriar list_community_posts (20261218170000) e list_community_reports (20261218140000);
--   alter table public.community_posts drop column image_path.
begin;

alter table public.community_posts
  add column image_path text,
  add constraint community_posts_image_own_folder check (
    image_path is null
    or image_path ~ ('^' || community_id::text || '/' || author_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  );
create index idx_community_posts_image on public.community_posts(image_path) where image_path is not null;
grant insert (image_path) on public.community_posts to authenticated;

create function private.check_post_image() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from storage.objects o where o.bucket_id = 'community-post-images' and o.name = new.image_path) then
    raise exception 'DOKE_COMMUNITY_INVALID_IMAGE' using errcode = '22023'; end if;
  return new;
end $$;
revoke all on function private.check_post_image() from public, anon, authenticated;
create trigger community_post_image before insert on public.community_posts
  for each row when (new.image_path is not null) execute function private.check_post_image();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('community-post-images', 'community-post-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

-- A subconsulta passa pela RLS de community_posts: só enxerga o arquivo quem enxerga a publicação.
create policy community_post_images_read on storage.objects
  for select to anon, authenticated using (
    bucket_id = 'community-post-images'
    and exists (select 1 from public.community_posts p where p.image_path = objects.name)
  );

-- O autor precisa ler o que enviou antes de publicar; quem modera precisa ler para conseguir apagar.
create policy community_post_images_read_own on storage.objects
  for select to authenticated using (
    bucket_id = 'community-post-images'
    and ((storage.foldername(objects.name))[2] = (select auth.uid())::text
      or exists (select 1 from public.communities c
        where c.id::text = (storage.foldername(objects.name))[1]
          and private.community_can(c.id, (select auth.uid()), 'moderate_posts')))
  );

create policy community_post_images_upload on storage.objects
  for insert to authenticated with check (
    bucket_id = 'community-post-images'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (storage.foldername(objects.name))[2] = (select auth.uid())::text
    and public.current_user_role() <> 'guest'
    and exists (select 1 from public.communities c
      where c.id::text = (storage.foldername(objects.name))[1]
        and private.is_community_member(c.id, (select auth.uid())))
  );

create policy community_post_images_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'community-post-images'
    and ((storage.foldername(objects.name))[2] = (select auth.uid())::text
      or exists (select 1 from public.communities c
        where c.id::text = (storage.foldername(objects.name))[1]
          and private.community_can(c.id, (select auth.uid()), 'moderate_posts')))
  );

drop function public.list_community_posts(uuid, int, timestamptz, uuid);
create function public.list_community_posts(p_community_id uuid, p_limit int default 30, p_before timestamptz default null, p_channel_id uuid default null)
returns table (id uuid, author_id uuid, author_name text, author_username text, author_avatar text, body text, created_at timestamptz,
               like_count int, comment_count int, liked_by_me boolean, pinned boolean, channel_id uuid, edited_at timestamptz, image_path text)
language sql stable security definer set search_path = ''
as $$
  select po.id, po.author_id, p.display_name, p.username, p.avatar_url, po.body, po.created_at,
         (select count(*)::int from public.community_post_likes l where l.post_id = po.id),
         (select count(*)::int from public.community_post_comments cm where cm.post_id = po.id),
         exists (select 1 from public.community_post_likes l where l.post_id = po.id and l.user_id = auth.uid()),
         po.pinned_at is not null,
         po.channel_id,
         po.edited_at,
         po.image_path
    from public.community_posts po
    join public.communities c on c.id = po.community_id
    left join public.user_profiles p on p.user_id = po.author_id
   where po.community_id = p_community_id
     and po.status = 'published'
     and (p_channel_id is null or po.channel_id = p_channel_id)
     and (c.visibility = 'public' or private.is_community_member(c.id, auth.uid()))
     -- A fixada só vem na primeira página; as páginas seguintes seguem a data.
     and (p_before is null or (po.created_at < p_before and po.pinned_at is null))
   order by (po.pinned_at is not null and p_before is null) desc, po.created_at desc
   limit least(greatest(coalesce(p_limit, 30), 1), 100)
$$;
revoke all on function public.list_community_posts(uuid, int, timestamptz, uuid) from public;
grant execute on function public.list_community_posts(uuid, int, timestamptz, uuid) to anon, authenticated;

drop function public.list_community_reports(uuid);
create function public.list_community_reports(p_community_id uuid)
returns table (report_id uuid, post_id uuid, author_name text, author_username text, body text, reason text, reported_at timestamptz,
               image_path text)
language sql stable security definer set search_path = ''
as $$
  select r.id, po.id, p.display_name, p.username, po.body, r.reason, r.created_at, po.image_path
    from public.reports r
    join public.community_posts po on po.id = r.target_id
    left join public.user_profiles p on p.user_id = po.author_id
   where r.target_type = 'community_post'
     and r.status in ('open', 'reviewing')
     and po.community_id = p_community_id
     and po.status = 'published'
     and private.community_can(p_community_id, auth.uid(), 'moderate_posts')
   order by r.created_at
   limit 50
$$;
revoke all on function public.list_community_reports(uuid) from public, anon;
grant execute on function public.list_community_reports(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
