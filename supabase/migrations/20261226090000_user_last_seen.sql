-- "Visto por último" nas conversas. Só o próprio servidor grava o horário, e só quem
-- tem uma conversa com a pessoa consegue lê-lo, um por vez.
-- Rollback: drop function public.peer_last_seen(uuid); drop function public.touch_last_seen();
--           drop table public.user_last_seen;
begin;

create table public.user_last_seen (
  user_id uuid primary key references public.users(id) on delete cascade,
  seen_at timestamptz not null default now()
);
-- Sem política: o navegador não lê nem grava a tabela; passa pelas duas funções abaixo.
alter table public.user_last_seen enable row level security;
revoke all on table public.user_last_seen from public, anon, authenticated;

create function public.touch_last_seen()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.user_last_seen as s (user_id, seen_at)
  select u.id, now() from public.users u where u.id = auth.uid() and u.status = 'active'
  on conflict (user_id) do update set seen_at = excluded.seen_at
  where s.seen_at < now() - interval '45 seconds';
$$;

create function public.peer_last_seen(p_conversation_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select s.seen_at
  from public.conversations c
  join public.user_last_seen s
    on s.user_id = case when c.client_id = auth.uid() then c.professional_id else c.client_id end
  where c.id = p_conversation_id
    and auth.uid() in (c.client_id, c.professional_id)
    and c.status <> 'blocked';
$$;

revoke all on function public.touch_last_seen() from public, anon;
revoke all on function public.peer_last_seen(uuid) from public, anon;
grant execute on function public.touch_last_seen() to authenticated;
grant execute on function public.peer_last_seen(uuid) to authenticated;

commit;
