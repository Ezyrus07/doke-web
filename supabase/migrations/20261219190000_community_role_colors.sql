-- Kontrat — comunidades: cor do cargo e vários cargos por pessoa. O nome usa a cor do cargo dado por último.
-- Reversão: recriar as funções de 20261218130000 e 20261218220000; voltar a chave (community_id, user_id)
-- depois de deixar um cargo por pessoa; drop column color; drop function public.list_community_member_roles(uuid).
begin;

alter table public.community_roles add column color text
  check (color in ('#1f5f99', '#0f7a6c', '#2e7d32', '#8a5a00', '#b4531a', '#b3261e', '#ad1457', '#6a3fb5'));

alter table public.community_member_roles drop constraint community_member_roles_pkey;
alter table public.community_member_roles add primary key (community_id, user_id, role_id);

-- Permissões: a soma de todos os cargos da pessoa.
create or replace function public.my_community_permissions(p_community_id uuid) returns text[]
language sql stable security definer set search_path = ''
as $$
  select case
    when auth.uid() is null then '{}'::text[]
    when private.is_community_manager(p_community_id, auth.uid())
      then array['manage_channels', 'manage_rules', 'moderate_posts', 'manage_members', 'post_read_only']::text[]
    else coalesce((
      select array_agg(distinct p order by p)
        from public.community_member_roles mr
        join public.community_roles r on r.id = mr.role_id
        join public.community_members cm on cm.community_id = mr.community_id and cm.user_id = mr.user_id
        join public.users u on u.id = mr.user_id
        cross join lateral unnest(r.permissions) p
       where mr.community_id = p_community_id and mr.user_id = auth.uid() and cm.role = 'member' and u.status = 'active'
    ), '{}'::text[])
  end
$$;

drop function public.list_community_roles(uuid);
create function public.list_community_roles(p_community_id uuid)
returns table (id uuid, name text, permissions text[], member_count int, color text)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.name, r.permissions,
         (select count(*)::int from public.community_member_roles mr where mr.role_id = r.id), r.color
    from public.community_roles r
   where r.community_id = p_community_id
     and (private.is_community_member(p_community_id, auth.uid()) or private.is_community_manager(p_community_id, auth.uid()))
   order by r.created_at, r.name
$$;

-- Cargos de cada pessoa, do mais antigo ao mais recente. Só membro lê.
create function public.list_community_member_roles(p_community_id uuid)
returns table (user_id uuid, role_id uuid, name text, color text)
language sql stable security definer set search_path = ''
as $$
  select mr.user_id, r.id, r.name, r.color
    from public.community_member_roles mr
    join public.community_roles r on r.id = mr.role_id
   where mr.community_id = p_community_id
     and private.is_community_member(p_community_id, auth.uid())
   order by mr.user_id, mr.created_at, r.name
$$;

