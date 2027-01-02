-- Kontrat — comunidades, etapa 2c: denunciar publicação e transferir a comunidade.
-- Reversão: drop function public.report_community_post(uuid, text); drop function public.transfer_community_ownership(uuid, uuid);
begin;

-- Denúncia: só de publicação que a pessoa pode ver, uma aberta por pessoa e publicação, e nunca da própria.
create function public.report_community_post(p_post_id uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_reason text := btrim(coalesce(p_reason, '')); v_community uuid; v_author uuid; v_visibility text;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not exists (select 1 from public.users u where u.id = uid and u.status = 'active' and u.role <> 'guest') then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if char_length(v_reason) not between 5 and 500 then raise exception 'DOKE_COMMUNITY_INVALID_REASON' using errcode = '22023'; end if;
  select po.community_id, po.author_id, c.visibility into v_community, v_author, v_visibility
    from public.community_posts po join public.communities c on c.id = po.community_id
   where po.id = p_post_id and po.status = 'published';
  if v_community is null or not (v_visibility = 'public' or private.is_community_member(v_community, uid)) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if v_author = uid then raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
  if exists (select 1 from public.reports r where r.reporter_id = uid and r.target_type = 'community_post'
                and r.target_id = p_post_id and r.status in ('open', 'reviewing')) then
    raise exception 'DOKE_COMMUNITY_ALREADY_REPORTED' using errcode = '23505'; end if;
  insert into public.reports (reporter_id, target_type, target_id, reason) values (uid, 'community_post', p_post_id, v_reason);
end $$;

-- Transferência: só o dono atual, para um membro que ainda não atingiu o limite de 5.
create function public.transfer_community_ownership(p_community_id uuid, p_user_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not exists (select 1 from public.communities c where c.id = p_community_id and c.owner_id = uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_user_id = uid or not exists (select 1 from public.community_members m where m.community_id = p_community_id and m.user_id = p_user_id)
     or not exists (select 1 from public.users u where u.id = p_user_id and u.status = 'active' and u.role <> 'guest') then
    raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
  if (select count(*) from public.communities c where c.owner_id = p_user_id) >= 5 then
    raise exception 'DOKE_COMMUNITY_LIMIT' using errcode = '54000'; end if;
  update public.communities set owner_id = p_user_id where id = p_community_id;
  update public.community_members set role = 'moderator' where community_id = p_community_id and user_id = uid;
  update public.community_members set role = 'owner' where community_id = p_community_id and user_id = p_user_id;
end $$;

revoke all on function public.report_community_post(uuid, text) from public, anon;
revoke all on function public.transfer_community_ownership(uuid, uuid) from public, anon;
grant execute on function public.report_community_post(uuid, text) to authenticated;
grant execute on function public.transfer_community_ownership(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
