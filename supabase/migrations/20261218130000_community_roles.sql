-- Kontrat — comunidades: cargos com permissões.
-- O dono (ou a equipe da plataforma) cria até 10 cargos por comunidade, escolhe para cada um entre 5 permissões e dá o cargo a um membro comum.
-- Dono, moderador e equipe continuam podendo tudo; o cargo só libera o que está marcado e só para quem é membro comum:
--   manage_channels (criar, renomear, fechar e excluir canais), manage_rules (editar as regras), moderate_posts (fixar e apagar publicações
--   e comentários de outras pessoas), manage_members (remover, banir, desbanir e ver banidos), post_read_only (publicar em canal só leitura).
-- Quem dá cargos, e quem promove a moderador, continua sendo só o dono ou a equipe: nenhum cargo escala para isso.
-- As duas tabelas novas não têm acesso direto pela API (RLS ligada, sem política, sem permissão): só as funções abaixo mexem nelas.
-- A atribuição fica numa tabela à parte (e não numa coluna de community_members) porque o INSERT de community_members é aberto a
-- quem entra numa comunidade pública: uma coluna ali deixaria alguém entrar já com um cargo escolhido por conta própria.
-- Reversão: recriar as funções alteradas como estão nas migrations 20261217120000, 20261217230000, 20261217250000 e 20261218120000
--   (com private.is_community_manager no lugar de private.community_can); alter policy community_posts_author_or_manager_delete de volta;
--   drop function public.list_community_roles / create_community_role / update_community_role / delete_community_role / assign_community_role /
--   my_community_permissions e private.community_can; recriar public.list_community_members(uuid, int) sem as duas colunas novas;
--   drop table public.community_member_roles, public.community_roles.
begin;

create table public.community_roles (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 2 and 24),
  permissions text[] not null default '{}'
    check (permissions <@ array['manage_channels', 'manage_rules', 'moderate_posts', 'manage_members', 'post_read_only']::text[]),
  created_at timestamptz not null default now()
);
create unique index community_roles_name_unique on public.community_roles (community_id, lower(name));

create table public.community_member_roles (
  community_id uuid not null,
  user_id uuid not null,
  role_id uuid not null references public.community_roles(id) on delete cascade,
  assigned_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (community_id, user_id),
  -- Sair, ser removido ou banido da comunidade leva o cargo junto.
  foreign key (community_id, user_id) references public.community_members(community_id, user_id) on delete cascade
);
create index community_member_roles_role_idx on public.community_member_roles (role_id);

alter table public.community_roles enable row level security;
alter table public.community_member_roles enable row level security;
revoke all on public.community_roles from public, anon, authenticated;
revoke all on public.community_member_roles from public, anon, authenticated;

