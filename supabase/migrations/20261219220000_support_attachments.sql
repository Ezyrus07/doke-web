-- Kontrat — chamados de suporte: uma imagem por mensagem.
-- O que entra:
--   * coluna support_ticket_messages.image_path; a mensagem precisa de texto ou imagem;
--   * bucket privado support-attachments (JPG, PNG, WebP, até 5 MB);
--   * envia e vê: só quem abriu o chamado e a equipe do site; o envio é na própria pasta e com o chamado aberto;
--   * ninguém troca nem apaga um arquivo pelo app (sem política de UPDATE e DELETE).
-- Limite conhecido: apagar a conta não apaga os arquivos, e um envio que falhe depois do upload deixa o arquivo sobrando.
-- Reversão: recriar reply_support_ticket e get_support_ticket (20261219200000); drop policy support_attachments_read/_upload
--   on storage.objects; delete from storage.buckets where id = 'support-attachments' (depois de esvaziar);
--   drop function private.can_see_ticket(text); alter table public.support_ticket_messages drop column image_path.
begin;

alter table public.support_ticket_messages
  add column image_path text,
  drop constraint support_ticket_messages_body_check,
  add constraint support_ticket_messages_body_check
    check (char_length(body) <= 2000 and (char_length(body) >= 1 or image_path is not null));

create function private.can_see_ticket(p_ticket text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.support_tickets t
    where t.id::text = p_ticket and (t.user_id = auth.uid() or private.is_site_staff(auth.uid())))
$$;
revoke all on function private.can_see_ticket(text) from public, anon;
grant execute on function private.can_see_ticket(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('support-attachments', 'support-attachments', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

create policy support_attachments_read on storage.objects
  for select to authenticated using (
    bucket_id = 'support-attachments' and private.can_see_ticket((storage.foldername(objects.name))[1])
  );

create policy support_attachments_upload on storage.objects
  for insert to authenticated with check (
    bucket_id = 'support-attachments'
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}$'
    and (storage.foldername(objects.name))[2] = (select auth.uid())::text
    and private.can_see_ticket((storage.foldername(objects.name))[1])
  );

drop function public.reply_support_ticket(uuid, text);
create function public.reply_support_ticket(p_ticket_id uuid, p_message text, p_image_path text default null) returns void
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
revoke all on function public.reply_support_ticket(uuid, text, text) from public, anon;
grant execute on function public.reply_support_ticket(uuid, text, text) to authenticated;

create or replace function public.get_support_ticket(p_ticket_id uuid) returns jsonb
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
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('body', m.body, 'image_path', m.image_path,
                   'from_staff', m.from_staff, 'created_at', m.created_at) order by m.created_at), '[]'::jsonb)
                   from public.support_ticket_messages m where m.ticket_id = v_ticket.id));
end $$;

notify pgrst, 'reload schema';
commit;
