-- Canal de "online" e "digitando": só os dois participantes da conversa entram.
-- Roda depois da migration 20260802234000 e desfaz tudo (rollback).
begin;

do $$
declare
  c record;
  v_topic text;
  v_stranger uuid;
begin
  select id, client_id, professional_id into c from public.conversations limit 1;
  if not found then raise exception 'sem conversa para testar'; end if;
  select id into v_stranger from public.users where id not in (c.client_id, c.professional_id) limit 1;
  v_topic := 'doke:conversation:' || c.id || ':ephemeral';

  perform set_config('request.jwt.claims', json_build_object('sub', c.client_id, 'role', 'authenticated')::text, true);
  if not public.can_access_message_ephemeral_topic(v_topic) then raise exception 'cliente barrado'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', c.professional_id, 'role', 'authenticated')::text, true);
  if not public.can_access_message_ephemeral_topic(v_topic) then raise exception 'profissional barrado'; end if;
  if public.can_access_message_ephemeral_topic('doke:conversation:' || c.id) then raise exception 'topico fora do formato aceito'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_stranger, 'role', 'authenticated')::text, true);
  if public.can_access_message_ephemeral_topic(v_topic) then raise exception 'pessoa de fora entrou'; end if;

  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  if public.can_access_message_ephemeral_topic(v_topic) then raise exception 'visitante entrou'; end if;
  if (select count(*) from pg_policies where schemaname = 'realtime' and tablename = 'messages'
      and policyname like 'msg_a06_%') <> 2 then
    raise exception 'politicas do canal ausentes';
  end if;
end;
$$;

rollback;
