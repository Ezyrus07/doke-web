-- Kontrat — comunidades: canais.
-- Toda comunidade passa a ter um canal padrão ("Publicações") e dono, moderadores e equipe criam até 10 canais, que podem ser
-- "só leitura" (só quem gerencia publica). Cada publicação pertence a um canal. A tabela de canais não tem acesso direto pela API:
-- só as funções abaixo mexem nela.
-- Reversão: drop functions public.list_community_channels / create_community_channel / update_community_channel / delete_community_channel;
--   recriar public.list_community_posts(uuid, int, timestamptz) como na migration 20261217230000; drop trigger community_post_channel
--   on public.community_posts; drop trigger community_default_channel on public.communities; drop function private.set_post_channel()
--   e private.create_default_channel(); alter table public.community_posts drop column channel_id; drop table public.community_channels.
begin;

create table public.community_channels (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 2 and 30),
  sort_order int not null default 1 check (sort_order between 1 and 10),
  read_only boolean not null default false,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  -- O canal padrão recebe as publicações, então nunca fica só leitura.
  check (not (is_default and read_only))
);
create unique index community_channels_name_unique on public.community_channels (community_id, lower(name));
create unique index community_channels_one_default on public.community_channels (community_id) where is_default;

-- RLS ligada e nenhuma política: nem anon nem authenticated leem ou escrevem direto.
alter table public.community_channels enable row level security;
revoke all on public.community_channels from public, anon, authenticated;

-- Todo canal padrão nasce com a comunidade.
create function private.create_default_channel() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.community_channels (community_id, name, sort_order, is_default) values (new.id, 'Publicações', 1, true);
  return new;
end $$;
revoke all on function private.create_default_channel() from public, anon, authenticated;
create trigger community_default_channel after insert on public.communities
  for each row execute function private.create_default_channel();

-- Comunidades que já existem ganham o canal padrão.
insert into public.community_channels (community_id, name, sort_order, is_default)
select c.id, 'Publicações', 1, true from public.communities c;

-- Cada publicação pertence a um canal; as que já existem vão para o padrão.
alter table public.community_posts add column channel_id uuid references public.community_channels(id);
update public.community_posts po set channel_id = ch.id
  from public.community_channels ch where ch.community_id = po.community_id and ch.is_default;
alter table public.community_posts alter column channel_id set not null;
create index community_posts_channel_idx on public.community_posts (channel_id, created_at desc);

-- Quem publica pode escolher o canal; editar uma publicação não muda o canal (UPDATE continua só em título e texto).
grant insert (channel_id) on public.community_posts to authenticated;
grant select (channel_id) on public.community_posts to authenticated, anon;

-- Sem canal informado vai para o padrão (clientes antigos). O canal tem de ser da mesma comunidade e, se for só leitura,
-- só quem gerencia a comunidade publica nele.
create function private.set_post_channel() returns trigger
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
  if ch.read_only and not private.is_community_manager(new.community_id, auth.uid()) then
    raise exception 'DOKE_COMMUNITY_CHANNEL_READ_ONLY' using errcode = '42501'; end if;
  return new;
end $$;
revoke all on function private.set_post_channel() from public, anon, authenticated;
create trigger community_post_channel before insert on public.community_posts
  for each row execute function private.set_post_channel();

-- Leitura: comunidade pública para qualquer pessoa; privada só para membros.
create function public.list_community_channels(p_community_id uuid)
returns table (id uuid, name text, sort_order int, read_only boolean, is_default boolean)
language sql stable security definer set search_path = ''
as $$
  select ch.id, ch.name, ch.sort_order, ch.read_only, ch.is_default
    from public.community_channels ch
    join public.communities c on c.id = ch.community_id
   where ch.community_id = p_community_id
     and (c.visibility = 'public' or private.is_community_member(c.id, auth.uid()))
   order by ch.is_default desc, ch.sort_order, ch.created_at
$$;

