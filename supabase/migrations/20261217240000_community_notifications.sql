-- Kontrat — comunidades: avisos para quem é afetado. Só triggers; ninguém chama estas funções direto.
-- Avisos: comentário na sua publicação, publicação ocultada pela equipe, comunidade transferida para você, remoção da comunidade.
-- Reversão: drop trigger community_comment_notification on public.community_post_comments; community_post_hidden_notification on
--   public.community_posts; community_owner_notification on public.communities; community_removal_notification on public.community_members;
--   drop function private.notify_community_comment(), notify_community_post_hidden(), notify_community_owner(), notify_community_removal().
begin;

create function private.notify_community_comment() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_author uuid; v_community uuid; link text; who text;
begin
  select po.author_id, po.community_id into v_author, v_community from public.community_posts po where po.id = new.post_id;
  if v_author is null or v_author = new.author_id then return null; end if;
  link := 'comunidade.html?c=' || v_community;
  -- Um aviso não lido por comunidade, para não encher a caixa.
  if exists (select 1 from public.notifications n where n.user_id = v_author and n.type = 'community_comment'
              and n.target_url = link and n.read_at is null) then return null; end if;
  select coalesce('@' || nullif(username, ''), nullif(display_name, ''), 'Alguém') into who from public.user_profiles where user_id = new.author_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_author, new.author_id, 'community_comment', 'social', 'Novo comentário',
          coalesce(who, 'Alguém') || ' comentou na sua publicação.', link, 'Ver comentário');
  return null;
end $$;

create function private.notify_community_post_hidden() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_name text;
begin
  if new.status = 'hidden' and old.status is distinct from 'hidden' and new.author_id is not null then
    select name into v_name from public.communities where id = new.community_id;
    insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
    values (new.author_id, 'community_post_hidden', 'system', 'Publicação ocultada',
            'Sua publicação em ' || coalesce(v_name, 'uma comunidade') || ' foi ocultada depois de uma denúncia.',
            'comunidade.html?c=' || new.community_id, 'Ver comunidade');
  end if;
  return null;
end $$;

create function private.notify_community_owner() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.owner_id is distinct from old.owner_id then
    insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
    values (new.owner_id, old.owner_id, 'community_owner', 'social', 'Você é o novo dono',
            'A comunidade ' || new.name || ' foi transferida para você.', 'comunidade.html?c=' || new.id, 'Abrir comunidade');
  end if;
  return null;
end $$;

-- Sair por conta própria ou a comunidade ser excluída não geram aviso.
create function private.notify_community_removal() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_name text;
begin
  if auth.uid() is not null and auth.uid() is distinct from old.user_id then
    select name into v_name from public.communities where id = old.community_id;
    if v_name is not null then
      insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
      values (old.user_id, auth.uid(), 'community_removal', 'system', 'Você saiu da comunidade',
              'Você foi removido de ' || v_name || '.', 'comunidade.html', 'Ver comunidades');
    end if;
  end if;
  return null;
end $$;

revoke all on function private.notify_community_comment() from public, anon, authenticated;
revoke all on function private.notify_community_post_hidden() from public, anon, authenticated;
revoke all on function private.notify_community_owner() from public, anon, authenticated;
revoke all on function private.notify_community_removal() from public, anon, authenticated;

create trigger community_comment_notification after insert on public.community_post_comments
  for each row execute function private.notify_community_comment();
create trigger community_post_hidden_notification after update of status on public.community_posts
  for each row execute function private.notify_community_post_hidden();
create trigger community_owner_notification after update of owner_id on public.communities
  for each row execute function private.notify_community_owner();
create trigger community_removal_notification after delete on public.community_members
  for each row execute function private.notify_community_removal();

commit;
