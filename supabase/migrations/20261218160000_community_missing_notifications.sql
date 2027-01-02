-- Kontrat — comunidades: avisos que faltavam: virou moderador, recebeu cargo, foi banido e denúncia analisada.
-- Só triggers; ninguém chama estas funções direto. Ninguém é avisado do que fez consigo mesmo.
-- Banir passa a gravar o banimento ANTES de tirar o membro, para sair um aviso só ("banido", não também "removido").
-- Reversão: drop trigger community_ban_notification on public.community_bans; community_moderator_notification on public.community_members;
--   community_cargo_notification on public.community_member_roles; community_report_notification on public.reports;
--   drop function private.notify_community_ban(), notify_community_moderator(), notify_community_cargo(), notify_community_report();
--   recriar notify_community_removal (20261217240000) e remove_community_member (20261218130000).
begin;

create function private.notify_community_ban() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_name text;
begin
  select name into v_name from public.communities where id = new.community_id;
  if v_name is not null and auth.uid() is distinct from new.user_id then
    insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
    values (new.user_id, auth.uid(), 'community_ban', 'system', 'Você foi banido',
            'Você foi banido de ' || v_name || ' e não pode entrar de novo.', 'comunidade.html', 'Ver comunidades');
  end if;
  return null;
end $$;

create or replace function private.notify_community_removal() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_name text;
begin
  if auth.uid() is not null and auth.uid() is distinct from old.user_id
     and not private.is_community_banned(old.community_id, old.user_id) then
    select name into v_name from public.communities where id = old.community_id;
    if v_name is not null then
      insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
      values (old.user_id, auth.uid(), 'community_removal', 'system', 'Você saiu da comunidade',
              'Você foi removido de ' || v_name || '.', 'comunidade.html', 'Ver comunidades');
    end if;
  end if;
  return null;
end $$;

create function private.notify_community_moderator() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_name text;
begin
  if old.role = 'member' and new.role = 'moderator' and auth.uid() is not null and auth.uid() is distinct from new.user_id then
    select name into v_name from public.communities where id = new.community_id;
    insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
    values (new.user_id, auth.uid(), 'community_moderator', 'social', 'Você é moderador',
            'Você agora é moderador de ' || coalesce(v_name, 'uma comunidade') || '.',
            'comunidade.html?c=' || new.community_id, 'Abrir comunidade');
  end if;
  return null;
end $$;

create function private.notify_community_cargo() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_name text; v_role text;
begin
  if tg_op = 'UPDATE' and new.role_id = old.role_id then return null; end if;
  if auth.uid() is null or auth.uid() = new.user_id then return null; end if;
  select name into v_name from public.communities where id = new.community_id;
  select name into v_role from public.community_roles where id = new.role_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (new.user_id, auth.uid(), 'community_cargo', 'social', 'Novo cargo',
          'Você recebeu o cargo ' || coalesce(v_role, '') || ' em ' || coalesce(v_name, 'uma comunidade') || '.',
          'comunidade.html?c=' || new.community_id, 'Abrir comunidade');
  return null;
end $$;

create function private.notify_community_report() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_community uuid; v_name text;
begin
  if new.target_type <> 'community_post' or old.status not in ('open', 'reviewing') or new.status not in ('resolved', 'dismissed')
     or new.reporter_id is null or new.reporter_id is not distinct from auth.uid() then return null; end if;
  select po.community_id, c.name into v_community, v_name
    from public.community_posts po join public.communities c on c.id = po.community_id where po.id = new.target_id;
  if v_community is null then return null; end if;
  insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
  values (new.reporter_id, 'community_report', 'system', 'Denúncia analisada',
          'Sua denúncia em ' || v_name || ' foi analisada: ' ||
            case when new.status = 'resolved' then 'a publicação foi ocultada.' else 'a publicação continua no ar.' end,
          'comunidade.html?c=' || v_community, 'Ver comunidade');
  return null;
end $$;

revoke all on function private.notify_community_ban() from public, anon, authenticated;
revoke all on function private.notify_community_moderator() from public, anon, authenticated;
revoke all on function private.notify_community_cargo() from public, anon, authenticated;
revoke all on function private.notify_community_report() from public, anon, authenticated;

create trigger community_ban_notification after insert on public.community_bans
  for each row execute function private.notify_community_ban();
create trigger community_moderator_notification after update of role on public.community_members
  for each row execute function private.notify_community_moderator();
create trigger community_cargo_notification after insert or update of role_id on public.community_member_roles
  for each row execute function private.notify_community_cargo();
create trigger community_report_notification after update of status on public.reports
  for each row execute function private.notify_community_report();

create or replace function public.remove_community_member(p_community_id uuid, p_user_id uuid, p_ban boolean default false) returns void
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_role text;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not private.community_can(p_community_id, uid, 'manage_members') then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_user_id = uid then raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
  if exists (select 1 from public.communities c where c.id = p_community_id and c.owner_id = p_user_id) then
    raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
  select m.role into v_role from public.community_members m where m.community_id = p_community_id and m.user_id = p_user_id;
  if v_role = 'moderator' and not private.is_community_owner_or_staff(p_community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if v_role is null and not coalesce(p_ban, false) then
    raise exception 'DOKE_COMMUNITY_INVALID_TARGET' using errcode = '22023'; end if;
  if coalesce(p_ban, false) then
    insert into public.community_bans (community_id, user_id, banned_by) values (p_community_id, p_user_id, uid)
    on conflict (community_id, user_id) do nothing;
  end if;
  delete from public.community_members where community_id = p_community_id and user_id = p_user_id;
end $$;

notify pgrst, 'reload schema';
commit;
