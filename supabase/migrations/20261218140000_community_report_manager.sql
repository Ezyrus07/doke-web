-- Kontrat — comunidades: quem modera a comunidade (dono, moderador, equipe do site ou cargo com "moderar publicações")
-- vê e decide as denúncias das publicações DESSA comunidade. A fila da equipe do site (list_community_post_reports) não muda.
-- Quem denunciou nunca aparece para o gerente. Tabelas: nenhuma nova; `reports` continua sem acesso direto.
-- Reversão: drop function public.list_community_reports(uuid); drop function public.resolve_community_report(uuid, boolean);
begin;

create function public.list_community_reports(p_community_id uuid)
returns table (report_id uuid, post_id uuid, author_name text, author_username text, body text, reason text, reported_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select r.id, po.id, p.display_name, p.username, po.body, r.reason, r.created_at
    from public.reports r
    join public.community_posts po on po.id = r.target_id
    left join public.user_profiles p on p.user_id = po.author_id
   where r.target_type = 'community_post'
     and r.status in ('open', 'reviewing')
     and po.community_id = p_community_id
     and po.status = 'published'
     and private.community_can(p_community_id, auth.uid(), 'moderate_posts')
   order by r.created_at
   limit 50
$$;

-- Ocultar esconde a publicação e conclui todas as denúncias dela; ignorar só encerra a denúncia escolhida.
create function public.resolve_community_report(p_report_id uuid, p_hide boolean) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_post uuid; v_community uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select po.id, po.community_id into v_post, v_community
    from public.reports r join public.community_posts po on po.id = r.target_id
   where r.id = p_report_id and r.target_type = 'community_post' and r.status in ('open', 'reviewing');
  if v_post is null or not private.community_can(v_community, uid, 'moderate_posts') then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if coalesce(p_hide, false) then
    update public.community_posts set status = 'hidden' where id = v_post;
    update public.reports set status = 'resolved' where target_type = 'community_post' and target_id = v_post and status in ('open', 'reviewing');
  else
    update public.reports set status = 'dismissed' where id = p_report_id;
  end if;
end $$;

revoke all on function public.list_community_reports(uuid) from public, anon;
revoke all on function public.resolve_community_report(uuid, boolean) from public, anon;
grant execute on function public.list_community_reports(uuid) to authenticated;
grant execute on function public.resolve_community_report(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
