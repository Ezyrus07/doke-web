-- Kontrat — comunidades: a equipe do site vê e decide as denúncias de publicação de comunidade.
-- Reversão: drop function public.list_community_post_reports(); drop function public.resolve_community_post_report(uuid, boolean);
begin;

create function private.is_site_staff(p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_user_id is not null and exists (
    select 1 from public.users u where u.id = p_user_id and u.status = 'active' and u.role in ('moderator', 'support', 'admin'))
$$;
revoke all on function private.is_site_staff(uuid) from public, anon, authenticated;

create function public.list_community_post_reports()
returns table (report_id uuid, post_id uuid, community_name text, author_username text, body text, reason text, reported_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_site_staff(auth.uid()) then raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  return query
    select r.id, po.id, c.name, p.username, po.body, r.reason, r.created_at
      from public.reports r
      join public.community_posts po on po.id = r.target_id
      join public.communities c on c.id = po.community_id
      left join public.user_profiles p on p.user_id = po.author_id
     where r.target_type = 'community_post' and r.status in ('open', 'reviewing')
     order by r.created_at
     limit 50;
end $$;

-- Ocultar esconde a publicação e conclui todas as denúncias dela; ignorar só encerra a denúncia escolhida.
create function public.resolve_community_post_report(p_report_id uuid, p_hide boolean) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare v_post uuid;
begin
  if not private.is_site_staff(auth.uid()) then raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  select r.target_id into v_post from public.reports r
   where r.id = p_report_id and r.target_type = 'community_post' and r.status in ('open', 'reviewing');
  if v_post is null then raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
  if coalesce(p_hide, false) then
    update public.community_posts set status = 'hidden' where id = v_post;
    update public.reports set status = 'resolved' where target_type = 'community_post' and target_id = v_post and status in ('open', 'reviewing');
  else
    update public.reports set status = 'dismissed' where id = p_report_id;
  end if;
end $$;

revoke all on function public.list_community_post_reports() from public, anon;
revoke all on function public.resolve_community_post_report(uuid, boolean) from public, anon;
grant execute on function public.list_community_post_reports() to authenticated;
grant execute on function public.resolve_community_post_report(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
