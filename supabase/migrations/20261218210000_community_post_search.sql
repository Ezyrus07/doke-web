-- Kontrat — comunidades: buscar e ordenar publicações (recentes, mais curtidas, mais comentadas).
-- A regra de quem vê não muda. Os parâmetros novos têm padrão: a tela antiga continua funcionando.
-- Reversão: drop function public.list_community_posts(uuid, int, timestamptz, uuid, text, text, int) e recriar a de
-- quatro parâmetros da migration 20261218190000.
begin;

drop function public.list_community_posts(uuid, int, timestamptz, uuid);
create function public.list_community_posts(p_community_id uuid, p_limit int default 30, p_before timestamptz default null, p_channel_id uuid default null,
  p_search text default null, p_sort text default 'recent', p_offset int default 0)
returns table (id uuid, author_id uuid, author_name text, author_username text, author_avatar text, body text, created_at timestamptz,
               like_count int, comment_count int, liked_by_me boolean, pinned boolean, channel_id uuid, edited_at timestamptz, image_path text)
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
           po.pinned_at is not null as pinned, po.channel_id, po.edited_at, po.image_path,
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
         v.likes, v.comments, v.liked, v.pinned, v.channel_id, v.edited_at, v.image_path
    from visible v
   order by (v.on_top and p_before is null) desc,
            case when p_sort = 'likes' then v.likes when p_sort = 'comments' then v.comments end desc nulls last,
            v.created_at desc, v.id
   limit least(greatest(coalesce(p_limit, 30), 1), 100)
  offset least(greatest(coalesce(p_offset, 0), 0), 10000)
$$;
revoke all on function public.list_community_posts(uuid, int, timestamptz, uuid, text, text, int) from public;
grant execute on function public.list_community_posts(uuid, int, timestamptz, uuid, text, text, int) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
