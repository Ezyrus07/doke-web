-- Kontrat — comunidades: procurar membros por nome, @ ou cargo (inclusive "dono" e "moderador").
-- Só membros continuam vendo a lista. O parâmetro novo tem padrão: a tela antiga continua funcionando.
-- Reversão: drop function public.list_community_members(uuid, int, text) e recriar a de dois parâmetros
-- da migration 20261218130000.
begin;

drop function public.list_community_members(uuid, int);
create function public.list_community_members(p_community_id uuid, p_limit int default 50, p_search text default null)
returns table (user_id uuid, display_name text, username text, avatar_url text, role text, joined_at timestamptz, role_id uuid, role_name text)
language sql stable security definer set search_path = ''
as $$
  with wanted as (
    -- Sem acento e sem maiúscula; o "@" é opcional.
    select nullif(ltrim(translate(lower(btrim(left(coalesce(p_search, ''), 60))), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '@'), '') as term
  )
  select m.user_id, p.display_name, p.username, p.avatar_url, m.role, m.created_at, cr.id, cr.name
    from public.community_members m
    cross join wanted w
    left join public.user_profiles p on p.user_id = m.user_id
    left join public.community_member_roles mr on mr.community_id = m.community_id and mr.user_id = m.user_id
    left join public.community_roles cr on cr.id = mr.role_id
   where m.community_id = p_community_id
     and private.is_community_member(p_community_id, auth.uid())
     and (w.term is null
          or position(w.term in coalesce(p.username, '')) > 0
          or position(w.term in translate(lower(concat_ws(' | ', p.display_name, cr.name,
               case m.role when 'owner' then 'dono' when 'moderator' then 'moderador' end)),
               'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')) > 0)
   order by (m.role = 'owner') desc, (m.role = 'moderator') desc, m.created_at
   limit least(greatest(coalesce(p_limit, 50), 1), 100)
$$;
revoke all on function public.list_community_members(uuid, int, text) from public, anon;
grant execute on function public.list_community_members(uuid, int, text) to authenticated;

notify pgrst, 'reload schema';
commit;
