-- Kontrat — comunidades: fixar no topo da minha lista e silenciar os avisos de conversa. Vale só para mim.
-- Reversão: drop trigger community_muted_notification on public.notifications;
-- drop function private.skip_muted_community_notification(), public.set_community_preference(uuid, boolean, boolean);
-- recriar public.list_communities da migration 20261218100000; alter table public.community_members drop column muted, drop column pinned_at.
begin;

alter table public.community_members
  add column muted boolean not null default false,
  add column pinned_at timestamptz;

-- Cada pessoa muda só a própria preferência; nulo mantém como está.
create function public.set_community_preference(p_community_id uuid, p_muted boolean default null, p_pinned boolean default null) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  update public.community_members
     set muted = coalesce(p_muted, muted),
         pinned_at = case when p_pinned is null then pinned_at when p_pinned then coalesce(pinned_at, now()) end
   where community_id = p_community_id and user_id = uid;
  if not found then raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
end $$;
revoke all on function public.set_community_preference(uuid, boolean, boolean) from public, anon;
grant execute on function public.set_community_preference(uuid, boolean, boolean) to authenticated;

-- Silenciar cala a conversa (comentário, resposta e menção). Moderação, cargo, remoção e denúncia continuam chegando.
create function private.skip_muted_community_notification() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.community_members m
              where m.user_id = new.user_id and m.muted and new.target_url = 'comunidade.html?c=' || m.community_id) then
    return null; end if;
  return new;
end $$;
revoke all on function private.skip_muted_community_notification() from public, anon, authenticated;
create trigger community_muted_notification before insert on public.notifications
  for each row when (new.type in ('community_comment', 'community_reply', 'community_mention'))
  execute function private.skip_muted_community_notification();

drop function public.list_communities(text, text, text, uuid, int, int);
create function public.list_communities(
  p_search text default null, p_category text default null, p_scope text default 'all',
  p_id uuid default null, p_limit int default 24, p_offset int default 0
) returns table (
  id uuid, name text, slug text, description text, visibility text, category text, city text, state text,
  created_at timestamptz, member_count bigint, is_member boolean, my_role text, cover_path text,
  is_muted boolean, is_pinned boolean
)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.name, c.slug, c.description, c.visibility, c.category, c.city, c.state, c.created_at,
         (select count(*) from public.community_members m where m.community_id = c.id),
         mine.user_id is not null, mine.role, c.cover_path,
         coalesce(mine.muted, false), mine.pinned_at is not null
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
   order by mine.pinned_at desc nulls last, c.created_at desc
   limit least(greatest(coalesce(p_limit, 24), 1), 50) offset greatest(coalesce(p_offset, 0), 0)
$$;
revoke all on function public.list_communities(text, text, text, uuid, int, int) from public;
grant execute on function public.list_communities(text, text, text, uuid, int, int) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