-- A lista de membros continua com uma linha por pessoa (o cargo mais recente); a busca vale para todos os cargos.
create or replace function public.list_community_members(p_community_id uuid, p_limit int default 50, p_search text default null)
returns table (user_id uuid, display_name text, username text, avatar_url text, role text, joined_at timestamptz, role_id uuid, role_name text)
language sql stable security definer set search_path = ''
as $$
  with wanted as (
    select nullif(ltrim(translate(lower(btrim(left(coalesce(p_search, ''), 60))), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '@'), '') as term
  )
  select m.user_id, p.display_name, p.username, p.avatar_url, m.role, m.created_at, latest.id, latest.name
    from public.community_members m
    cross join wanted w
    left join public.user_profiles p on p.user_id = m.user_id
    left join lateral (
      select cr.id, cr.name from public.community_member_roles mr
        join public.community_roles cr on cr.id = mr.role_id
       where mr.community_id = m.community_id and mr.user_id = m.user_id
       order by mr.created_at desc, cr.name limit 1
    ) latest on true
   where m.community_id = p_community_id
     and private.is_community_member(p_community_id, auth.uid())
     and (w.term is null
          or position(w.term in coalesce(p.username, '')) > 0
          or position(w.term in translate(lower(concat_ws(' | ', p.display_name,
               (select string_agg(cr.name, ' | ') from public.community_member_roles mr join public.community_roles cr on cr.id = mr.role_id
                 where mr.community_id = m.community_id and mr.user_id = m.user_id),
               case m.role when 'owner' then 'dono' when 'moderator' then 'moderador' end)),
               'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')) > 0)
   order by (m.role = 'owner') desc, (m.role = 'moderator') desc, m.created_at
   limit least(greatest(coalesce(p_limit, 50), 1), 100)
$$;

drop function public.create_community_role(uuid, text, text[]);
create function public.create_community_role(p_community_id uuid, p_name text, p_permissions text[], p_color text default null) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_name text := btrim(coalesce(p_name, '')); n int; v_id uuid; v_perms text[];
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if public.current_user_role() = 'guest' or not private.is_community_owner_or_staff(p_community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if char_length(v_name) not between 2 and 24 then raise exception 'DOKE_COMMUNITY_INVALID_ROLE_DATA' using errcode = '22023'; end if;
  v_perms := private.clean_role_permissions(p_permissions);
  perform 1 from public.communities where id = p_community_id for update;
  if not found then raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  select count(*) into n from public.community_roles where community_id = p_community_id;
  if n >= 10 then raise exception 'DOKE_COMMUNITY_ROLE_LIMIT' using errcode = '54000'; end if;
  if exists (select 1 from public.community_roles where community_id = p_community_id and lower(name) = lower(v_name)) then
    raise exception 'DOKE_COMMUNITY_ROLE_EXISTS' using errcode = '23505'; end if;
  insert into public.community_roles (community_id, name, permissions, color)
  values (p_community_id, v_name, v_perms, nullif(p_color, '')) returning id into v_id;
  return v_id;
end $$;

drop function public.update_community_role(uuid, text, text[]);
create function public.update_community_role(p_role_id uuid, p_name text, p_permissions text[], p_color text default null) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_name text := btrim(coalesce(p_name, '')); r public.community_roles; v_perms text[];
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select * into r from public.community_roles where id = p_role_id;
  if not found or public.current_user_role() = 'guest' or not private.is_community_owner_or_staff(r.community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if char_length(v_name) not between 2 and 24 then raise exception 'DOKE_COMMUNITY_INVALID_ROLE_DATA' using errcode = '22023'; end if;
  v_perms := private.clean_role_permissions(p_permissions);
  if exists (select 1 from public.community_roles where community_id = r.community_id and id <> r.id and lower(name) = lower(v_name)) then
    raise exception 'DOKE_COMMUNITY_ROLE_EXISTS' using errcode = '23505'; end if;
  update public.community_roles set name = v_name, permissions = v_perms, color = nullif(p_color, '') where id = r.id;
end $$;

-- Dar um cargo, tirar um (p_remove) ou tirar todos (p_role_id nulo). Só membro comum.
drop function public.assign_community_role(uuid, uuid, uuid);
create function public.assign_community_role(p_community_id uuid, p_user_id uuid, p_role_id uuid default null, p_remove boolean default false) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_role text;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if public.current_user_role() = 'guest' or not private.is_community_owner_or_staff(p_community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  select m.role into v_role from public.community_members m where m.community_id = p_community_id and m.user_id = p_user_id;
  if v_role is distinct from 'member' then raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
  if p_role_id is null or p_remove then
    delete from public.community_member_roles
     where community_id = p_community_id and user_id = p_user_id and (p_role_id is null or role_id = p_role_id);
    return;
  end if;
  if not exists (select 1 from public.community_roles r where r.id = p_role_id and r.community_id = p_community_id) then
    raise exception 'DOKE_COMMUNITY_INVALID_ROLE_DATA' using errcode = '22023'; end if;
  insert into public.community_member_roles (community_id, user_id, role_id, assigned_by) values (p_community_id, p_user_id, p_role_id, uid)
  on conflict (community_id, user_id, role_id) do update set assigned_by = excluded.assigned_by, created_at = now();
end $$;

revoke all on function public.list_community_roles(uuid), public.list_community_member_roles(uuid),
  public.create_community_role(uuid, text, text[], text), public.update_community_role(uuid, text, text[], text),
  public.assign_community_role(uuid, uuid, uuid, boolean) from public, anon;
grant execute on function public.list_community_roles(uuid), public.list_community_member_roles(uuid),
  public.create_community_role(uuid, text, text[], text), public.update_community_role(uuid, text, text[], text),
  public.assign_community_role(uuid, uuid, uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
