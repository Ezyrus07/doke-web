-- PDF e áudio nas publicações, como no Mensagens. Um anexo por publicação (imagem, PDF ou áudio), nunca com enquete.
-- Permissões (as mesmas da imagem): envia o membro com conta ativa, só na própria pasta; vê quem vê a publicação,
-- o próprio autor e quem modera; apaga o autor ou quem modera; ninguém troca um arquivo (sem política de UPDATE).
-- Bucket privado, até 10 MB, só PDF e áudio.
-- Limites conhecidos: apagar a comunidade ou a conta não apaga os arquivos; o conteúdo do arquivo não é analisado.
-- Reversão: drop trigger community_post_file on public.community_posts; drop function private.check_post_file();
--   drop policy community_post_files_read/_read_own/_upload/_delete on storage.objects; apagar o bucket depois de vazio;
--   alter table public.community_posts drop column file_path, drop column file_name, drop column file_kind;
--   recriar list_community_posts (20261219150000) e community_posts_body_length (20261219140000).
begin;

alter table public.community_posts
  add column file_path text,
  add column file_name text,
  add column file_kind text,
  add constraint community_posts_file_complete check (
    (file_path is null and file_name is null and file_kind is null)
    or (file_path ~ ('^' || community_id::text || '/' || author_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
        and char_length(btrim(file_name)) between 1 and 120 and file_kind in ('pdf', 'audio')
        and image_path is null and poll_options is null)
  ),
  drop constraint community_posts_body_length,
  add constraint community_posts_body_length check (
    char_length(btrim(body)) <= 2000
    and (char_length(btrim(body)) >= 1 or ((image_path is not null or file_path is not null) and poll_options is null))
  );
create index idx_community_posts_file on public.community_posts(file_path) where file_path is not null;
grant insert (file_path, file_name, file_kind) on public.community_posts to authenticated;

-- O arquivo tem de existir e o tipo declarado tem de ser o do que foi enviado.
create function private.check_post_file() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from storage.objects o where o.bucket_id = 'community-post-files' and o.name = new.file_path
      and case new.file_kind when 'pdf' then o.metadata->>'mimetype' = 'application/pdf'
                             else o.metadata->>'mimetype' like 'audio/%' end) then
    raise exception 'DOKE_COMMUNITY_INVALID_FILE' using errcode = '22023'; end if;
  return new;
end $$;
revoke all on function private.check_post_file() from public, anon, authenticated;
create trigger community_post_file before insert on public.community_posts
  for each row when (new.file_path is not null) execute function private.check_post_file();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('community-post-files', 'community-post-files', false, 10485760,
  array['application/pdf', 'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg']);

create policy community_post_files_read on storage.objects
  for select to anon, authenticated using (
    bucket_id = 'community-post-files'
    and exists (select 1 from public.community_posts p where p.file_path = objects.name)
  );

create policy community_post_files_read_own on storage.objects
  for select to authenticated using (
    bucket_id = 'community-post-files'
    and ((storage.foldername(objects.name))[2] = (select auth.uid())::text
      or exists (select 1 from public.communities c
        where c.id::text = (storage.foldername(objects.name))[1]
          and private.community_can(c.id, (select auth.uid()), 'moderate_posts')))
  );

create policy community_post_files_upload on storage.objects
  for insert to authenticated with check (
    bucket_id = 'community-post-files'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (storage.foldername(objects.name))[2] = (select auth.uid())::text
    and public.current_user_role() <> 'guest'
    and exists (select 1 from public.communities c
      where c.id::text = (storage.foldername(objects.name))[1]
        and private.is_community_member(c.id, (select auth.uid())))
  );

create policy community_post_files_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'community-post-files'
    and ((storage.foldername(objects.name))[2] = (select auth.uid())::text
      or exists (select 1 from public.communities c
        where c.id::text = (storage.foldername(objects.name))[1]
          and private.community_can(c.id, (select auth.uid()), 'moderate_posts')))
  );

drop function public.list_community_posts(uuid, int, timestamptz, uuid, text, text, int);
create function public.list_community_posts(p_community_id uuid, p_limit int default 30, p_before timestamptz default null, p_channel_id uuid default null,
  p_search text default null, p_sort text default 'recent', p_offset int default 0)
