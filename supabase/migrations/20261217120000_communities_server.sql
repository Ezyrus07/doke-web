-- Comunidades no servidor: criar, listar, entrar (aberta ou por código), sair e publicar.
-- Quem vê o quê já vem das políticas das migrações 116/119/120; aqui entram só o que faltava:
--   * categoria, limites de tamanho e código de convite (tabela à parte, só o dono e moderadores leem);
--   * funções que dão contagem de membros, nomes dos autores e a entrada por código sem abrir as tabelas;
--   * criar comunidade só pela função (valida nome e limita a 5 por pessoa).
-- Rollback: drop function public.create_community(text,text,text,text,text,text), public.list_communities(text,text,text,uuid,int,int),
--   public.join_community_by_code(text), public.list_community_members(uuid,int), public.list_community_posts(uuid,int,timestamptz),
--   private.new_community_code(); drop table public.community_invite_codes;
--   alter table public.communities drop column category, drop constraint communities_name_length, drop constraint communities_description_length;
--   alter table public.community_posts drop constraint community_posts_body_length;
--   grant insert on public.communities to authenticated;
begin;

alter table public.communities
  add column category text not null default 'servicos'
    check (category in ('condominios', 'reforma', 'servicos', 'tecnologia', 'dicas')),
  add constraint communities_name_length check (char_length(btrim(name)) between 3 and 60),
  add constraint communities_description_length check (description is null or char_length(description) <= 500);

alter table public.community_posts
  add constraint community_posts_body_length check (char_length(btrim(body)) between 1 and 2000);

-- Criar só pela função create_community.
revoke insert on public.communities from authenticated;

create table public.community_invite_codes (
  community_id uuid primary key references public.communities(id) on delete cascade,
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{10}$'),
  created_at timestamptz not null default now()
);
alter table public.community_invite_codes enable row level security;
revoke all on public.community_invite_codes from anon, authenticated;
grant select on public.community_invite_codes to authenticated;
create policy community_invite_codes_manager_read on public.community_invite_codes
  for select to authenticated using (private.is_community_manager(community_id, (select auth.uid())));

create function private.new_community_code() returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare v text;
begin
  loop
    -- 10 caracteres de uuid aleatório, sem 0 e 1 (que se confundem com O e I).
    v := substr(translate(upper(replace(gen_random_uuid()::text, '-', '')), '01', 'GH'), 1, 10);
    exit when not exists (select 1 from public.community_invite_codes where code = v);
  end loop;
  return v;
end $$;
revoke all on function private.new_community_code() from public, anon, authenticated;

create function public.create_community(
  p_name text, p_description text, p_visibility text, p_category text, p_city text, p_state text
) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_id uuid; v_slug text;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not exists (select 1 from public.users u where u.id = uid and u.status = 'active')
     or public.current_user_role() = 'guest' then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_visibility not in ('public', 'private', 'invite_only') then
    raise exception 'DOKE_COMMUNITY_INVALID_VISIBILITY' using errcode = '22023'; end if;
  if p_category not in ('condominios', 'reforma', 'servicos', 'tecnologia', 'dicas') then
    raise exception 'DOKE_COMMUNITY_INVALID_CATEGORY' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 3 and 60 then
    raise exception 'DOKE_COMMUNITY_INVALID_NAME' using errcode = '22023'; end if;
  if (select count(*) from public.communities c where c.owner_id = uid) >= 5 then
    raise exception 'DOKE_COMMUNITY_LIMIT' using errcode = '54000'; end if;

  v_slug := trim(both '-' from regexp_replace(lower(btrim(p_name)), '[^a-z0-9]+', '-', 'g'))
            || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
  insert into public.communities (owner_id, name, slug, description, visibility, category, city, state)
  values (uid, btrim(p_name), v_slug, nullif(btrim(coalesce(p_description, '')), ''), p_visibility, p_category,
          nullif(btrim(coalesce(p_city, '')), ''), nullif(btrim(coalesce(p_state, '')), ''))
  returning id into v_id;
  insert into public.community_invite_codes (community_id, code) values (v_id, private.new_community_code());
  return v_id;
end $$;

create function public.list_communities(
  p_search text default null, p_category text default null, p_scope text default 'all',
  p_id uuid default null, p_limit int default 24, p_offset int default 0
) returns table (
  id uuid, name text, slug text, description text, visibility text, category text, city text, state text,
  created_at timestamptz, member_count bigint, is_member boolean, my_role text
)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.name, c.slug, c.description, c.visibility, c.category, c.city, c.state, c.created_at,
         (select count(*) from public.community_members m where m.community_id = c.id),
         mine.user_id is not null, mine.role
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
   order by c.created_at desc
   limit least(greatest(coalesce(p_limit, 24), 1), 50) offset greatest(coalesce(p_offset, 0), 0)
$$;

create function public.join_community_by_code(p_code text) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_id uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not exists (select 1 from public.users u where u.id = uid and u.status = 'active') then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  select i.community_id into v_id from public.community_invite_codes i where i.code = upper(btrim(coalesce(p_code, '')));
  if v_id is null then raise exception 'DOKE_COMMUNITY_CODE_INVALID' using errcode = 'P0002'; end if;
  insert into public.community_members (community_id, user_id, role) values (v_id, uid, 'member')
  on conflict (community_id, user_id) do nothing;
  return v_id;
end $$;

create function public.list_community_members(p_community_id uuid, p_limit int default 50)
returns table (user_id uuid, display_name text, username text, avatar_url text, role text, joined_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select m.user_id, p.display_name, p.username, p.avatar_url, m.role, m.created_at
    from public.community_members m
    left join public.user_profiles p on p.user_id = m.user_id
   where m.community_id = p_community_id
     and private.is_community_member(p_community_id, auth.uid())
   order by (m.role = 'owner') desc, (m.role = 'moderator') desc, m.created_at
   limit least(greatest(coalesce(p_limit, 50), 1), 100)
$$;

create function public.list_community_posts(p_community_id uuid, p_limit int default 30, p_before timestamptz default null)
returns table (id uuid, author_id uuid, author_name text, author_username text, author_avatar text, body text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select po.id, po.author_id, p.display_name, p.username, p.avatar_url, po.body, po.created_at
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

revoke all on function public.create_community(text, text, text, text, text, text) from public, anon;
revoke all on function public.list_communities(text, text, text, uuid, int, int) from public;
revoke all on function public.join_community_by_code(text) from public, anon;
revoke all on function public.list_community_members(uuid, int) from public, anon;
revoke all on function public.list_community_posts(uuid, int, timestamptz) from public;
grant execute on function public.create_community(text, text, text, text, text, text) to authenticated;
grant execute on function public.list_communities(text, text, text, uuid, int, int) to anon, authenticated;
grant execute on function public.join_community_by_code(text) to authenticated;
grant execute on function public.list_community_members(uuid, int) to authenticated;
grant execute on function public.list_community_posts(uuid, int, timestamptz) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
