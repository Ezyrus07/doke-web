-- Avisa quem está na conversa quando alguém responde um comentário: quem abriu e quem já respondeu.
-- O dono da publicação fica de fora, porque já é avisado de todo comentário.
-- Um aviso não lido por pessoa e por publicação, para não encher a caixa.
begin;

create or replace function public.notify_portfolio_reply() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid;
  link text := 'index.html?publicacao=' || new.post_id;
  who text;
begin
  select professional_id into owner_id from public.professional_portfolio_posts where id = new.post_id;
  select coalesce('@' || nullif(username, ''), nullif(display_name, ''), 'Alguém') into who
    from public.user_profiles where user_id = new.author_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  select person.id, new.author_id, 'publication_reply', 'social', 'Nova resposta',
         coalesce(who, 'Alguém') || case when person.started
           then ' respondeu o seu comentário.'
           else ' respondeu numa conversa em que você está.' end,
         link, 'Ver resposta'
  from (
    select c.author_id as id, bool_or(c.id = new.parent_id) as started
    from public.professional_portfolio_comments c
    where c.id = new.parent_id or c.parent_id = new.parent_id
    group by c.author_id
  ) person
  where person.id <> new.author_id
    and person.id is distinct from owner_id
    and not exists (select 1 from public.notifications n where n.user_id = person.id
                     and n.type = 'publication_reply' and n.target_url = link and n.read_at is null);
  return null;
end $$;
revoke all on function public.notify_portfolio_reply() from public, anon, authenticated;

-- O gatilho anterior à gravação já levou a resposta para o comentário de cima.
drop trigger if exists portfolio_reply_notification on public.professional_portfolio_comments;
create trigger portfolio_reply_notification after insert on public.professional_portfolio_comments
  for each row when (new.parent_id is not null)
  execute function public.notify_portfolio_reply();

commit;
