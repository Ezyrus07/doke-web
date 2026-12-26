-- Kontrat — comunidades: registro de moderação. Quem fez o quê, visível a quem modera publicações ou membros.
-- Gravado por gatilhos, para nenhum caminho escapar; ninguém escreve nem apaga pelo cliente.
-- Não entra o que a pessoa faz consigo mesma (apagar o próprio texto, sair). Publicação ou comentário removido
-- guarda um trecho de até 120 letras. O registro some junto com a comunidade.
-- Reversão: drop os gatilhos community_log_*; drop function public.list_community_mod_log(uuid),
-- private.log_community(uuid, text, uuid, text), private.log_community_event(); drop table public.community_mod_log.
begin;

create table public.community_mod_log (
  id bigint generated always as identity primary key,
  community_id uuid not null references public.communities(id) on delete cascade,
  actor_id uuid not null,
  target_id uuid,
  action text not null,
  detail text,
  created_at timestamptz not null default now()
);
create index community_mod_log_recent_idx on public.community_mod_log (community_id, id desc);
alter table public.community_mod_log enable row level security;
revoke all on table public.community_mod_log from anon, authenticated;

create function private.log_community(p_community_id uuid, p_action text, p_target uuid, p_detail text default null) returns void
language sql security definer set search_path = ''
as $$
  insert into public.community_mod_log (community_id, actor_id, target_id, action, detail)
  select p_community_id, auth.uid(), p_target, p_action, left(p_detail, 120)
   where auth.uid() is not null and exists (select 1 from public.communities where id = p_community_id)
$$;
revoke all on function private.log_community(uuid, text, uuid, text) from public, anon, authenticated;

-- O que some em cascata não é ação à parte: comunidade excluída (log_community), publicação excluída,
-- cargo excluído e pessoa que saiu.
create function private.log_community_event() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_community uuid; v_author uuid; v_name text;
begin
  if uid is null then return null; end if;
  case tg_table_name
    when 'community_posts' then
      if old.author_id = uid then return null; end if;
      if tg_op = 'DELETE' then perform private.log_community(old.community_id, 'post_deleted', old.author_id, old.body);
      elsif new.status = 'hidden' and old.status = 'published' then
        perform private.log_community(old.community_id, 'post_hidden', old.author_id, old.body);
      end if;
    when 'community_post_comments' then
      if old.author_id = uid then return null; end if;
      select community_id into v_community from public.community_posts where id = old.post_id;
      if v_community is not null then perform private.log_community(v_community, 'comment_deleted', old.author_id, old.body); end if;
    when 'reports' then
      if new.status = 'dismissed' and old.status <> 'dismissed' then
        select community_id, author_id into v_community, v_author from public.community_posts where id = new.target_id;
        if v_community is not null then perform private.log_community(v_community, 'report_dismissed', v_author, null); end if;
      end if;
    when 'community_members' then
      if tg_op = 'DELETE' then
        if old.user_id <> uid and not exists (select 1 from public.community_bans where community_id = old.community_id and user_id = old.user_id) then
          perform private.log_community(old.community_id, 'member_removed', old.user_id); end if;
      elsif old.role <> new.role and old.role <> 'owner' and new.role <> 'owner' then
        perform private.log_community(new.community_id,
          case when new.role = 'moderator' then 'moderator_added' else 'moderator_removed' end, new.user_id);
      end if;
    when 'community_bans' then
      -- Banir grava o banimento antes de tirar a pessoa: fica um registro só, o do banimento.
      if tg_op = 'DELETE' then perform private.log_community(old.community_id, 'member_unbanned', old.user_id);
      else perform private.log_community(new.community_id, 'member_banned', new.user_id);
      end if;
    when 'communities' then
      if old.owner_id is distinct from new.owner_id then perform private.log_community(new.id, 'ownership_transferred', new.owner_id); end if;
    when 'community_member_roles' then
      if tg_op = 'DELETE' then
        -- Quem sai ou é removido leva o cargo junto; só conta tirar o cargo de quem continua membro.
        if not exists (select 1 from public.community_members where community_id = old.community_id and user_id = old.user_id) then
          return null; end if;
        select name into v_name from public.community_roles where id = old.role_id;
        if v_name is null then return null; end if;
        perform private.log_community(old.community_id, 'cargo_removed', old.user_id, v_name);
      else
        select name into v_name from public.community_roles where id = new.role_id;
        perform private.log_community(new.community_id, 'cargo_assigned', new.user_id, v_name);
      end if;
  end case;
  return null;
end $$;
revoke all on function private.log_community_event() from public, anon, authenticated;

create trigger community_log_post after delete or update of status on public.community_posts
  for each row execute function private.log_community_event();
create trigger community_log_comment after delete on public.community_post_comments
  for each row execute function private.log_community_event();
create trigger community_log_report after update of status on public.reports
  for each row when (new.target_type = 'community_post') execute function private.log_community_event();
create trigger community_log_member after delete or update of role on public.community_members
  for each row execute function private.log_community_event();
create trigger community_log_ban after insert or delete on public.community_bans
  for each row execute function private.log_community_event();
create trigger community_log_owner after update of owner_id on public.communities
  for each row execute function private.log_community_event();
create trigger community_log_cargo after insert or delete or update of role_id on public.community_member_roles
  for each row execute function private.log_community_event();

create function public.list_community_mod_log(p_community_id uuid)
returns table (id bigint, action text, detail text, created_at timestamptz, actor_name text, actor_username text, target_name text, target_username text)
language sql stable security definer set search_path = ''
as $$
  select l.id, l.action, l.detail, l.created_at, a.display_name, a.username, t.display_name, t.username
    from public.community_mod_log l
    left join public.user_profiles a on a.user_id = l.actor_id
    left join public.user_profiles t on t.user_id = l.target_id
   where l.community_id = p_community_id
     and (private.community_can(p_community_id, auth.uid(), 'moderate_posts')
          or private.community_can(p_community_id, auth.uid(), 'manage_members'))
   order by l.id desc
   limit 100
$$;
revoke all on function public.list_community_mod_log(uuid) from public, anon;
grant execute on function public.list_community_mod_log(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