-- Uma pergunta só para todas as permissões: gerencia (dono, moderador, equipe) ou tem um cargo com a permissão.
create function private.community_can(p_community_id uuid, p_user_id uuid, p_permission text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_user_id is not null and (
    private.is_community_manager(p_community_id, p_user_id)
    or exists (
      select 1
        from public.community_member_roles mr
        join public.community_roles r on r.id = mr.role_id
        join public.community_members cm on cm.community_id = mr.community_id and cm.user_id = mr.user_id
        join public.users u on u.id = mr.user_id
       where mr.community_id = p_community_id and mr.user_id = p_user_id
         and cm.role = 'member' and u.status = 'active'
         and p_permission = any (r.permissions)
    )
  )
$$;
revoke all on function private.community_can(uuid, uuid, text) from public, anon;
grant execute on function private.community_can(uuid, uuid, text) to authenticated;

-- Permissões da pessoa logada nesta comunidade (a tela só decide o que mostrar; o servidor decide de verdade).
create function public.my_community_permissions(p_community_id uuid) returns text[]
language sql stable security definer set search_path = ''
as $$
  select case
    when auth.uid() is null then '{}'::text[]
    when private.is_community_manager(p_community_id, auth.uid())
      then array['manage_channels', 'manage_rules', 'moderate_posts', 'manage_members', 'post_read_only']::text[]
    else coalesce((
      select r.permissions
        from public.community_member_roles mr
        join public.community_roles r on r.id = mr.role_id
        join public.community_members cm on cm.community_id = mr.community_id and cm.user_id = mr.user_id
        join public.users u on u.id = mr.user_id
       where mr.community_id = p_community_id and mr.user_id = auth.uid() and cm.role = 'member' and u.status = 'active'
    ), '{}'::text[])
  end
$$;

-- Quem é da comunidade (ou gerencia) vê os cargos e quantos membros cada um tem.
create function public.list_community_roles(p_community_id uuid)
returns table (id uuid, name text, permissions text[], member_count int)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.name, r.permissions,
         (select count(*)::int from public.community_member_roles mr where mr.role_id = r.id)
    from public.community_roles r
   where r.community_id = p_community_id
     and (private.is_community_member(p_community_id, auth.uid()) or private.is_community_manager(p_community_id, auth.uid()))
   order by r.created_at, r.name
$$;

create function private.clean_role_permissions(p_permissions text[]) returns text[]
language plpgsql immutable set search_path = ''
as $$
declare cleaned text[];
begin
  -- Só as 5 permissões existem; repetidas são juntadas abaixo (o teto de 20 só evita listas absurdas).
  if p_permissions is null or cardinality(p_permissions) > 20
     or not (p_permissions <@ array['manage_channels', 'manage_rules', 'moderate_posts', 'manage_members', 'post_read_only']::text[]) then
    raise exception 'DOKE_COMMUNITY_INVALID_ROLE_DATA' using errcode = '22023'; end if;
  select coalesce(array_agg(distinct p order by p), '{}'::text[]) into cleaned from unnest(p_permissions) as p;
  return cleaned;
end $$;
revoke all on function private.clean_role_permissions(text[]) from public, anon, authenticated;

create function public.create_community_role(p_community_id uuid, p_name text, p_permissions text[]) returns uuid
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
  insert into public.community_roles (community_id, name, permissions) values (p_community_id, v_name, v_perms) returning id into v_id;
  return v_id;
end $$;

create function public.update_community_role(p_role_id uuid, p_name text, p_permissions text[]) returns void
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
  update public.community_roles set name = v_name, permissions = v_perms where id = r.id;
end $$;

-- Excluir o cargo tira o cargo de quem o tinha (viram membros comuns); ninguém é removido da comunidade.
create function public.delete_community_role(p_role_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); r public.community_roles;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select * into r from public.community_roles where id = p_role_id;
  if not found or public.current_user_role() = 'guest' or not private.is_community_owner_or_staff(r.community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  delete from public.community_roles where id = r.id;
end $$;

-- Dar ou tirar o cargo de um membro comum (p_role_id nulo tira). Moderador e dono não recebem cargo: já podem tudo.
create function public.assign_community_role(p_community_id uuid, p_user_id uuid, p_role_id uuid default null) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_role text;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if public.current_user_role() = 'guest' or not private.is_community_owner_or_staff(p_community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  select m.role into v_role from public.community_members m where m.community_id = p_community_id and m.user_id = p_user_id;
  if v_role is distinct from 'member' then raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
  if p_role_id is null then
    delete from public.community_member_roles where community_id = p_community_id and user_id = p_user_id;
    return;
  end if;
  if not exists (select 1 from public.community_roles r where r.id = p_role_id and r.community_id = p_community_id) then
    raise exception 'DOKE_COMMUNITY_INVALID_ROLE_DATA' using errcode = '22023'; end if;
  insert into public.community_member_roles (community_id, user_id, role_id, assigned_by) values (p_community_id, p_user_id, p_role_id, uid)
  on conflict (community_id, user_id) do update set role_id = excluded.role_id, assigned_by = excluded.assigned_by, created_at = now();
end $$;

-- A lista de membros passa a trazer o cargo de cada um.
drop function public.list_community_members(uuid, int);
create function public.list_community_members(p_community_id uuid, p_limit int default 50)
returns table (user_id uuid, display_name text, username text, avatar_url text, role text, joined_at timestamptz, role_id uuid, role_name text)
language sql stable security definer set search_path = ''
as $$
  select m.user_id, p.display_name, p.username, p.avatar_url, m.role, m.created_at, cr.id, cr.name
    from public.community_members m
    left join public.user_profiles p on p.user_id = m.user_id
    left join public.community_member_roles mr on mr.community_id = m.community_id and mr.user_id = m.user_id
    left join public.community_roles cr on cr.id = mr.role_id
   where m.community_id = p_community_id
     and private.is_community_member(p_community_id, auth.uid())
   order by (m.role = 'owner') desc, (m.role = 'moderator') desc, m.created_at
   limit least(greatest(coalesce(p_limit, 50), 1), 100)
$$;

-- Promover a moderador tira o cargo (moderador já pode tudo, e a pessoa deixa de ser "membro comum").
create or replace function public.set_community_member_role(p_community_id uuid, p_user_id uuid, p_role text) returns void
language plpgsql security definer set search_path = ''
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
  if p_role = 'moderator' then
    delete from public.community_member_roles where community_id = p_community_id and user_id = p_user_id; end if;
end $$;

-- Canais: manage_channels.
create or replace function public.create_community_channel(p_community_id uuid, p_name text, p_read_only boolean default false) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_name text := btrim(coalesce(p_name, '')); n int; v_id uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if public.current_user_role() = 'guest' or not private.community_can(p_community_id, uid, 'manage_channels') then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if char_length(v_name) not between 2 and 30 then raise exception 'DOKE_COMMUNITY_INVALID_CHANNEL' using errcode = '22023'; end if;
  perform 1 from public.communities where id = p_community_id for update;
  if not found then raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  select count(*) into n from public.community_channels where community_id = p_community_id;
  if n >= 10 then raise exception 'DOKE_COMMUNITY_CHANNEL_LIMIT' using errcode = '54000'; end if;
  if exists (select 1 from public.community_channels where community_id = p_community_id and lower(name) = lower(v_name)) then
    raise exception 'DOKE_COMMUNITY_CHANNEL_EXISTS' using errcode = '23505'; end if;
  insert into public.community_channels (community_id, name, sort_order, read_only)
  values (p_community_id, v_name, n + 1, coalesce(p_read_only, false)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.update_community_channel(p_channel_id uuid, p_name text, p_read_only boolean default false) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_name text := btrim(coalesce(p_name, '')); ch public.community_channels;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select * into ch from public.community_channels where id = p_channel_id;
  if not found or public.current_user_role() = 'guest' or not private.community_can(ch.community_id, uid, 'manage_channels') then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if char_length(v_name) not between 2 and 30 or (ch.is_default and coalesce(p_read_only, false)) then
    raise exception 'DOKE_COMMUNITY_INVALID_CHANNEL' using errcode = '22023'; end if;
  if exists (select 1 from public.community_channels where community_id = ch.community_id and id <> ch.id and lower(name) = lower(v_name)) then
    raise exception 'DOKE_COMMUNITY_CHANNEL_EXISTS' using errcode = '23505'; end if;
  update public.community_channels set name = v_name, read_only = coalesce(p_read_only, false) where id = ch.id;
end $$;

create or replace function public.delete_community_channel(p_channel_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); ch public.community_channels; v_default uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select * into ch from public.community_channels where id = p_channel_id;
  if not found or public.current_user_role() = 'guest' or not private.community_can(ch.community_id, uid, 'manage_channels') then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if ch.is_default then raise exception 'DOKE_COMMUNITY_INVALID_CHANNEL' using errcode = '22023'; end if;
  select id into v_default from public.community_channels where community_id = ch.community_id and is_default;
  update public.community_posts set channel_id = v_default where channel_id = ch.id;
  delete from public.community_channels where id = ch.id;
end $$;

-- Publicar em canal só leitura: post_read_only.
create or replace function private.set_post_channel() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare ch public.community_channels;
begin
  if new.channel_id is null then
    select * into ch from public.community_channels where community_id = new.community_id and is_default;
    new.channel_id := ch.id;
    return new;
  end if;
  select * into ch from public.community_channels where id = new.channel_id;
  if not found or ch.community_id <> new.community_id then
    raise exception 'DOKE_COMMUNITY_INVALID_CHANNEL' using errcode = '22023'; end if;
  if ch.read_only and not private.community_can(new.community_id, auth.uid(), 'post_read_only') then
    raise exception 'DOKE_COMMUNITY_CHANNEL_READ_ONLY' using errcode = '42501'; end if;
  return new;
end $$;

-- Regras: manage_rules.
create or replace function public.save_community_rules(p_community_id uuid, p_rules jsonb) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); item jsonb; v_title text; v_body text; n int := 0;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if public.current_user_role() = 'guest' or not private.community_can(p_community_id, uid, 'manage_rules') then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_rules is null or jsonb_typeof(p_rules) <> 'array' or jsonb_array_length(p_rules) > 15 then
    raise exception 'DOKE_COMMUNITY_INVALID_RULES' using errcode = '22023'; end if;
  perform 1 from public.communities where id = p_community_id for update;
  if not found then raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;

  delete from public.community_rules where community_id = p_community_id;
  for item in select * from jsonb_array_elements(p_rules) loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'title') is distinct from 'string'
       or coalesce(jsonb_typeof(item -> 'body'), 'null') not in ('string', 'null') then
      raise exception 'DOKE_COMMUNITY_INVALID_RULES' using errcode = '22023'; end if;
    v_title := btrim(item ->> 'title');
    v_body := nullif(btrim(coalesce(item ->> 'body', '')), '');
    if char_length(v_title) not between 3 and 80 or (v_body is not null and char_length(v_body) > 500) then
      raise exception 'DOKE_COMMUNITY_INVALID_RULES' using errcode = '22023'; end if;
    n := n + 1;
    insert into public.community_rules(community_id, sort_order, title, body) values (p_community_id, n, v_title, v_body);
  end loop;
end $$;

-- Publicações e comentários: moderate_posts (fixar, apagar de outras pessoas).
create or replace function public.pin_community_post(p_post_id uuid, p_pinned boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_community uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select po.community_id into v_community from public.community_posts po where po.id = p_post_id and po.status = 'published';
  if v_community is null then raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
  if not private.community_can(v_community, uid, 'moderate_posts') then raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  -- Fixar uma nova desafixa a anterior.
  update public.community_posts set pinned_at = null where community_id = v_community and pinned_at is not null;
  if coalesce(p_pinned, false) then
    update public.community_posts set pinned_at = now() where id = p_post_id;
  end if;
end $$;

create or replace function public.delete_community_comment(p_comment_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_author uuid; v_community uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select c.author_id, po.community_id into v_author, v_community
    from public.community_post_comments c join public.community_posts po on po.id = c.post_id where c.id = p_comment_id;
  if v_author is null or not (v_author = uid or private.community_can(v_community, uid, 'moderate_posts')) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  delete from public.community_post_comments where id = p_comment_id;
end $$;

alter policy community_posts_author_or_manager_delete on public.community_posts
  using (author_id = (select auth.uid()) or private.community_can(community_id, (select auth.uid()), 'moderate_posts'));

-- Membros: manage_members (remover, banir, desbanir, ver banidos). Moderador só quem é dono ou equipe remove, como antes.
create or replace function public.remove_community_member(p_community_id uuid, p_user_id uuid, p_ban boolean default false) returns void
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_role text;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not private.community_can(p_community_id, uid, 'manage_members') then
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

create or replace function public.unban_community_member(p_community_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not private.community_can(p_community_id, uid, 'manage_members') then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  delete from public.community_bans where community_id = p_community_id and user_id = p_user_id;
end $$;

create or replace function public.list_community_bans(p_community_id uuid)
returns table (user_id uuid, display_name text, username text, banned_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select b.user_id, p.display_name, p.username, b.created_at
    from public.community_bans b
    left join public.user_profiles p on p.user_id = b.user_id
   where b.community_id = p_community_id
     and private.community_can(p_community_id, auth.uid(), 'manage_members')
   order by b.created_at desc
   limit 100
$$;

revoke all on function public.my_community_permissions(uuid) from public, anon;
revoke all on function public.list_community_roles(uuid) from public, anon;
revoke all on function public.create_community_role(uuid, text, text[]) from public, anon;
revoke all on function public.update_community_role(uuid, text, text[]) from public, anon;
revoke all on function public.delete_community_role(uuid) from public, anon;
revoke all on function public.assign_community_role(uuid, uuid, uuid) from public, anon;
revoke all on function public.list_community_members(uuid, int) from public, anon;
grant execute on function public.my_community_permissions(uuid) to authenticated;
grant execute on function public.list_community_roles(uuid) to authenticated;
grant execute on function public.create_community_role(uuid, text, text[]) to authenticated;
grant execute on function public.update_community_role(uuid, text, text[]) to authenticated;
grant execute on function public.delete_community_role(uuid) to authenticated;
grant execute on function public.assign_community_role(uuid, uuid, uuid) to authenticated;
grant execute on function public.list_community_members(uuid, int) to authenticated;

notify pgrst, 'reload schema';
commit;
