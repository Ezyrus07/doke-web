-- Kontrat — comunidades: dono e moderadores fixam uma publicação no topo da sala.
-- Reversão: drop function public.pin_community_post(uuid, boolean); alter table public.community_posts drop column pinned_at;
--   recriar public.list_community_posts como na migration 20261217220000.
begin;

alter table public.community_posts add column pinned_at timestamptz;
-- No máximo uma fixada por comunidade.
create unique index uq_community_posts_one_pinned on public.community_posts (community_id) where pinned_at is not null;

create function public.pin_community_post(p_post_id uuid, p_pinned boolean) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_community uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select po.community_id into v_community from public.community_posts po where po.id = p_post_id and po.status = 'published';
  if v_community is null then raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
  if not private.is_community_manager(v_community, uid) then raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  -- Fixar uma nova desafixa a anterior.
  update public.community_posts set pinned_at = null where community_id = v_community and pinned_at is not null;
  if coalesce(p_pinned, false) then
    update public.community_posts set pinned_at = now() where id = p_post_id;
  end if;
end $$;

drop function public.list_community_posts(uuid, int, timestamptz);
create function public.list_community_posts(p_community_id uuid, p_limit int default 30, p_before timestamptz default null)
returns table (id uuid, author_id uuid, author_name text, author_username text, author_avatar text, body text, created_at timestamptz,
               like_count int, comment_count int, liked_by_me boolean, pinned boolean)
language sql stable security definer set search_path = ''
as $$
  select po.id, po.author_id, p.display_name, p.username, p.avatar_url, po.body, po.created_at,
         (select count(*)::int from public.community_post_likes l where l.post_id = po.id),
         (select count(*)::int from public.community_post_comments cm where cm.post_id = po.id),
         exists (select 1 from public.community_post_likes l where l.post_id = po.id and l.user_id = auth.uid()),
         po.pinned_at is not null
    from public.community_posts po
    join public.communities c on c.id = po.community_id
    left join public.user_profiles p on p.user_id = po.author_id
   where po.community_id = p_community_id
     and po.status = 'published'
     and (c.visibility = 'public' or private.is_community_member(c.id, auth.uid()))
     -- A fixada só vem na primeira página; as páginas seguintes seguem a data.
     and (p_before is null or (po.created_at < p_before and po.pinned_at is null))
   order by (po.pinned_at is not null and p_before is null) desc, po.created_at desc
   limit least(greatest(coalesce(p_limit, 30), 1), 100)
$$;

revoke all on function public.pin_community_post(uuid, boolean) from public, anon;
revoke all on function public.list_community_posts(uuid, int, timestamptz) from public;
grant execute on function public.pin_community_post(uuid, boolean) to authenticated;
grant execute on function public.list_community_posts(uuid, int, timestamptz) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
