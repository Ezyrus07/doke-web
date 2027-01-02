-- Avisa o dono quando alguém comenta. Um aviso não lido por publicação, para não encher a caixa.
create function public.notify_portfolio_comment() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid;
  link text := 'index.html?publicacao=' || new.post_id;
  who text;
begin
  select professional_id into owner_id from public.professional_portfolio_posts where id = new.post_id;
  if owner_id is null or owner_id = new.author_id then return null; end if;
  if exists (select 1 from public.notifications n where n.user_id = owner_id
              and n.type = 'publication_comment' and n.target_url = link and n.read_at is null) then return null; end if;
  select coalesce('@' || nullif(username, ''), nullif(display_name, ''), 'Alguém') into who
    from public.user_profiles where user_id = new.author_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (owner_id, new.author_id, 'publication_comment', 'social', 'Novo comentário',
          coalesce(who, 'Alguém') || ' comentou na sua publicação.', link, 'Ver comentário');
  return null;
end $$;
revoke all on function public.notify_portfolio_comment() from public, anon, authenticated;

create trigger portfolio_comment_notification after insert on public.professional_portfolio_comments
  for each row execute function public.notify_portfolio_comment();
