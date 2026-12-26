-- Denúncias. A equipe oculta a publicação (dá para reverter) ou ignora a denúncia.
alter table public.professional_portfolio_posts add column hidden_at timestamptz;

-- O dono só tem permissão de atualizar "description", então não consegue se reexibir.
drop policy portfolio_posts_read on public.professional_portfolio_posts;
create policy portfolio_posts_read on public.professional_portfolio_posts for select using (
  hidden_at is null or professional_id = (select auth.uid()) or (select public.is_admin_or_moderator())
);

create table public.professional_portfolio_reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.professional_portfolio_posts(id) on delete cascade,
  reporter_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 3 and 300),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- Uma denúncia em aberto por pessoa; depois de resolvida, dá para denunciar de novo.
create unique index portfolio_reports_open on public.professional_portfolio_reports (post_id, reporter_id)
  where resolved_at is null;

-- Ocultada, a publicação não pode ser apagada pelo dono: senão voltaria com o mesmo id, sem as denúncias.
drop policy portfolio_posts_delete on public.professional_portfolio_posts;
create policy portfolio_posts_delete on public.professional_portfolio_posts for delete to authenticated
  using (professional_id = (select auth.uid()) and hidden_at is null);

alter table public.professional_portfolio_reports enable row level security;
revoke all on public.professional_portfolio_reports from anon, authenticated;
grant select on public.professional_portfolio_reports to authenticated;
grant insert (post_id, reason) on public.professional_portfolio_reports to authenticated;

create policy portfolio_reports_read on public.professional_portfolio_reports for select to authenticated
  using (reporter_id = (select auth.uid()) or (select public.is_admin_or_moderator()));
create policy portfolio_reports_add on public.professional_portfolio_reports for insert to authenticated
  with check (reporter_id = (select auth.uid())
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.status = 'active')
    and exists (select 1 from public.professional_portfolio_posts p
                 where p.id = post_id and p.professional_id <> (select auth.uid())));

create function public.resolve_portfolio_report(p_post uuid, p_hide boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare owner_id uuid;
begin
  if not coalesce(public.is_admin_or_moderator(), false) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.professional_portfolio_reports set resolved_at = now()
   where post_id = p_post and resolved_at is null;
  if not p_hide then return; end if;
  update public.professional_portfolio_posts set hidden_at = now()
   where id = p_post and hidden_at is null
  returning professional_id into owner_id;
  if owner_id is null then return; end if;
  insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
  values (owner_id, 'publication_hidden', 'social', 'Publicação ocultada',
          'Uma publicação sua foi ocultada depois de uma denúncia.', 'perfil.html', 'Ver perfil');
end $$;
revoke all on function public.resolve_portfolio_report(uuid, boolean) from public, anon;
grant execute on function public.resolve_portfolio_report(uuid, boolean) to authenticated;