returns table (id uuid, author_id uuid, author_name text, author_username text, author_avatar text, body text, created_at timestamptz,
               like_count int, comment_count int, liked_by_me boolean, pinned boolean, channel_id uuid, edited_at timestamptz, image_path text,
               poll_options text[], poll_votes int[], my_vote smallint,
               reactions jsonb, my_reaction text, reply_to_id uuid, reply_author_name text, reply_body text, reply_has_image boolean,
               file_path text, file_name text, file_kind text)
language sql stable security definer set search_path = ''
as $$
  with wanted as (
    -- Sem acento e sem maiúscula; "@nome" procura também o autor.
    select nullif(translate(lower(btrim(left(coalesce(p_search, ''), 80))), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '') as term
  ), visible as (
    select po.id, po.author_id, p.display_name, p.username, p.avatar_url, po.body, po.created_at,
           (select count(*)::int from public.community_post_likes l where l.post_id = po.id) as likes,
           (select count(*)::int from public.community_post_comments cm where cm.post_id = po.id) as comments,
           exists (select 1 from public.community_post_likes l where l.post_id = po.id and l.user_id = auth.uid()) as liked,
           po.pinned_at is not null as pinned, po.channel_id, po.edited_at, po.image_path, po.poll_options, po.reply_to_id, po.file_path, po.file_name, po.file_kind,
           -- A fixada só sobe na lista normal: sem busca e por data.
           po.pinned_at is not null and w.term is null and coalesce(p_sort, 'recent') = 'recent' as on_top
      from public.community_posts po
      cross join wanted w
      join public.communities c on c.id = po.community_id
      left join public.user_profiles p on p.user_id = po.author_id
     where po.community_id = p_community_id
       and po.status = 'published'
       and (p_channel_id is null or po.channel_id = p_channel_id)
       and (c.visibility = 'public' or private.is_community_member(c.id, auth.uid()))
       and (w.term is null
            or position(w.term in translate(lower(po.body), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')) > 0
            or (left(w.term, 1) = '@' and position(substr(w.term, 2) in coalesce(p.username, '')) = 1))
       -- O cursor por data só vale na ordem por data; as outras ordens paginam por posição.
       and (p_before is null or (po.created_at < p_before and (po.pinned_at is null or w.term is not null)))
  )
  select v.id, v.author_id, v.display_name, v.username, v.avatar_url, v.body, v.created_at,
         v.likes, v.comments, v.liked, v.pinned, v.channel_id, v.edited_at, v.image_path, v.poll_options,
         -- Só a contagem sai; quem votou em quê não é informado a ninguém.
         case when v.poll_options is not null then array(
           select count(pv.user_id)::int from generate_series(0, cardinality(v.poll_options) - 1) as o(n)
             left join public.community_poll_votes pv on pv.post_id = v.id and pv.option_index = o.n
            group by o.n order by o.n) end,
         (select pv.option_index from public.community_poll_votes pv where pv.post_id = v.id and pv.user_id = auth.uid()),
         (select jsonb_object_agg(r.reaction, r.total) from (
            select l.reaction, count(*)::int as total from public.community_post_likes l where l.post_id = v.id group by l.reaction) r),
         (select l.reaction from public.community_post_likes l where l.post_id = v.id and l.user_id = auth.uid()),
         -- Citação: só o começo do texto, e nada se a publicação citada não está mais publicada.
         q.id, qp.display_name, left(q.body, 140), q.image_path is not null,
         v.file_path, v.file_name, v.file_kind
    from visible v
    left join public.community_posts q on q.id = v.reply_to_id and q.status = 'published'
    left join public.user_profiles qp on qp.user_id = q.author_id
   order by (v.on_top and p_before is null) desc,
            case when p_sort = 'likes' then v.likes when p_sort = 'comments' then v.comments end desc nulls last,
            v.created_at desc, v.id
   limit least(greatest(coalesce(p_limit, 30), 1), 100)
  offset least(greatest(coalesce(p_offset, 0), 0), 10000)
$$;
revoke all on function public.list_community_posts(uuid, int, timestamptz, uuid, text, text, int) from public;
grant execute on function public.list_community_posts(uuid, int, timestamptz, uuid, text, text, int) to anon, authenticated;

commit;
