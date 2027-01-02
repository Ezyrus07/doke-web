-- Kontrat — chamados: encerrar também avisa quem abriu (hoje só a resposta avisa).
-- Sem mudança de permissão: continua só a equipe do site. Quem encerra o próprio chamado não recebe aviso.
-- Reversão: recriar close_support_ticket (20261219200000).
begin;

create or replace function public.close_support_ticket(p_ticket_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare v_ticket public.support_tickets;
begin
  if not private.is_site_staff(auth.uid()) then raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501'; end if;
  update public.support_tickets set status = 'closed', updated_at = now() where id = p_ticket_id and status <> 'closed'
    returning * into v_ticket;
  if not found then raise exception 'DOKE_SUPPORT_CLOSED' using errcode = '55000'; end if;
  if v_ticket.user_id is distinct from auth.uid() then
    insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
    values (v_ticket.user_id, 'support_reply', 'system', 'Chamado encerrado',
            'O suporte encerrou o chamado "' || v_ticket.subject || '".', 'ajuda.html?chamado=' || v_ticket.id, 'Ver chamado');
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
