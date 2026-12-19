-- Kontrat — comunidades: @menções em publicações e comentários avisam a pessoa citada.
-- Só membros da comunidade são avisados, no máximo 10 por texto, nunca quem escreveu; um aviso não lido por comunidade.
-- Editar uma publicação avisa apenas quem foi citado agora. Em comentário, quem já recebe o aviso de comentário
-- ou de resposta não recebe o de menção. O tipo community_mention segue a preferência "menções" da pessoa.
-- Reversão: drop trigger community_post_mention on public.community_posts; drop trigger community_comment_mention
--   on public.community_post_comments; drop function private.notify_community_post_mentions(),
--   private.notify_community_comment_mentions(), private.community_mentioned(uuid, text).
begin;

-- Membros citados com @nome no texto (o mesmo formato de user_profiles.username); e-mails não contam.
create function private.community_mentioned(p_community_id uuid, p_body text) returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select m.user_id
    from (select distinct found[1] as handle
            from regexp_matches(lower(coalesce(p_body, '')), '(?:^|[^a-z0-9._@])@([a-z0-9][a-z0-9._]{1,28}[a-z0-9])', 'g') as found) h
    join public.user_profiles p on p.username = h.handle
    join public.community_members m on m.user_id = p.user_id and m.community_id = p_community_id
   limit 10
$$;
revoke all on function private.community_mentioned(uuid, text) from public, anon, authenticated;

create function private.notify_community_post_mentions() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare link text := 'comunidade.html?c=' || new.community_id; who text; v_name text;
begin
  if new.status <> 'published' then return null; end if;
  select coalesce('@' || nullif(username, ''), nullif(display_name, ''), 'Alguém') into who from public.user_profiles where user_id = new.author_id;
  select name into v_name from public.communities where id = new.community_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  select t.uid, new.author_id, 'community_mention', 'social', 'Você foi citado',
         coalesce(who, 'Alguém') || ' citou você em ' || coalesce(v_name, 'uma comunidade') || '.', link, 'Ver publicação'
    from private.community_mentioned(new.community_id, new.body) as t(uid)
   where t.uid <> new.author_id
     and (tg_op = 'INSERT' or t.uid not in (select o from private.community_mentioned(new.community_id, old.body) as o))
     and not exists (select 1 from public.notifications n where n.user_id = t.uid and n.type = 'community_mention'
                      and n.target_url = link and n.read_at is null);
  return null;
end $$;

create function private.notify_community_comment_mentions() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_community uuid; v_author uuid; v_replied uuid; link text; who text; v_name text;
begin
  select po.community_id, po.author_id into v_community, v_author from public.community_posts po where po.id = new.post_id;
  if v_community is null then return null; end if;
  select c.author_id into v_replied from public.community_post_comments c where c.id = new.parent_id;
  link := 'comunidade.html?c=' || v_community;
  select coalesce('@' || nullif(username, ''), nullif(display_name, ''), 'Alguém') into who from public.user_profiles where user_id = new.author_id;
  select name into v_name from public.communities where id = v_community;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  select t.uid, new.author_id, 'community_mention', 'social', 'Você foi citado',
         coalesce(who, 'Alguém') || ' citou você em ' || coalesce(v_name, 'uma comunidade') || '.', link, 'Ver comentário'
    from private.community_mentioned(v_community, new.body) as t(uid)
   where t.uid <> new.author_id and t.uid is distinct from v_author and t.uid is distinct from v_replied
     and not exists (select 1 from public.notifications n where n.user_id = t.uid and n.type = 'community_mention'
                      and n.target_url = link and n.read_at is null);
  return null;
end $$;

revoke all on function private.notify_community_post_mentions() from public, anon, authenticated;
revoke all on function private.notify_community_comment_mentions() from public, anon, authenticated;

create trigger community_post_mention after insert or update of body on public.community_posts
  for each row execute function private.notify_community_post_mentions();
create trigger community_comment_mention after insert on public.community_post_comments
  for each row execute function private.notify_community_comment_mentions();

commit;