-- Criar: dono, moderador ou equipe, com conta ativa. No máximo 10 canais; nome de 2 a 30 letras, sem repetir na comunidade.
create function public.create_community_channel(p_community_id uuid, p_name text, p_read_only boolean default false) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_name text := btrim(coalesce(p_name, '')); n int; v_id uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if public.current_user_role() = 'guest' or not private.is_community_manager(p_community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if char_length(v_name) not between 2 and 30 then raise exception 'DOKE_COMMUNITY_INVALID_CHANNEL' using errcode = '22023'; end if;
  -- Trava a comunidade para dois pedidos ao mesmo tempo não passarem do limite.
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

-- Editar nome e "só leitura". O canal padrão pode mudar de nome, mas não ficar só leitura.
create function public.update_community_channel(p_channel_id uuid, p_name text, p_read_only boolean default false) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_name text := btrim(coalesce(p_name, '')); ch public.community_channels;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select * into ch from public.community_channels where id = p_channel_id;
  if not found or public.current_user_role() = 'guest' or not private.is_community_manager(ch.community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if char_length(v_name) not between 2 and 30 or (ch.is_default and coalesce(p_read_only, false)) then
    raise exception 'DOKE_COMMUNITY_INVALID_CHANNEL' using errcode = '22023'; end if;
  if exists (select 1 from public.community_channels where community_id = ch.community_id and id <> ch.id and lower(name) = lower(v_name)) then
    raise exception 'DOKE_COMMUNITY_CHANNEL_EXISTS' using errcode = '23505'; end if;
  update public.community_channels set name = v_name, read_only = coalesce(p_read_only, false) where id = ch.id;
end $$;

-- Excluir: as publicações do canal vão para o canal padrão (nada se perde). O canal padrão não se exclui.
create function public.delete_community_channel(p_channel_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); ch public.community_channels; v_default uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select * into ch from public.community_channels where id = p_channel_id;
  if not found or public.current_user_role() = 'guest' or not private.is_community_manager(ch.community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if ch.is_default then raise exception 'DOKE_COMMUNITY_INVALID_CHANNEL' using errcode = '22023'; end if;
  select id into v_default from public.community_channels where community_id = ch.community_id and is_default;
  update public.community_posts set channel_id = v_default where channel_id = ch.id;
  delete from public.community_channels where id = ch.id;
end $$;

-- Publicações por canal. p_channel_id nulo traz todas, como antes.
drop function public.list_community_posts(uuid, int, timestamptz);
create function public.list_community_posts(p_community_id uuid, p_limit int default 30, p_before timestamptz default null, p_channel_id uuid default null)
returns table (id uuid, author_id uuid, author_name text, author_username text, author_avatar text, body text, created_at timestamptz,
               like_count int, comment_count int, liked_by_me boolean, pinned boolean, channel_id uuid)
language sql stable security definer set search_path = ''
as $$
  select po.id, po.author_id, p.display_name, p.username, p.avatar_url, po.body, po.created_at,
         (select count(*)::int from public.community_post_likes l where l.post_id = po.id),
         (select count(*)::int from public.community_post_comments cm where cm.post_id = po.id),
         exists (select 1 from public.community_post_likes l where l.post_id = po.id and l.user_id = auth.uid()),
         po.pinned_at is not null,
         po.channel_id
    from public.community_posts po
    join public.communities c on c.id = po.community_id
    left join public.user_profiles p on p.user_id = po.author_id
   where po.community_id = p_community_id
     and po.status = 'published'
     and (p_channel_id is null or po.channel_id = p_channel_id)
     and (c.visibility = 'public' or private.is_community_member(c.id, auth.uid()))
     -- A fixada só vem na primeira página; as páginas seguintes seguem a data.
     and (p_before is null or (po.created_at < p_before and po.pinned_at is null))
   order by (po.pinned_at is not null and p_before is null) desc, po.created_at desc
   limit least(greatest(coalesce(p_limit, 30), 1), 100)
$$;

revoke all on function public.list_community_channels(uuid) from public;
revoke all on function public.create_community_channel(uuid, text, boolean) from public, anon;
revoke all on function public.update_community_channel(uuid, text, boolean) from public, anon;
revoke all on function public.delete_community_channel(uuid) from public, anon;
revoke all on function public.list_community_posts(uuid, int, timestamptz, uuid) from public;
grant execute on function public.list_community_channels(uuid) to anon, authenticated;
grant execute on function public.create_community_channel(uuid, text, boolean) to authenticated;
grant execute on function public.update_community_channel(uuid, text, boolean) to authenticated;
grant execute on function public.delete_community_channel(uuid) to authenticated;
grant execute on function public.list_community_posts(uuid, int, timestamptz, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
