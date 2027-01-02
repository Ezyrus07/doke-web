-- Staging, with the migration installed. Uses existing test accounts and rolls everything back.
begin;

do $test$
declare
  buyer uuid;
  provider uuid;
  outsider uuid;
  service uuid := gen_random_uuid();
  version uuid := gen_random_uuid();
  job uuid;
  conversation uuid;
  situacao text;
begin
  select u.id into provider from public.users u join public.professional_profiles pp on pp.user_id = u.id
   where u.status = 'active' and pp.setup_status = 'active' and u.role <> 'admin' limit 1;
  select u.id into buyer from public.users u where u.id <> provider and u.status = 'active'
    and u.role not in ('admin', 'support', 'moderator') limit 1;
  select u.id into outsider from public.users u where u.id not in (provider, buyer) and u.status = 'active'
    and u.role not in ('admin', 'support', 'moderator') limit 1;
  if provider is null or buyer is null or outsider is null then raise exception 'faltam contas de teste'; end if;

  insert into public.services (id, professional_id, title, slug, description, price_mode, price_cents, currency,
    status, moderation_status, city, state)
  values (service, provider, 'Trava de conversa', 'trava-' || service, 'Serviço usado só neste teste.',
    'fixed', 12500, 'BRL', 'published', 'published', 'Salvador', 'BA');
  insert into public.service_versions (id, service_id, professional_id, version_number, source, change_class,
    review_status, snapshot, change_summary, submitted_at, reviewed_at, risk_flags, classification_reasons, visibility_action)
  values (version, service, provider, 1, 'create', 'critical', 'approved', '{"title":"Trava de conversa","priceValue":125}',
    '{}', now(), now(), '[]', '[]', 'not_public_until_approved');
  perform set_config('doke.service_moderation_apply', 'on', true);
  update public.services set approved_version_id = version, status = 'published', moderation_status = 'published' where id = service;
  perform set_config('doke.service_moderation_apply', '', true);

  insert into public.orders(client_id, professional_id, service_id, title, status)
  values (buyer, provider, service, 'Trava de conversa', 'quoted') returning id into job;
  insert into public.conversations(order_id, client_id, professional_id, status)
  values (job, buyer, provider, 'active') returning id into conversation;

  -- Pedido aberto: quem participa escreve.
  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.messages(conversation_id, sender_id, body) values (conversation, buyer, 'Pode ser sábado?');
  reset role;

  -- Quem não participa continua sem gravar.
  perform set_config('request.jwt.claims', json_build_object('sub', outsider, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    insert into public.messages(conversation_id, sender_id, body) values (conversation, outsider, 'Intruso');
    raise exception 'an outsider wrote in the conversation';
  exception when insufficient_privilege then null;
  end;
  reset role;

  foreach situacao in array array['requested', 'cancelled'] loop
    -- Um pedido por situação: um pedido aberto não volta atrás, e rascunho não existe neste banco.
    insert into public.orders(client_id, professional_id, service_id, title, status)
    values (buyer, provider, service, 'Trava de conversa', situacao) returning id into job;
    insert into public.conversations(order_id, client_id, professional_id, status)
    values (job, buyer, provider, 'active') returning id into conversation;
    perform set_config('request.jwt.claims', json_build_object('sub', provider, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      insert into public.messages(conversation_id, sender_id, body) values (conversation, provider, 'Depois de fechado');
      raise exception 'a message was accepted on a % order', situacao;
    exception when insufficient_privilege then
      if sqlerrm <> 'DOKE_CONVERSATION_ORDER_CLOSED' then raise; end if;
    end;
    reset role;
  end loop;

  -- Os avisos do próprio servidor continuam chegando num pedido cancelado.
  insert into public.messages(conversation_id, sender_id, body) values (conversation, provider, 'Do servidor');
end;
$test$;

rollback;
