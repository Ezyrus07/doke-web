-- Kontrat — novidades da plataforma: o admin escreve, todos leem o que está publicado.
-- Acesso só pelas funções abaixo (a tabela fica fechada).
-- Reversão: drop table public.platform_news cascade; e drop das funções *platform_news*.
begin;

create table public.platform_news (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('update', 'announcement', 'security', 'community')),
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 1 and 2000),
  published_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  created_by uuid references public.users(id) on delete set null
);
create index platform_news_published_idx on public.platform_news (published_at desc) where archived_at is null;
create index platform_news_author_idx on public.platform_news (created_by);

alter table public.platform_news enable row level security;
revoke all on public.platform_news from public, anon, authenticated;

-- Só o admin publica; moderação e suporte não.
create function public.can_edit_platform_news() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.users u
    where u.id = auth.uid() and u.status = 'active' and u.role = 'admin')
$$;

create function public.list_platform_news()
returns table (id uuid, category text, title text, body text, published_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select n.id, n.category, n.title, n.body, n.published_at from public.platform_news n
   where n.archived_at is null order by n.published_at desc limit 50
$$;

-- Sem p_id publica uma nova; com p_id edita a que está no ar.
create function public.save_platform_news(p_id uuid, p_category text, p_title text, p_body text) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.can_edit_platform_news() then raise exception 'DOKE_NEWS_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_id is null then
    insert into public.platform_news (category, title, body, created_by)
    values (p_category, btrim(coalesce(p_title, '')), btrim(coalesce(p_body, '')), auth.uid()) returning id into v_id;
  else
    update public.platform_news n
       set category = p_category, title = btrim(coalesce(p_title, '')), body = btrim(coalesce(p_body, '')), updated_at = now()
     where n.id = p_id and n.archived_at is null returning n.id into v_id;
    if v_id is null then raise exception 'DOKE_NEWS_NOT_FOUND' using errcode = 'P0002'; end if;
  end if;
  return v_id;
end $$;

create function public.archive_platform_news(p_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not public.can_edit_platform_news() then raise exception 'DOKE_NEWS_NOT_ALLOWED' using errcode = '42501'; end if;
  update public.platform_news n set archived_at = now() where n.id = p_id and n.archived_at is null;
  if not found then raise exception 'DOKE_NEWS_NOT_FOUND' using errcode = 'P0002'; end if;
end $$;

revoke all on function public.can_edit_platform_news() from public, anon, authenticated;
revoke all on function public.list_platform_news() from public, anon, authenticated;
revoke all on function public.save_platform_news(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.archive_platform_news(uuid) from public, anon, authenticated;
grant execute on function public.list_platform_news() to anon, authenticated;
grant execute on function public.can_edit_platform_news() to authenticated;
grant execute on function public.save_platform_news(uuid, text, text, text) to authenticated;
grant execute on function public.archive_platform_news(uuid) to authenticated;

commit;
