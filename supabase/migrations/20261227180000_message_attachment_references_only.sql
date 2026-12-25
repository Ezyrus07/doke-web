-- Anexo de mensagem é só a referência a um arquivo do próprio remetente naquela
-- conversa. A API já conferia isso, mas a mensagem pode ser inserida direto pela
-- sessão do usuário, com um link qualquer no lugar do arquivo.
begin;

create or replace function public.enforce_message_attachment_references()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_item jsonb;
  v_path text;
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;

  if jsonb_typeof(new.attachments) is distinct from 'array' or jsonb_array_length(new.attachments) > 4 then
    raise exception using errcode = '42501', message = 'DOKE_MESSAGE_ATTACHMENT_NOT_ALLOWED';
  end if;

  v_path := '^conversations/' || new.conversation_id || '/' || new.sender_id
    || '/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|gif|pdf|webm|m4a|ogg|mp3)$';

  for v_item in select value from jsonb_array_elements(new.attachments) loop
    if jsonb_typeof(v_item) is distinct from 'object'
      or v_item - array['bucket', 'path', 'name', 'type', 'size', 'duration'] <> '{}'::jsonb
      or v_item ->> 'bucket' is distinct from 'transaction-attachments'
      or coalesce(v_item ->> 'path', '') !~* v_path
      or coalesce(v_item ->> 'type', '') not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif',
        'application/pdf', 'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg')
      or jsonb_typeof(v_item -> 'name') is distinct from 'string'
      or length(v_item ->> 'name') > 120
      or jsonb_typeof(v_item -> 'size') is distinct from 'number'
      or coalesce(jsonb_typeof(v_item -> 'duration'), 'number') <> 'number'
    then
      raise exception using errcode = '42501', message = 'DOKE_MESSAGE_ATTACHMENT_NOT_ALLOWED';
    end if;
  end loop;
  return new;
end;
$$;

revoke all on function public.enforce_message_attachment_references() from public, anon, authenticated;

drop trigger if exists trg_messages_attachment_references on public.messages;
create trigger trg_messages_attachment_references
  before insert on public.messages
  for each row execute function public.enforce_message_attachment_references();

-- O pedido guarda os dados extras como o navegador manda, e a tela mostra o link
-- do anexo. Arquivo de pedido é achado pelo caminho; link gravado nunca vale.
create or replace function public.strip_order_attachment_links()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.metadata ? 'attachments' then
    new.metadata := jsonb_set(new.metadata, '{attachments}', coalesce((
      select jsonb_agg(value - array['url', 'signedUrl', 'downloadUrl', 'dataUrl', 'preview'] order by ordinality)
      from jsonb_array_elements(case when jsonb_typeof(new.metadata -> 'attachments') = 'array'
        then new.metadata -> 'attachments' else '[]'::jsonb end) with ordinality
      where jsonb_typeof(value) = 'object'
    ), '[]'::jsonb));
  end if;
  return new;
end;
$$;

revoke all on function public.strip_order_attachment_links() from public, anon, authenticated;

drop trigger if exists trg_orders_attachment_links on public.orders;
create trigger trg_orders_attachment_links
  before insert or update of metadata on public.orders
  for each row execute function public.strip_order_attachment_links();

commit;
