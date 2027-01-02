-- Kontrat — comunidades: moderação automática. O dono bloqueia links e palavras; o banco recusa na hora de publicar,
-- editar ou comentar. Quem modera publicações não é afetado. Nada já publicado é apagado.
-- A lista de palavras só é lida pelo dono.
-- Reversão: drop os gatilhos community_filter_*; drop function public.get_community_filters(uuid),
-- public.set_community_filters(uuid, boolean, text[]), private.filter_community_text(), private.community_fold(text);
-- drop table public.community_filters.
begin;

create table public.community_filters (
  community_id uuid primary key references public.communities(id) on delete cascade,
  block_links boolean not null default false,
  blocked_words text[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.community_filters enable row level security;
revoke all on table public.community_filters from anon, authenticated;

-- Sem maiúscula e sem acento, como na busca.
create function private.community_fold(p_text text) returns text
language sql immutable set search_path = ''
as $$ select translate(lower(coalesce(p_text, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc') $$;
revoke all on function private.community_fold(text) from public, anon, authenticated;

create function private.filter_community_text() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_community uuid; v_text text; v_links boolean; v_words text[];
begin
  if uid is null then return new; end if;
  if tg_table_name = 'community_posts' then
    v_community := new.community_id;
    v_text := private.community_fold(concat_ws(' ', new.title, new.body, array_to_string(new.poll_options, ' ')));
  else
    select community_id into v_community from public.community_posts where id = new.post_id;
    v_text := private.community_fold(new.body);
  end if;
  select block_links, blocked_words into v_links, v_words from public.community_filters where community_id = v_community;
  if not found or private.community_can(v_community, uid, 'moderate_posts') then return new; end if;
  if v_links and v_text ~ '(https?://|www\.|(^|[^a-z0-9])(wa\.me|t\.me)/|[a-z0-9-]\.(com|net|org|br|io|app|ly|gg|xyz|info)($|[^a-z0-9]))' then
    raise exception 'DOKE_COMMUNITY_BLOCKED_LINK' using errcode = '22023'; end if;
  -- Palavra inteira: os sinais da própria palavra são escapados.
  if exists (select 1 from unnest(v_words) w
              where v_text ~ ('(^|[^a-z0-9])' || regexp_replace(private.community_fold(w), '([^a-z0-9 ])', '\\\1', 'g') || '($|[^a-z0-9])')) then
    raise exception 'DOKE_COMMUNITY_BLOCKED_WORD' using errcode = '22023'; end if;
  return new;
end $$;
revoke all on function private.filter_community_text() from public, anon, authenticated;

create trigger community_filter_post before insert or update of body, title on public.community_posts
  for each row execute function private.filter_community_text();
create trigger community_filter_comment before insert on public.community_post_comments
  for each row execute function private.filter_community_text();

create function public.get_community_filters(p_community_id uuid)
returns table (block_links boolean, blocked_words text[])
language sql stable security definer set search_path = ''
as $$
  select coalesce(f.block_links, false), coalesce(f.blocked_words, '{}')
    from public.communities c
    left join public.community_filters f on f.community_id = c.id
   where c.id = p_community_id and c.owner_id = auth.uid()
$$;
revoke all on function public.get_community_filters(uuid) from public, anon;
grant execute on function public.get_community_filters(uuid) to authenticated;

create function public.set_community_filters(p_community_id uuid, p_block_links boolean, p_words text[]) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_words text[];
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not exists (select 1 from public.communities where id = p_community_id and owner_id = uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  select coalesce(array_agg(distinct lower(btrim(w))), '{}') into v_words
    from unnest(coalesce(p_words, '{}')) w where btrim(coalesce(w, '')) <> '';
  if cardinality(v_words) > 50 or exists (select 1 from unnest(v_words) w where char_length(w) not between 2 and 40) then
    raise exception 'DOKE_COMMUNITY_INVALID_FILTER' using errcode = '22023'; end if;
  insert into public.community_filters (community_id, block_links, blocked_words)
  values (p_community_id, coalesce(p_block_links, false), v_words)
  on conflict (community_id) do update set block_links = excluded.block_links, blocked_words = excluded.blocked_words, updated_at = now();
end $$;
revoke all on function public.set_community_filters(uuid, boolean, text[]) from public, anon;
grant execute on function public.set_community_filters(uuid, boolean, text[]) to authenticated;

notify pgrst, 'reload schema';
commit;
