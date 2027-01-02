-- Notify the active site team when a ticket and its first message are created.
begin;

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
  if (select count(*) from public.support_tickets t where t.user_id = v_user and t.status <> 'closed') >= 5 then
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

commit;
