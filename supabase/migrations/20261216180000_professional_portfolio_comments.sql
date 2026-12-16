-- Comentários das publicações. Qualquer pessoa lê; só quem está logado comenta, em nome próprio.
-- Apagam: o autor do comentário e o dono da publicação. Ninguém edita.
create table public.professional_portfolio_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.professional_portfolio_posts(id) on delete cascade,
  author_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index professional_portfolio_comments_post_idx
  on public.professional_portfolio_comments (post_id, created_at desc, id desc);

alter table public.professional_portfolio_comments enable row level security;
revoke all on public.professional_portfolio_comments from anon, authenticated;
grant select on public.professional_portfolio_comments to anon, authenticated;
-- Só o post e o texto vêm do navegador: autor e data são do banco.
grant insert (post_id, body) on public.professional_portfolio_comments to authenticated;
grant delete on public.professional_portfolio_comments to authenticated;

-- A consulta ao post passa pelas regras dele: comentário de publicação invisível também fica invisível.
create policy portfolio_comments_read on public.professional_portfolio_comments
  for select to anon, authenticated
  using (exists (select 1 from public.professional_portfolio_posts p where p.id = post_id));

create policy portfolio_comments_write on public.professional_portfolio_comments
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and exists (select 1 from public.professional_portfolio_posts p where p.id = post_id)
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.status = 'active')
  );

create policy portfolio_comments_delete on public.professional_portfolio_comments
  for delete to authenticated
  using (
    author_id = (select auth.uid())
    or exists (
      select 1 from public.professional_portfolio_posts p
      where p.id = post_id and p.professional_id = (select auth.uid())
    )
  );
