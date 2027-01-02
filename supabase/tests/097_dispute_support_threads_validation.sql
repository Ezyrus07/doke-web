begin;

do $test$
declare
  buyer uuid := gen_random_uuid();
  seller uuid := gen_random_uuid();
  administrator uuid := gen_random_uuid();
  staff uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  service_id uuid := gen_random_uuid();
  version_id uuid := gen_random_uuid();
  order_id uuid;
  dispute_id uuid;
  buyer_ticket uuid;
  seller_ticket uuid;
  buyer_notice text;
begin
  insert into auth.users (id, email, raw_user_meta_data)
    select id, id || '@example.com', '{"name":"Atendimento de teste"}'
    from unnest(array[buyer, seller, administrator, staff, outsider]) id;
  insert into public.users (id, email, role, status) values
    (buyer, buyer || '@example.com', 'client', 'active'),
    (seller, seller || '@example.com', 'professional', 'active'),
    (administrator, administrator || '@example.com', 'admin', 'active'),
    (staff, staff || '@example.com', 'support', 'active'),
    (outsider, outsider || '@example.com', 'client', 'active')
  on conflict (id) do update set role = excluded.role, status = excluded.status;
  insert into public.services (
    id, professional_id, title, slug, description, price_mode, price_cents, currency,
    status, moderation_status, city, state
  ) values (
    service_id, seller, 'Serviço de mediação', 'mediacao-' || service_id,
    'Serviço sintético de validação local.', 'fixed', 12500, 'BRL', 'published', 'published', 'Salvador', 'BA'
  );
  insert into public.service_versions (
    id, service_id, professional_id, version_number, source, change_class,
    review_status, snapshot, change_summary, submitted_at, reviewed_at,
    risk_flags, classification_reasons, visibility_action
  ) values (
    version_id, service_id, seller, 1, 'create', 'critical',
    'approved', '{"title":"Serviço de mediação","priceValue":125}',
    '{}', now(), now(), '[]', '[]', 'not_public_until_approved'
  );
  perform set_config('doke.service_moderation_apply', 'on', true);
  update public.services s set approved_version_id = version_id, status = 'published', moderation_status = 'published'
    where s.id = service_id;
  insert into public.orders (client_id, professional_id, service_id, title, status)
    values (buyer, seller, service_id, 'Caso de atendimento', 'disputed') returning id into order_id;
  insert into public.payment_disputes (order_id, client_id, professional_id, opened_by, reason)
    values (order_id, buyer, seller, buyer, 'Contestação de teste') returning id into dispute_id;

  perform set_config('request.jwt.claim.sub', administrator::text, true);
  set local role authenticated;
  buyer_ticket := public.open_dispute_support_ticket(dispute_id, 'client');
  seller_ticket := public.open_dispute_support_ticket(dispute_id, 'professional');
  if buyer_ticket is null or seller_ticket is null or buyer_ticket = seller_ticket
     or public.open_dispute_support_ticket(dispute_id, 'client') is distinct from buyer_ticket then
    raise exception 'expected one distinct ticket per participant';
  end if;
  perform public.request_dispute_support_information(buyer_ticket, 'Informações para o cliente');
  perform public.request_dispute_support_information(seller_ticket, 'Informações para o profissional');
  perform public.add_dispute_support_note(dispute_id, 'Registro interno da equipe');
  if (select count(*) from public.list_dispute_support_tickets(dispute_id) t
      where t.status = 'waiting_' || t.party) <> 2 then
    raise exception 'missing waiting state for participant';
  end if;

  perform set_config('request.jwt.claim.sub', buyer::text, true);
  if not exists (select from public.list_my_support_tickets() t where t.id = buyer_ticket)
    or not (public.get_support_ticket(buyer_ticket)->>'official_dispute')::boolean then
    raise exception 'official support did not appear for ticket owner';
  end if;
  perform public.reply_support_ticket(buyer_ticket, 'Resposta do cliente');
  if public.get_support_ticket(buyer_ticket)->>'mediation_status' is distinct from 'review' then
    raise exception 'reply did not return the ticket to analysis';
  end if;
  begin
    perform public.list_dispute_support_notes(dispute_id);
    raise exception 'participant can read internal notes';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.request_dispute_support_information(buyer_ticket, 'Solicitação de teste');
    raise exception 'participant can send an official request';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.get_support_ticket(seller_ticket);
    raise exception 'buyer can see professional support';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', seller::text, true);
  perform public.reply_support_ticket(seller_ticket, 'Resposta do profissional');
  begin
    perform public.get_support_ticket(buyer_ticket);
    raise exception 'professional can see buyer support';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', outsider::text, true);
  begin
    perform public.reply_support_ticket(buyer_ticket, 'Mensagem de outra conta');
    raise exception 'outsider can send replies';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', staff::text, true);
  if (select count(*) from public.list_dispute_support_tickets(dispute_id)) <> 2 then
    raise exception 'support cannot list both case tickets';
  end if;
  if not exists (select from public.list_dispute_support_notes(dispute_id) n where n.body = 'Registro interno da equipe') then
    raise exception 'support cannot consult internal notes';
  end if;
  if jsonb_array_length(public.get_support_ticket(buyer_ticket)->'messages') <> 2
    or jsonb_array_length(public.get_support_ticket(seller_ticket)->'messages') <> 2 then
    raise exception 'support cannot follow replies in both threads';
  end if;
  begin
    perform public.open_dispute_support_ticket(dispute_id, 'client');
    raise exception 'support can open a dispute thread';
  exception when insufficient_privilege then null;
  end;
  perform public.close_support_ticket(seller_ticket);
  if not exists (select from public.list_dispute_support_tickets(dispute_id) t where t.id = seller_ticket and t.status = 'closed') then
    raise exception 'closed ticket state was not projected';
  end if;
  reset role;

  update public.users set role = 'support' where id = seller;
  perform set_config('request.jwt.claim.sub', seller::text, true);
  set local role authenticated;
  if exists (select from public.list_support_ticket_queue() t where t.id = buyer_ticket)
    or private.can_see_ticket(buyer_ticket::text) then
    raise exception 'a counterparty on staff can see the opposite thread';
  end if;
  begin
    perform public.list_dispute_support_tickets(dispute_id);
    raise exception 'case ticket list disclosed to a counterparty';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.close_support_ticket(buyer_ticket);
    raise exception 'a counterparty on staff can close the opposite thread';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- Reabrir devolve o mesmo atendimento, e ele não ocupa o limite de cinco chamados.
  perform set_config('request.jwt.claim.sub', administrator::text, true);
  set local role authenticated;
  if public.open_dispute_support_ticket(dispute_id, 'professional') is distinct from seller_ticket
    or public.get_support_ticket(seller_ticket)->>'status' = 'closed' then
    raise exception 'closed dispute ticket was not reopened';
  end if;
  perform set_config('request.jwt.claim.sub', buyer::text, true);
  for attempt in 1..5 loop
    perform public.open_support_ticket('other', 'Chamado comum', 'Mensagem de teste');
  end loop;
  begin
    perform public.open_support_ticket('other', 'Sexto chamado', 'Mensagem de teste');
    raise exception 'common ticket limit was not enforced';
  exception when program_limit_exceeded then null;
  end;
  reset role;

  buyer_notice := 'ajuda.html?chamado=' || buyer_ticket;
  if (select count(*) from public.notifications n where n.target_url = buyer_notice
      and n.user_id = buyer and n.type = 'support_reply') <> 1
    or exists (select from public.notifications n where n.target_url = buyer_notice and n.user_id <> buyer)
    or (select status from public.payment_disputes d where d.id = dispute_id) <> 'open'
    or (select status from public.orders o where o.id = order_id) <> 'disputed' then
    raise exception 'notifications or financial context diverged';
  end if;
end
$test$;

rollback;
