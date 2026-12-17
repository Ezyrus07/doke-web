-- Kontrat — comunidades: comentários e curtidas nas publicações.
-- Reversão: drop function public.toggle_community_post_like(uuid), add_community_comment(uuid, text),
--   list_community_comments(uuid, int), delete_community_comment(uuid); drop table community_post_comments, community_post_likes;
--   recriar public.list_community_posts como na migration 20261217120000.
begin;

create table public.community_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  author_id uuid not null references public.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index idx_community_post_comments_post on public.community_post_comments(post_id, created_at);

create table public.community_post_likes (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

-- Sem acesso direto: tudo passa pelas funções, que conferem quem é membro e quem vê a comunidade.
alter table public.community_post_comments enable row level security;
alter table public.community_post_likes enable row level security;
revoke all on public.community_post_comments from anon, authenticated;
revoke all on public.community_post_likes from anon, authenticated;

-- Quem vê a publicação: comunidade aberta ou membro.
create function private.can_see_community_post(p_post_id uuid, p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.community_posts po join public.communities c on c.id = po.community_id
     where po.id = p_post_id and po.status = 'published'
       and (c.visibility = 'public' or private.is_community_member(c.id, p_user_id)))
$$;
revoke all on function private.can_see_community_post(uuid, uuid) from public, anon, authenticated;

create function public.toggle_community_post_like(p_post_id uuid) returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_community uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select po.community_id into v_community from public.community_posts po where po.id = p_post_id and po.status = 'published';
  if v_community is null or not private.is_community_member(v_community, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  delete from public.community_post_likes where post_id = p_post_id and user_id = uid;
  if found then return false; end if;
  insert into public.community_post_likes (post_id, user_id) values (p_post_id, uid);
  return true;
end $$;

create function public.add_community_comment(p_post_id uuid, p_body text) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_community uuid; v_body text := btrim(coalesce(p_body, '')); v_id uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select po.community_id into v_community from public.community_posts po where po.id = p_post_id and po.status = 'published';
  if v_community is null or not private.is_community_member(v_community, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if char_length(v_body) not between 1 and 500 then raise exception 'DOKE_COMMUNITY_INVALID_COMMENT' using errcode = '22023'; end if;
  insert into public.community_post_comments (post_id, author_id, body) values (p_post_id, uid, v_body) returning id into v_id;
  return v_id;
end $$;

create function public.list_community_comments(p_post_id uuid, p_limit int default 50)
returns table (id uuid, author_id uuid, author_name text, author_username text, author_avatar text, body text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.author_id, p.display_name, p.username, p.avatar_url, c.body, c.created_at
    from public.community_post_comments c
    left join public.user_profiles p on p.user_id = c.author_id
   where c.post_id = p_post_id and private.can_see_community_post(p_post_id, auth.uid())
   order by c.created_at
   limit least(greatest(coalesce(p_limit, 50), 1), 100)
$$;

-- Apaga o autor, quem gere a comunidade ou a equipe do site.
create function public.delete_community_comment(p_comment_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_author uuid; v_community uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select c.author_id, po.community_id into v_author, v_community
    from public.community_post_comments c join public.community_posts po on po.id = c.post_id where c.id = p_comment_id;
  if v_author is null or not (v_author = uid or private.is_community_manager(v_community, uid)) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  delete from public.community_post_comments where id = p_comment_id;
end $$;

-- As publicações passam a trazer curtidas e comentários.
drop function public.list_community_posts(uuid, int, timestamptz);
create function public.list_community_posts(p_community_id uuid, p_limit int default 30, p_before timestamptz default null)
returns table (id uuid, author_id uuid, author_name text, author_username text, author_avatar text, body text, created_at timestamptz,
               like_count int, comment_count int, liked_by_me boolean)
language sql stable security definer set search_path = ''
as $$
  select po.id, po.author_id, p.display_name, p.username, p.avatar_url, po.body, po.created_at,
         (select count(*)::int from public.community_post_likes l where l.post_id = po.id),
         (select count(*)::int from public.community_post_comments cm where cm.post_id = po.id),
         exists (select 1 from public.community_post_likes l where l.post_id = po.id and l.user_id = auth.uid())
    from public.community_posts po
    join public.communities c on c.id = po.community_id
    left join public.user_profiles p on p.user_id = po.author_id
   where po.community_id = p_community_id
     and po.status = 'published'
     and (c.visibility = 'public' or private.is_community_member(c.id, auth.uid()))
     and (p_before is null or po.created_at < p_before)
   order by po.created_at desc
   limit least(greatest(coalesce(p_limit, 30), 1), 100)
$$;

revoke all on function public.toggle_community_post_like(uuid) from public, anon;
revoke all on function public.add_community_comment(uuid, text) from public, anon;
revoke all on function public.list_community_comments(uuid, int) from public;
revoke all on function public.delete_community_comment(uuid) from public, anon;
revoke all on function public.list_community_posts(uuid, int, timestamptz) from public;
grant execute on function public.toggle_community_post_like(uuid) to authenticated;
grant execute on function public.add_community_comment(uuid, text) to authenticated;
grant execute on function public.list_community_comments(uuid, int) to anon, authenticated;
grant execute on function public.delete_community_comment(uuid) to authenticated;
grant execute on function public.list_community_posts(uuid, int, timestamptz) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
