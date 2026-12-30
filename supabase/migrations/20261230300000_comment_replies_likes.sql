-- Comentários: responder (um nível só) e curtir. Quem lê e escreve continua como antes.
begin;

alter table public.professional_portfolio_comments
  add column if not exists parent_id uuid references public.professional_portfolio_comments(id) on delete cascade;
create index if not exists professional_portfolio_comments_parent_idx
  on public.professional_portfolio_comments (parent_id);
grant insert (parent_id) on public.professional_portfolio_comments to authenticated;

-- A resposta é da mesma publicação; resposta de resposta vai para o comentário de cima.
create or replace function private.portfolio_comment_parent()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_parent public.professional_portfolio_comments;
begin
  if new.parent_id is not null then
    select * into v_parent from public.professional_portfolio_comments where id = new.parent_id;
    if not found or v_parent.post_id <> new.post_id then
      raise exception using errcode = '22023', message = 'DOKE_COMMENT_PARENT_INVALID';
    end if;
    new.parent_id := coalesce(v_parent.parent_id, v_parent.id);
  end if;
  return new;
end;
$$;
revoke all on function private.portfolio_comment_parent() from public, anon, authenticated;

drop trigger if exists portfolio_comment_parent on public.professional_portfolio_comments;
create trigger portfolio_comment_parent before insert on public.professional_portfolio_comments
  for each row execute function private.portfolio_comment_parent();

create table if not exists public.professional_portfolio_comment_likes (
  comment_id uuid not null references public.professional_portfolio_comments(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);
alter table public.professional_portfolio_comment_likes enable row level security;
revoke all on public.professional_portfolio_comment_likes from anon, authenticated;
grant select, delete on public.professional_portfolio_comment_likes to authenticated;
grant insert (comment_id) on public.professional_portfolio_comment_likes to authenticated;

-- Cada pessoa só vê, cria e tira a própria curtida; o total vem da função abaixo.
drop policy if exists comment_likes_read on public.professional_portfolio_comment_likes;
create policy comment_likes_read on public.professional_portfolio_comment_likes
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists comment_likes_write on public.professional_portfolio_comment_likes;
create policy comment_likes_write on public.professional_portfolio_comment_likes
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.professional_portfolio_comments c where c.id = comment_id)
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.status = 'active'));
drop policy if exists comment_likes_delete on public.professional_portfolio_comment_likes;
create policy comment_likes_delete on public.professional_portfolio_comment_likes
  for delete to authenticated using (user_id = (select auth.uid()));

create or replace function public.portfolio_comment_likes(p_post uuid)
returns table (comment_id uuid, total integer, liked boolean)
language sql stable security definer set search_path = ''
as $$
  select l.comment_id, count(*)::integer, coalesce(bool_or(l.user_id = auth.uid()), false)
  from public.professional_portfolio_comment_likes l
  join public.professional_portfolio_comments c on c.id = l.comment_id
  where c.post_id = p_post
  group by l.comment_id;
$$;
revoke all on function public.portfolio_comment_likes(uuid) from public;
grant execute on function public.portfolio_comment_likes(uuid) to anon, authenticated;

commit;
