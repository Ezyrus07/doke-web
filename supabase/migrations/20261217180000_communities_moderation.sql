-- Kontrat — comunidades, etapa 2a: remover, banir, moderadores e novo código de convite.
-- Reversão: drop das funções public.remove_community_member / set_community_member_role / rotate_community_code /
--   list_community_bans / unban_community_member, drop table public.community_bans, e recriar as políticas de
--   community_members da migration 120 e a função join_community_by_code da migration 20261217120000.
begin;

-- Quem foi banido não volta nem pelo código nem pela entrada aberta.
create table public.community_bans (
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  banned_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (community_id, user_id)
);
alter table public.community_bans enable row level security;
revoke all on public.community_bans from anon, authenticated;
grant select on public.community_bans to authenticated;
create policy community_bans_manager_read on public.community_bans
  for select to authenticated using (private.is_community_manager(community_id, (select auth.uid())));

-- Dono da comunidade ou equipe do site (moderador comum não mexe em outros moderadores).
create function private.is_community_owner_or_staff(p_community_id uuid, p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_user_id is not null and (
    exists (select 1 from public.communities c where c.id = p_community_id and c.owner_id = p_user_id)
    or exists (select 1 from public.users u where u.id = p_user_id and u.status = 'active'
                and u.role in ('moderator', 'support', 'admin'))
  )
$$;
revoke all on function private.is_community_owner_or_staff(uuid, uuid) from public, anon, authenticated;

-- A política de entrada precisa enxergar os banimentos que o próprio banido não pode ler.
create function private.is_community_banned(p_community_id uuid, p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.community_bans b where b.community_id = p_community_id and b.user_id = p_user_id)
$$;
revoke all on function private.is_community_banned(uuid, uuid) from public, anon;
grant execute on function private.is_community_banned(uuid, uuid) to authenticated;

-- Mudar papel e remover membro só pelas funções abaixo: saem as políticas de escrita direta dos gestores.
drop policy if exists community_members_join_insert on public.community_members;
drop policy if exists community_members_manager_update on public.community_members;
drop policy if exists community_members_leave_delete on public.community_members;

create policy community_members_join_insert
  on public.community_members for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and role = 'member'
    and exists (select 1 from public.communities c where c.id = community_members.community_id and c.visibility = 'public')
    and not private.is_community_banned(community_members.community_id, community_members.user_id)
  );

create policy community_members_leave_delete
  on public.community_members for delete to authenticated
  using (user_id = (select auth.uid()) and role <> 'owner');

create or replace function public.join_community_by_code(p_code text) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_id uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not exists (select 1 from public.users u where u.id = uid and u.status = 'active') then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  select i.community_id into v_id from public.community_invite_codes i where i.code = upper(btrim(coalesce(p_code, '')));
  if v_id is null then raise exception 'DOKE_COMMUNITY_CODE_INVALID' using errcode = 'P0002'; end if;
  if exists (select 1 from public.community_bans b where b.community_id = v_id and b.user_id = uid) then
    raise exception 'DOKE_COMMUNITY_BANNED' using errcode = '42501'; end if;
  insert into public.community_members (community_id, user_id, role) values (v_id, uid, 'member')
  on conflict (community_id, user_id) do nothing;
  return v_id;
end $$;

create function public.remove_community_member(p_community_id uuid, p_user_id uuid, p_ban boolean default false)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_role text;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not private.is_community_manager(p_community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_user_id = uid then raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
  if exists (select 1 from public.communities c where c.id = p_community_id and c.owner_id = p_user_id) then
    raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
  select m.role into v_role from public.community_members m where m.community_id = p_community_id and m.user_id = p_user_id;
  if v_role = 'moderator' and not private.is_community_owner_or_staff(p_community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if v_role is null and not coalesce(p_ban, false) then
    raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
  delete from public.community_members where community_id = p_community_id and user_id = p_user_id;
  if coalesce(p_ban, false) then
    insert into public.community_bans (community_id, user_id, banned_by) values (p_community_id, p_user_id, uid)
    on conflict (community_id, user_id) do nothing;
  end if;
end $$;

create function public.set_community_member_role(p_community_id uuid, p_user_id uuid, p_role text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not private.is_community_owner_or_staff(p_community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_role not in ('member', 'moderator') then raise exception 'DOKE_COMMUNITY_INVALID_ROLE' using errcode = '22023'; end if;
  if exists (select 1 from public.communities c where c.id = p_community_id and c.owner_id = p_user_id) then
    raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
  update public.community_members set role = p_role where community_id = p_community_id and user_id = p_user_id;
  if not found then raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
end $$;

create function public.rotate_community_code(p_community_id uuid) returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v text;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not private.is_community_manager(p_community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  v := private.new_community_code();
  insert into public.community_invite_codes (community_id, code) values (p_community_id, v)
  on conflict (community_id) do update set code = excluded.code, created_at = now();
  return v;
end $$;

create function public.list_community_bans(p_community_id uuid)
returns table (user_id uuid, display_name text, username text, banned_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select b.user_id, p.display_name, p.username, b.created_at
    from public.community_bans b
    left join public.user_profiles p on p.user_id = b.user_id
   where b.community_id = p_community_id
     and private.is_community_manager(p_community_id, auth.uid())
   order by b.created_at desc
   limit 100
$$;

create function public.unban_community_member(p_community_id uuid, p_user_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not private.is_community_manager(p_community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  delete from public.community_bans where community_id = p_community_id and user_id = p_user_id;
end $$;

revoke all on function public.remove_community_member(uuid, uuid, boolean) from public, anon;
revoke all on function public.set_community_member_role(uuid, uuid, text) from public, anon;
revoke all on function public.rotate_community_code(uuid) from public, anon;
revoke all on function public.list_community_bans(uuid) from public, anon;
revoke all on function public.unban_community_member(uuid, uuid) from public, anon;
grant execute on function public.remove_community_member(uuid, uuid, boolean) to authenticated;
grant execute on function public.set_community_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.rotate_community_code(uuid) to authenticated;
grant execute on function public.list_community_bans(uuid) to authenticated;
grant execute on function public.unban_community_member(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
