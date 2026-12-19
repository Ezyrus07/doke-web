-- Kontrat — comunidades: responder a um comentário (um nível só).
-- Responder a uma resposta entra na mesma conversa. Apagar o comentário leva as respostas junto.
-- Quem pode comentar e apagar não muda. Quem foi respondido é avisado; o autor da publicação não recebe os dois avisos.
-- Reversão: drop function public.add_community_comment(uuid, text, uuid), public.list_community_comments(uuid, int) e recriar
--   ambas como na migration 20261217220000 (com os mesmos grants); recriar private.notify_community_comment como na 20261217240000;
--   alter table public.community_post_comments drop column parent_id.
begin;

alter table public.community_post_comments
  add column parent_id uuid references public.community_post_comments(id) on delete cascade;
create index idx_community_post_comments_parent on public.community_post_comments(parent_id) where parent_id is not null;

drop function public.add_community_comment(uuid, text);
create function public.add_community_comment(p_post_id uuid, p_body text, p_parent_id uuid default null) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_community uuid; v_body text := btrim(coalesce(p_body, '')); v_id uuid; v_parent uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select po.community_id into v_community from public.community_posts po where po.id = p_post_id and po.status = 'published';
  if v_community is null or not private.is_community_member(v_community, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if char_length(v_body) not between 1 and 500 then raise exception 'DOKE_COMMUNITY_INVALID_COMMENT' using errcode = '22023'; end if;
  if p_parent_id is not null then
    -- O comentário respondido tem de ser desta publicação; resposta de resposta sobe para o comentário principal.
    select coalesce(c.parent_id, c.id) into v_parent from public.community_post_comments c
     where c.id = p_parent_id and c.post_id = p_post_id;
    if v_parent is null then raise exception 'DOKE_COMMUNITY_COMMENT_GONE' using errcode = '22023'; end if;
  end if;
  insert into public.community_post_comments (post_id, author_id, body, parent_id)
  values (p_post_id, uid, v_body, v_parent) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.add_community_comment(uuid, text, uuid) from public, anon;
grant execute on function public.add_community_comment(uuid, text, uuid) to authenticated;

drop function public.list_community_comments(uuid, int);
create function public.list_community_comments(p_post_id uuid, p_limit int default 50)
returns table (id uuid, author_id uuid, author_name text, author_username text, author_avatar text, body text, created_at timestamptz,
               parent_id uuid)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.author_id, p.display_name, p.username, p.avatar_url, c.body, c.created_at, c.parent_id
    from public.community_post_comments c
    left join public.user_profiles p on p.user_id = c.author_id
   where c.post_id = p_post_id and private.can_see_community_post(p_post_id, auth.uid())
   order by c.created_at
   limit least(greatest(coalesce(p_limit, 50), 1), 100)
$$;
revoke all on function public.list_community_comments(uuid, int) from public;
grant execute on function public.list_community_comments(uuid, int) to anon, authenticated;

create or replace function private.notify_community_comment() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_author uuid; v_community uuid; v_replied uuid; link text; who text;
begin
  select po.author_id, po.community_id into v_author, v_community from public.community_posts po where po.id = new.post_id;
  link := 'comunidade.html?c=' || v_community;
  select coalesce('@' || nullif(username, ''), nullif(display_name, ''), 'Alguém') into who from public.user_profiles where user_id = new.author_id;
  if new.parent_id is not null then
    select c.author_id into v_replied from public.community_post_comments c where c.id = new.parent_id;
    if v_replied is not null and v_replied <> new.author_id and private.is_community_member(v_community, v_replied)
       and not exists (select 1 from public.notifications n where n.user_id = v_replied and n.type = 'community_reply'
                        and n.target_url = link and n.read_at is null) then
      insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
      values (v_replied, new.author_id, 'community_reply', 'social', 'Nova resposta',
              coalesce(who, 'Alguém') || ' respondeu o seu comentário.', link, 'Ver resposta');
    end if;
  end if;
  if v_author is null or v_author = new.author_id or v_author is not distinct from v_replied then return null; end if;
  -- Um aviso não lido por comunidade, para não encher a caixa.
  if exists (select 1 from public.notifications n where n.user_id = v_author and n.type = 'community_comment'
              and n.target_url = link and n.read_at is null) then return null; end if;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_author, new.author_id, 'community_comment', 'social', 'Novo comentário',
          coalesce(who, 'Alguém') || ' comentou na sua publicação.', link, 'Ver comentário');
  return null;
end $$;
revoke all on function private.notify_community_comment() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
