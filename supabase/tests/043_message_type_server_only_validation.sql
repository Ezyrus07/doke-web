-- Participante envia texto, mas não grava tipo nem dados reservados ao servidor. Tudo é desfeito.
begin;
do $t$
declare c record; m uuid; blocked int := 0;
begin
  select * into c from public.conversations order by created_at desc limit 1;
  if c.id is null then raise exception 'sem conversa para o teste'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', c.client_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', c.client_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  insert into public.messages(conversation_id, sender_id, body, status) values (c.id, c.client_id, 'teste', 'sent') returning id into m;

  begin
    insert into public.messages(conversation_id, sender_id, body, status, message_type) values (c.id, c.client_id, 'x', 'sent', 'proposal');
  exception when insufficient_privilege then blocked := blocked + 1; end;
  begin
    insert into public.messages(conversation_id, sender_id, body, status, metadata) values (c.id, c.client_id, 'x', 'sent', '{"type":"charge","amount":"R$ 1"}');
  exception when insufficient_privilege then blocked := blocked + 1; end;
  begin
    update public.messages set message_type = 'proposal' where id = m;
    if exists (select 1 from public.messages where id = m and message_type = 'proposal') then
      raise exception 'tipo alterado depois do envio';
    end if;
  exception when insufficient_privilege or check_violation then null; end;

  if blocked <> 2 then raise exception 'mensagem reservada foi aceita'; end if;
  reset role;
end $t$;
rollback;
