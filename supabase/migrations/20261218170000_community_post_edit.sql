-- Kontrat — comunidades: editar a própria publicação, com a marca "editada" gravada pelo servidor.
-- Quem pode editar já é decidido pela política community_posts_author_update (autor, ainda membro, publicação no ar);
-- o gatilho carimba edited_at e impede editar em canal que virou só leitura para quem não publica nele.
-- O cliente não tem permissão de escrever edited_at.
-- Reversão: drop trigger community_post_edit on public.community_posts; drop function private.mark_post_edited();
--   drop function public.list_community_posts(uuid, int, timestamptz, uuid) e recriar como na migration 20261218120000;
--   alter table public.community_posts drop column edited_at.
begin;

alter table public.community_posts add column edited_at timestamptz;

create function private.mark_post_edited() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.body is not distinct from old.body then return new; end if;
  if auth.uid() is not null
     and exists (select 1 from public.community_channels ch where ch.id = new.channel_id and ch.read_only)
     and not private.community_can(new.community_id, auth.uid(), 'post_read_only') then
    raise exception 'DOKE_COMMUNITY_CHANNEL_READ_ONLY' using errcode = '42501'; end if;
  new.edited_at := now();
  return new;
end $$;
revoke all on function private.mark_post_edited() from public, anon, authenticated;

create trigger community_post_edit before update of body on public.community_posts
  for each row execute function private.mark_post_edited();

drop function public.list_community_posts(uuid, int, timestamptz, uuid);
create function public.list_community_posts(p_community_id uuid, p_limit int default 30, p_before timestamptz default null, p_channel_id uuid default null)
returns table (id uuid, author_id uuid, author_name text, author_username text, author_avatar text, body text, created_at timestamptz,
               like_count int, comment_count int, liked_by_me boolean, pinned boolean, channel_id uuid, edited_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select po.id, po.author_id, p.display_name, p.username, p.avatar_url, po.body, po.created_at,
         (select count(*)::int from public.community_post_likes l where l.post_id = po.id),
         (select count(*)::int from public.community_post_comments cm where cm.post_id = po.id),
         exists (select 1 from public.community_post_likes l where l.post_id = po.id and l.user_id = auth.uid()),
         po.pinned_at is not null,
         po.channel_id,
         po.edited_at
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

notify pgrst, 'reload schema';
commit;
