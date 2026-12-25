-- Anexo do chat: só referência a arquivo do remetente naquela conversa. Tudo é desfeito.
begin;

do $$
declare
  c record;
  v_case record;
  v_ok jsonb;
  v_stranger uuid;
begin
  select * into c from public.conversations where status = 'active' limit 1;
  if c.id is null then raise exception 'sem conversa para testar'; end if;
  v_stranger := gen_random_uuid();
  v_ok := jsonb_build_object('bucket', 'transaction-attachments',
    'path', 'conversations/' || c.id || '/' || c.client_id || '/' || gen_random_uuid() || '.png',
    'name', 'foto.png', 'type', 'image/png', 'size', 10);

  perform set_config('request.jwt.claims', json_build_object('sub', c.client_id, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- O que a API grava continua passando, com e sem anexo.
  insert into public.messages (conversation_id, sender_id, body, status, attachments)
  values (c.id, c.client_id, 'teste', 'sent', jsonb_build_array(v_ok));
  insert into public.messages (conversation_id, sender_id, body, status) values (c.id, c.client_id, 'teste', 'sent');

  for v_case in select * from (values
    ('link externo', jsonb_build_array(v_ok || '{"url":"https://exemplo.invalid/x"}')),
    ('sem arquivo', '[{"name":"a.pdf","type":"application/pdf","url":"https://exemplo.invalid/x"}]'::jsonb),
    ('arquivo de outra pessoa', jsonb_build_array(v_ok || jsonb_build_object('path',
      'conversations/' || c.id || '/' || c.professional_id || '/' || gen_random_uuid() || '.png'))),
    ('outro balde', jsonb_build_array(v_ok || '{"bucket":"profile-media"}')),
    ('tipo perigoso', jsonb_build_array(v_ok || '{"type":"text/html"}')),
    ('não é lista', v_ok),
    ('item solto', '["x"]'::jsonb),
    ('arquivos demais', jsonb_build_array(v_ok, v_ok, v_ok, v_ok, v_ok))
  ) t(nome, anexos) loop
    begin
      insert into public.messages (conversation_id, sender_id, body, status, attachments)
      values (c.id, c.client_id, 'teste', 'sent', v_case.anexos);
      raise exception 'aceitou: %', v_case.nome;
    exception when others then
      if sqlerrm <> 'DOKE_MESSAGE_ATTACHMENT_NOT_ALLOWED' then raise; end if;
    end;
  end loop;

  -- Quem não participa da conversa continua sem escrever nela.
  perform set_config('request.jwt.claims', json_build_object('sub', v_stranger, 'role', 'authenticated')::text, true);
  begin
    insert into public.messages (conversation_id, sender_id, body, status) values (c.id, v_stranger, 'teste', 'sent');
    raise exception 'estranho escreveu';
  exception when insufficient_privilege then null;
  end;
  reset role;
end;
$$;

-- Pedido novo: o anexo fica, o link gravado pelo navegador sai.
do $$
declare
  v_client uuid := gen_random_uuid();
  v_service uuid;
  v_order public.orders;
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, last_sign_in_at)
  values ('00000000-0000-0000-0000-000000000000', v_client, 'authenticated', 'authenticated', 'anexo-' || replace(v_client::text, '-', '') || '@conta.invalid', 'x', '{}', '{"name":"Teste"}', now(), now(), now());
  perform private.materialize_auth_account(v_client);
  select id into v_service from public.services where status = 'published' and approved_version_id is not null limit 1;

  perform set_config('request.jwt.claims', json_build_object('sub', v_client, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_order := public.create_order_command(v_service::text, 'Teste', 'Teste', 'Salvador', 'BA', null,
    '{"attachments":[{"name":"a.pdf","path":"orders/x/a.pdf","url":"https://exemplo.invalid/x","downloadUrl":"https://exemplo.invalid/y"},"solto"]}', null);
  reset role;

  if v_order.metadata -> 'attachments' <> '[{"name":"a.pdf","path":"orders/x/a.pdf"}]'::jsonb then
    raise exception 'anexos do pedido: %', v_order.metadata -> 'attachments';
  end if;
end;
$$;

select 'ok' as resultado;
rollback;
