-- Kontrat — comunidades: enquetes. Uma publicação com 2 a 4 opções; um voto por membro, que pode trocar ou retirar.
-- Só as contagens saem do banco. As opções não mudam depois de publicadas e, com voto, a pergunta também não.
-- Reversão: drop os gatilhos community_poll_*; drop function public.vote_community_poll(uuid, smallint),
-- private.check_community_poll(), private.lock_community_poll(); drop table public.community_poll_votes; recriar
-- list_community_posts (20261218210000) e list_community_reports (20261218190000); depois
-- alter table public.community_posts drop column poll_options.
begin;

alter table public.community_posts add column poll_options text[];
grant insert (poll_options) on public.community_posts to authenticated;

create table public.community_poll_votes (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  option_index smallint not null check (option_index between 0 and 3),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.community_poll_votes enable row level security;
revoke all on table public.community_poll_votes from anon, authenticated;

create function private.check_community_poll() returns trigger
language plpgsql set search_path = ''
as $$
declare v_clean text[];
begin
  if new.poll_options is null then return new; end if;
  select array_agg(btrim(o) order by n) into v_clean from unnest(new.poll_options) with ordinality as u(o, n);
  if array_ndims(new.poll_options) <> 1 or cardinality(v_clean) not between 2 and 4
     or exists (select 1 from unnest(v_clean) o where o is null or char_length(o) not between 1 and 60)
     or (select count(distinct lower(o)) from unnest(v_clean) o) <> cardinality(v_clean) then
    raise exception 'DOKE_COMMUNITY_INVALID_POLL' using errcode = '22023'; end if;
  new.poll_options := v_clean;
  return new;
end $$;
revoke all on function private.check_community_poll() from public, anon, authenticated;
create trigger community_poll_check before insert or update of poll_options on public.community_posts
  for each row execute function private.check_community_poll();

create function private.lock_community_poll() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.body is distinct from old.body and exists (select 1 from public.community_poll_votes where post_id = old.id) then
    raise exception 'DOKE_COMMUNITY_POLL_LOCKED' using errcode = '42501'; end if;
  return new;
end $$;
revoke all on function private.lock_community_poll() from public, anon, authenticated;
create trigger community_poll_lock before update of body on public.community_posts
  for each row when (old.poll_options is not null) execute function private.lock_community_poll();

-- p_option nulo retira o voto. Vota quem é membro, inclusive em canal só leitura (como curtir).
create function public.vote_community_poll(p_post_id uuid, p_option smallint) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_community uuid; v_options text[];
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select community_id, poll_options into v_community, v_options
    from public.community_posts where id = p_post_id and status = 'published' for share;
  if v_options is null or not private.is_community_member(v_community, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_option is null then
    delete from public.community_poll_votes where post_id = p_post_id and user_id = uid;
    return;
  end if;
  if p_option < 0 or p_option >= cardinality(v_options) then
    raise exception 'DOKE_COMMUNITY_INVALID_POLL' using errcode = '22023'; end if;
  insert into public.community_poll_votes (post_id, user_id, option_index) values (p_post_id, uid, p_option)
  on conflict (post_id, user_id) do update set option_index = excluded.option_index, created_at = now();
end $$;
revoke all on function public.vote_community_poll(uuid, smallint) from public, anon;
grant execute on function public.vote_community_poll(uuid, smallint) to authenticated;

drop function public.list_community_posts(uuid, int, timestamptz, uuid, text, text, int);
create function public.list_community_posts(p_community_id uuid, p_limit int default 30, p_before timestamptz default null, p_channel_id uuid default null,
  p_search text default null, p_sort text default 'recent', p_offset int default 0)
returns table (id uuid, author_id uuid, author_name text, author_username text, author_avatar text, body text, created_at timestamptz,
               like_count int, comment_count int, liked_by_me boolean, pinned boolean, channel_id uuid, edited_at timestamptz, image_path text,
               poll_options text[], poll_votes int[], my_vote smallint)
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
           po.pinned_at is not null as pinned, po.channel_id, po.edited_at, po.image_path, po.poll_options,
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
         (select pv.option_index from public.community_poll_votes pv where pv.post_id = v.id and pv.user_id = auth.uid())
    from visible v
   order by (v.on_top and p_before is null) desc,
            case when p_sort = 'likes' then v.likes when p_sort = 'comments' then v.comments end desc nulls last,
            v.created_at desc, v.id
   limit least(greatest(coalesce(p_limit, 30), 1), 100)
  offset least(greatest(coalesce(p_offset, 0), 0), 10000)
$$;
revoke all on function public.list_community_posts(uuid, int, timestamptz, uuid, text, text, int) from public;
grant execute on function public.list_community_posts(uuid, int, timestamptz, uuid, text, text, int) to anon, authenticated;

drop function public.list_community_reports(uuid);
create function public.list_community_reports(p_community_id uuid)
returns table (report_id uuid, post_id uuid, author_name text, author_username text, body text, reason text, reported_at timestamptz,
               image_path text, poll_options text[])
language sql stable security definer set search_path = ''
as $$
  select r.id, po.id, p.display_name, p.username, po.body, r.reason, r.created_at, po.image_path, po.poll_options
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
