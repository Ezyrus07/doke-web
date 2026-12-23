-- Atendimento de contestação: o admin reabre o que foi encerrado, e ele não conta no limite da pessoa.
-- Também leva o aviso de chamado novo à equipe (20261220142638). As permissões das duas funções não mudam.
-- Reversão: recriar as funções como em 20261222140000 e 20261220142638.
begin;

create or replace function public.open_dispute_support_ticket(p_dispute_id uuid, p_party text)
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
    -- Falar de novo com a parte reabre o mesmo atendimento, sem perder o histórico.
    update public.support_tickets t
       set status = 'answered', information_requested_at = null, updated_at = now()
     where t.id = v_ticket_id and t.status = 'closed';
  end if;
  return v_ticket_id;
end
$$;

create or replace function public.open_support_ticket(p_category text, p_subject text, p_message text) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  -- Serialize opens for the same account without blocking recipient foreign-key checks.
  perform 1 from public.users where id = v_user for no key update;
  if not found then raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501'; end if;
  if (select count(*) from public.support_tickets t where t.user_id = v_user and t.status <> 'closed' and t.dispute_party is null) >= 5 then
    raise exception 'DOKE_SUPPORT_TOO_MANY' using errcode = '54000';
  end if;

  insert into public.support_tickets (user_id, category, subject)
  values (v_user, p_category, btrim(coalesce(p_subject, ''))) returning id into v_id;
  insert into public.support_ticket_messages (ticket_id, author_id, body)
  values (v_id, v_user, btrim(coalesce(p_message, '')));

  insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
  select u.id, 'support_ticket_opened', 'system', 'Novo chamado de suporte',
         'Há um novo chamado aguardando atendimento.', 'ajuda.html?chamado=' || v_id, 'Ver chamado'
    from public.users u
   where u.id <> v_user and private.is_site_staff(u.id);

  return v_id;
end $$;

notify pgrst, 'reload schema';
commit;
