-- Responder a uma publicação e reagir com emoji, como no Mensagens.
-- Reação: uma por pessoa; é a própria curtida com um emoji (curtir = ❤️). Sem tabela nova e sem acesso direto.
-- Permissão: reagir exige ser membro (react_community_post); responder usa o insert que já existe (RLS), e o gatilho
-- só aceita citar publicação visível da mesma comunidade e do mesmo canal.
-- Reversão: drop function public.react_community_post(uuid, text); drop trigger community_post_reply on public.community_posts;
--   drop function private.check_community_reply(); alter table public.community_posts drop column reply_to_id;
--   alter table public.community_post_likes drop column reaction; recriar list_community_posts como na 20261219100000.
begin;

alter table public.community_post_likes add column reaction text not null default '❤️'
  constraint community_post_likes_reaction check (reaction in ('👍', '❤️', '😂', '😮', '🙏'));

-- p_reaction nulo retira a reação.
create function public.react_community_post(p_post_id uuid, p_reaction text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_community uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select community_id into v_community from public.community_posts where id = p_post_id and status = 'published';
  if v_community is null or not private.is_community_member(v_community, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_reaction is null then
    delete from public.community_post_likes where post_id = p_post_id and user_id = uid;
    return;
  end if;
  insert into public.community_post_likes (post_id, user_id, reaction) values (p_post_id, uid, p_reaction)
  on conflict (post_id, user_id) do update set reaction = excluded.reaction;
end $$;
revoke all on function public.react_community_post(uuid, text) from public, anon;
grant execute on function public.react_community_post(uuid, text) to authenticated;

alter table public.community_posts add column reply_to_id uuid references public.community_posts(id) on delete set null;
create index community_posts_reply_to on public.community_posts (reply_to_id) where reply_to_id is not null;
grant insert (reply_to_id) on public.community_posts to authenticated;
grant select (reply_to_id) on public.community_posts to authenticated, anon;

-- Roda depois de community_post_channel (ordem alfabética), com o canal já definido.
create function private.check_community_reply() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.reply_to_id is not null and not exists (
    select 1 from public.community_posts q where q.id = new.reply_to_id and q.status = 'published'
       and q.community_id = new.community_id and q.channel_id is not distinct from new.channel_id) then
    raise exception 'DOKE_COMMUNITY_INVALID_REPLY' using errcode = '22023'; end if;
  return new;
end $$;
revoke all on function private.check_community_reply() from public, anon, authenticated;
create trigger community_post_reply before insert on public.community_posts
  for each row execute function private.check_community_reply();

drop function public.list_community_posts(uuid, int, timestamptz, uuid, text, text, int);
create function public.list_community_posts(p_community_id uuid, p_limit int default 30, p_before timestamptz default null, p_channel_id uuid default null,
  p_search text default null, p_sort text default 'recent', p_offset int default 0)
returns table (id uuid, author_id uuid, author_name text, author_username text, author_avatar text, body text, created_at timestamptz,
               like_count int, comment_count int, liked_by_me boolean, pinned boolean, channel_id uuid, edited_at timestamptz, image_path text,
               poll_options text[], poll_votes int[], my_vote smallint,
               reactions jsonb, my_reaction text, reply_to_id uuid, reply_author_name text, reply_body text, reply_has_image boolean)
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
           po.pinned_at is not null as pinned, po.channel_id, po.edited_at, po.image_path, po.poll_options, po.reply_to_id,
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
         q.id, qp.display_name, left(q.body, 140), q.image_path is not null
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
