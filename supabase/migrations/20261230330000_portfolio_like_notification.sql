-- Avisa o dono quando curtem. Um aviso não lido por publicação: as curtidas seguintes
-- entram nele, para não encher a caixa. Descurtir e curtir de novo não repete o aviso.
begin;

create or replace function public.notify_portfolio_like() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid;
  video boolean;
  link text := 'index.html?publicacao=' || new.post_id;
  who text;
  others integer;
  unread uuid;
  message text;
begin
  -- Trava a publicação: duas curtidas ao mesmo tempo não criam dois avisos.
  select professional_id, has_video into owner_id, video
    from public.professional_portfolio_posts where id = new.post_id for no key update;
  if owner_id is null or owner_id = new.user_id then return null; end if;
  if exists (select 1 from public.notifications n where n.user_id = owner_id and n.actor_id = new.user_id
              and n.type = 'publication_like' and n.target_url = link) then return null; end if;

  select coalesce('@' || nullif(username, ''), nullif(display_name, ''), 'Alguém') into who
    from public.user_profiles where user_id = new.user_id;
  select count(*) into others from public.professional_portfolio_likes
    where post_id = new.post_id and user_id not in (new.user_id, owner_id);
  message := coalesce(who, 'Alguém')
    || case when others = 0 then ' curtiu'
            when others = 1 then ' e mais 1 pessoa curtiram'
            else ' e mais ' || others || ' pessoas curtiram' end
    || case when video then ' o seu worker.' else ' a sua publicação.' end;

  select id into unread from public.notifications n where n.user_id = owner_id
    and n.type = 'publication_like' and n.target_url = link and n.read_at is null limit 1;
  if unread is null then
    insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
    values (owner_id, new.user_id, 'publication_like', 'social', 'Nova curtida', message, link, 'Ver publicação');
  else
    update public.notifications set actor_id = new.user_id, body = message, created_at = now() where id = unread;
  end if;
  return null;
end $$;
revoke all on function public.notify_portfolio_like() from public, anon, authenticated;

drop trigger if exists portfolio_like_notification on public.professional_portfolio_likes;
create trigger portfolio_like_notification after insert on public.professional_portfolio_likes
  for each row execute function public.notify_portfolio_like();

commit;
