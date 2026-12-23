-- Reuse support tickets for the two private threads of a dispute.
-- Rollback after use: remove the entry points; preserve tickets and their access checks.
begin;

alter table public.support_tickets
  add column dispute_id uuid references public.payment_disputes(id) on delete set null,
  add column dispute_party text check (dispute_party in ('client', 'professional')),
  add column dispute_counterparty_id uuid,
  add constraint support_tickets_dispute_fields_check check (
    (dispute_party is null and dispute_id is null and dispute_counterparty_id is null)
    or (dispute_party is not null and dispute_counterparty_id is not null)
  ),
  add constraint support_tickets_dispute_party_unique unique (dispute_id, dispute_party);

create function private.can_manage_support_ticket(p_ticket public.support_tickets)
returns boolean language sql stable security definer set search_path = ''
as $$
  select case
    when p_ticket.dispute_party is null then private.is_site_staff(auth.uid())
    else auth.uid() is distinct from p_ticket.user_id
      and auth.uid() is distinct from p_ticket.dispute_counterparty_id
      and exists (
        select 1 from public.users u
        where u.id = auth.uid() and u.status = 'active' and u.role in ('admin', 'support')
      )
  end
$$;
revoke all on function private.can_manage_support_ticket(public.support_tickets) from public, anon, authenticated;

create function public.open_dispute_support_ticket(p_dispute_id uuid, p_party text)
returns uuid language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_dispute public.payment_disputes;
  v_user uuid;
  v_counterparty uuid;
  v_ticket_id uuid;
begin
  perform 1 from public.users u
    where u.id = auth.uid() and u.role = 'admin' and u.status = 'active' for share;
  if not found then raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_party is null or p_party not in ('client', 'professional') then
    raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501';
  end if;

  select * into v_dispute from public.payment_disputes d where d.id = p_dispute_id for key share;
  if not found or auth.uid() in (v_dispute.client_id, v_dispute.professional_id) then
    raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501';
  end if;

  if p_party = 'client' then
    v_user := v_dispute.client_id;
    v_counterparty := v_dispute.professional_id;
  else
    v_user := v_dispute.professional_id;
    v_counterparty := v_dispute.client_id;
  end if;

  insert into public.support_tickets
    (user_id, category, subject, dispute_id, dispute_party, dispute_counterparty_id)
  values (v_user, 'orders', 'Atendimento oficial da Kontrat', p_dispute_id, p_party, v_counterparty)
  on conflict (dispute_id, dispute_party) do nothing
  returning id into v_ticket_id;

  if v_ticket_id is null then
    select t.id into v_ticket_id from public.support_tickets t
    where t.dispute_id = p_dispute_id and t.dispute_party = p_party;
  end if;
  return v_ticket_id;
end
$$;
revoke all on function public.open_dispute_support_ticket(uuid, text) from public, anon;
grant execute on function public.open_dispute_support_ticket(uuid, text) to authenticated;

create or replace function public.list_support_ticket_queue()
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
     where t.status <> 'closed' and private.can_manage_support_ticket(t)
     order by (t.status = 'open') desc, t.updated_at
     limit 100;
end $$;

create or replace function public.reply_support_ticket(p_ticket_id uuid, p_message text, p_image_path text default null) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare v_ticket public.support_tickets; v_staff boolean;
begin
  select * into v_ticket from public.support_tickets t where t.id = p_ticket_id for update;
  -- Quem responde o próprio chamado fala como dono, mesmo sendo da equipe.
  v_staff := v_ticket.user_id is distinct from auth.uid() and private.can_manage_support_ticket(v_ticket);
  if v_ticket.id is null or (v_ticket.user_id is distinct from auth.uid() and not v_staff) then
    raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_ticket.status = 'closed' then raise exception 'DOKE_SUPPORT_CLOSED' using errcode = '55000'; end if;
  if (select count(*) from public.support_ticket_messages m where m.ticket_id = v_ticket.id) >= 100 then
    raise exception 'DOKE_SUPPORT_TOO_MANY' using errcode = '54000';
  end if;
  -- A imagem tem de existir, na pasta deste chamado e de quem está respondendo.
  if p_image_path is not null and not exists (select 1 from storage.objects o
      where o.bucket_id = 'support-attachments' and o.name = p_image_path
        and o.name like v_ticket.id::text || '/' || auth.uid()::text || '/%') then
    raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501';
  end if;
  insert into public.support_ticket_messages (ticket_id, author_id, from_staff, body, image_path)
  values (v_ticket.id, auth.uid(), v_staff, btrim(coalesce(p_message, '')), p_image_path);
  update public.support_tickets set status = case when v_staff then 'answered' else 'open' end, updated_at = now()
   where id = v_ticket.id;
  if v_staff then
    insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
    values (v_ticket.user_id, 'support_reply', 'system', 'O suporte respondeu',
            'Seu chamado "' || v_ticket.subject || '" tem uma resposta.', 'ajuda.html?chamado=' || v_ticket.id, 'Ver chamado');
  end if;
end $$;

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
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('body', m.body, 'image_path', m.image_path,
                   'from_staff', m.from_staff, 'created_at', m.created_at) order by m.created_at), '[]'::jsonb)
                   from public.support_ticket_messages m where m.ticket_id = v_ticket.id));
end $$;

create or replace function public.close_support_ticket(p_ticket_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare v_ticket public.support_tickets;
begin
  select * into v_ticket from public.support_tickets t where t.id = p_ticket_id for update;
  if v_ticket.id is null or not private.can_manage_support_ticket(v_ticket) then
    raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501';
  end if;
  update public.support_tickets set status = 'closed', updated_at = now() where id = p_ticket_id and status <> 'closed'
    returning * into v_ticket;
  if not found then raise exception 'DOKE_SUPPORT_CLOSED' using errcode = '55000'; end if;
  if v_ticket.user_id is distinct from auth.uid() then
    insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
    values (v_ticket.user_id, 'support_reply', 'system', 'Chamado encerrado',
            'O suporte encerrou o chamado "' || v_ticket.subject || '".', 'ajuda.html?chamado=' || v_ticket.id, 'Ver chamado');
  end if;
end $$;

create or replace function private.can_see_ticket(p_ticket text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.support_tickets t
    where t.id::text = p_ticket and (t.user_id = auth.uid() or private.can_manage_support_ticket(t)))
$$;

notify pgrst, 'reload schema';
commit;
