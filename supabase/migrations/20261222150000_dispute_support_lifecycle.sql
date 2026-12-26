begin;

alter table public.support_tickets add column information_requested_at timestamptz;

create table public.dispute_support_notes (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid references public.payment_disputes(id) on delete set null,
  author_id uuid references public.users(id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp()
);
create index dispute_support_notes_dispute_idx on public.dispute_support_notes (dispute_id, created_at desc);
alter table public.dispute_support_notes enable row level security;
revoke all on public.dispute_support_notes from public, anon, authenticated;

create function private.support_mediation_status(p_ticket public.support_tickets)
returns text language sql stable security definer set search_path = ''
as $$
  select case
    when p_ticket.status = 'closed' then 'closed'
    when p_ticket.information_requested_at is not null and not exists (
      select 1 from public.support_ticket_messages m
      where m.ticket_id = p_ticket.id and not m.from_staff
        and m.created_at >= p_ticket.information_requested_at
    ) then 'waiting_' || p_ticket.dispute_party
    else 'review'
  end
$$;
revoke all on function private.support_mediation_status(public.support_tickets) from public, anon, authenticated;

create function public.request_dispute_support_information(p_ticket_id uuid, p_message text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_ticket public.support_tickets;
begin
  select * into v_ticket from public.support_tickets t where t.id = p_ticket_id for update;
  if v_ticket.id is null or v_ticket.dispute_party is null or not private.can_manage_support_ticket(v_ticket) then
    raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501';
  end if;
  perform public.reply_support_ticket(p_ticket_id, p_message);
  update public.support_tickets set information_requested_at = clock_timestamp() where id = p_ticket_id;
end
$$;

create or replace function public.list_dispute_support_tickets(p_dispute_id uuid)
returns table (id uuid, party text, status text, updated_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.can_mediate_dispute(p_dispute_id) then
    raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501';
  end if;
  return query select t.id, t.dispute_party, private.support_mediation_status(t), t.updated_at
    from public.support_tickets t where t.dispute_id = p_dispute_id order by t.dispute_party;
end
$$;

create or replace function public.get_support_ticket(p_ticket_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_ticket public.support_tickets;
begin
  select * into v_ticket from public.support_tickets t where t.id = p_ticket_id;
  if v_ticket.id is null or (v_ticket.user_id is distinct from auth.uid() and not private.can_manage_support_ticket(v_ticket)) then
    raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'id', v_ticket.id, 'category', v_ticket.category, 'subject', v_ticket.subject, 'status', v_ticket.status,
    'mine', v_ticket.user_id = auth.uid(), 'official_dispute', v_ticket.dispute_party is not null,
    'mediation_status', case when v_ticket.dispute_party is not null then private.support_mediation_status(v_ticket) end,
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('body', m.body, 'image_path', m.image_path,
                   'from_staff', m.from_staff, 'created_at', m.created_at) order by m.created_at), '[]'::jsonb)
                   from public.support_ticket_messages m where m.ticket_id = v_ticket.id));
end $$;

create function public.list_dispute_support_notes(p_dispute_id uuid)
returns table (body text, author_name text, created_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.can_mediate_dispute(p_dispute_id) then
    raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501';
  end if;
  return query
    select n.body, p.display_name::text, n.created_at
    from public.dispute_support_notes n
    left join public.user_profiles p on p.user_id = n.author_id
    where n.dispute_id = p_dispute_id order by n.created_at desc, n.id desc limit 100;
end
$$;

create function public.add_dispute_support_note(p_dispute_id uuid, p_body text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not private.can_mediate_dispute(p_dispute_id) then
    raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501';
  end if;
  insert into public.dispute_support_notes (dispute_id, author_id, body)
    values (p_dispute_id, auth.uid(), btrim(coalesce(p_body, '')));
end
$$;

revoke all on function public.request_dispute_support_information(uuid, text),
  public.list_dispute_support_notes(uuid), public.add_dispute_support_note(uuid, text) from public, anon;
grant execute on function public.request_dispute_support_information(uuid, text),
  public.list_dispute_support_notes(uuid), public.add_dispute_support_note(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
