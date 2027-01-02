-- Kontrat — chamados de suporte: a pessoa abre e acompanha os seus; a equipe do site responde e encerra.
-- Acesso só pelas funções abaixo (as tabelas ficam fechadas).
-- Reversão: drop table public.support_ticket_messages, public.support_tickets cascade; e drop das funções *support_ticket*.
begin;

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  category text not null check (category in ('account', 'orders', 'payments', 'security', 'other')),
  subject text not null check (char_length(subject) between 1 and 120),
  status text not null default 'open' check (status in ('open', 'answered', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_tickets_user_idx on public.support_tickets (user_id, updated_at desc);
create index support_tickets_queue_idx on public.support_tickets (updated_at) where status <> 'closed';

create table public.support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author_id uuid references public.users(id) on delete set null,
  from_staff boolean not null default false,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp()
);
create index support_ticket_messages_ticket_idx on public.support_ticket_messages (ticket_id, created_at);
create index support_ticket_messages_author_idx on public.support_ticket_messages (author_id);

alter table public.support_tickets enable row level security;
alter table public.support_ticket_messages enable row level security;
revoke all on public.support_tickets, public.support_ticket_messages from public, anon, authenticated;

create function public.open_support_ticket(p_category text, p_subject text, p_message text) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_id uuid;
begin
  -- A trava na conta impede passar do limite com dois envios ao mesmo tempo.
  perform 1 from public.users where id = v_user for update;
  if not found then raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501'; end if;
  if (select count(*) from public.support_tickets t where t.user_id = v_user and t.status <> 'closed') >= 5 then
    raise exception 'DOKE_SUPPORT_TOO_MANY' using errcode = '54000';
  end if;
  insert into public.support_tickets (user_id, category, subject)
  values (v_user, p_category, btrim(coalesce(p_subject, ''))) returning id into v_id;
  insert into public.support_ticket_messages (ticket_id, author_id, body)
  values (v_id, v_user, btrim(coalesce(p_message, '')));
  return v_id;
end $$;

create function public.list_my_support_tickets()
returns table (id uuid, category text, subject text, status text, updated_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select t.id, t.category, t.subject, t.status, t.updated_at from public.support_tickets t
   where t.user_id = auth.uid() order by t.updated_at desc limit 50
$$;

create function public.list_support_ticket_queue()
returns table (id uuid, category text, subject text, status text, updated_at timestamptz, author_username text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_site_staff(auth.uid()) then raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501'; end if;
  -- Primeiro os que esperam resposta, do mais antigo para o mais novo.
  return query
    select t.id, t.category, t.subject, t.status, t.updated_at, p.username::text
      from public.support_tickets t
      left join public.user_profiles p on p.user_id = t.user_id
     where t.status <> 'closed'
     order by (t.status = 'open') desc, t.updated_at
     limit 100;
end $$;

create function public.get_support_ticket(p_ticket_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_ticket public.support_tickets;
begin
  select * into v_ticket from public.support_tickets t where t.id = p_ticket_id;
  if v_ticket.id is null or (v_ticket.user_id is distinct from auth.uid() and not private.is_site_staff(auth.uid())) then
    raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'id', v_ticket.id, 'category', v_ticket.category, 'subject', v_ticket.subject, 'status', v_ticket.status,
    'mine', v_ticket.user_id = auth.uid(),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('body', m.body, 'from_staff', m.from_staff, 'created_at', m.created_at)
                   order by m.created_at), '[]'::jsonb)
                   from public.support_ticket_messages m where m.ticket_id = v_ticket.id));
end $$;

create function public.reply_support_ticket(p_ticket_id uuid, p_message text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare v_ticket public.support_tickets; v_staff boolean;
begin
  select * into v_ticket from public.support_tickets t where t.id = p_ticket_id for update;
  -- Quem responde o próprio chamado fala como dono, mesmo sendo da equipe.
  v_staff := v_ticket.user_id is distinct from auth.uid() and private.is_site_staff(auth.uid());
  if v_ticket.id is null or (v_ticket.user_id is distinct from auth.uid() and not v_staff) then
    raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_ticket.status = 'closed' then raise exception 'DOKE_SUPPORT_CLOSED' using errcode = '55000'; end if;
  if (select count(*) from public.support_ticket_messages m where m.ticket_id = v_ticket.id) >= 100 then
    raise exception 'DOKE_SUPPORT_TOO_MANY' using errcode = '54000';
  end if;
  insert into public.support_ticket_messages (ticket_id, author_id, from_staff, body)
  values (v_ticket.id, auth.uid(), v_staff, btrim(coalesce(p_message, '')));
  update public.support_tickets set status = case when v_staff then 'answered' else 'open' end, updated_at = now()
   where id = v_ticket.id;
  if v_staff then
    insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
    values (v_ticket.user_id, 'support_reply', 'system', 'O suporte respondeu',
            'Seu chamado "' || v_ticket.subject || '" tem uma resposta.', 'ajuda.html?chamado=' || v_ticket.id, 'Ver chamado');
  end if;
end $$;

create function public.close_support_ticket(p_ticket_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not private.is_site_staff(auth.uid()) then raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501'; end if;
  update public.support_tickets set status = 'closed', updated_at = now() where id = p_ticket_id and status <> 'closed';
  if not found then raise exception 'DOKE_SUPPORT_CLOSED' using errcode = '55000'; end if;
end $$;

revoke all on function public.open_support_ticket(text, text, text), public.list_my_support_tickets(),
  public.list_support_ticket_queue(), public.get_support_ticket(uuid), public.reply_support_ticket(uuid, text),
  public.close_support_ticket(uuid) from public, anon;
grant execute on function public.open_support_ticket(text, text, text), public.list_my_support_tickets(),
  public.list_support_ticket_queue(), public.get_support_ticket(uuid), public.reply_support_ticket(uuid, text),
  public.close_support_ticket(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
