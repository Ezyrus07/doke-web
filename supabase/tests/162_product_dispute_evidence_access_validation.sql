-- Provas de disputa: acesso por papel antes, durante e após a análise da equipe.
begin;

do $test$
declare
  v_buyer uuid := gen_random_uuid();
  v_seller uuid := gen_random_uuid();
  v_staff uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_actor uuid;
  v_role text;
  v_email text;
  v_closure text;
  v_order uuid;
  v_photo uuid;
  v_name text;
  v_chat uuid;
begin
  for v_actor, v_role in
    select * from (values (v_buyer, 'client'), (v_seller, 'professional'),
      (v_staff, 'admin'), (v_other, 'client')) as actors(id, role)
  loop
    v_email := v_actor::text || '@example.test';
    insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
    values (v_actor, v_email, jsonb_build_object('name', 'Teste de prova'), now(), now());
    insert into public.users (id, email, role, status, onboarding_status)
    values (v_actor, v_email, v_role, 'active', 'completed')
    on conflict (id) do update set role = excluded.role, status = excluded.status;
  end loop;

  insert into private.account_cpfs (user_id, digest, last2)
  values (v_buyer, decode(replace(v_buyer::text, '-', ''), 'hex'), '00');

  for v_closure in select unnest(array['decisão da equipe', 'reembolso do vendedor'])
  loop
    v_photo := gen_random_uuid();
    v_name := v_buyer::text || '/' || v_photo::text;
    insert into storage.objects (bucket_id, name) values ('product-problem-media', v_name);
    insert into public.conversations (client_id, professional_id)
    values (v_buyer, v_seller) returning id into v_chat;
    insert into public.messages (conversation_id, sender_id, body)
    values (v_chat, v_buyer, 'Produto chegou com avaria');
    insert into public.product_orders (buyer_id, seller_id, method, status, items_cents,
      paid_at, payment_method, received_at, refund_requested_at, refund_reason, problem_photo, conversation_id)
    values (v_buyer, v_seller, 'pickup', 'paid', 1200,
      now() - interval '3 days', 'sandbox_pix', now() - interval '3 days',
      now() - interval '49 hours', 'Produto chegou com avaria', v_photo, v_chat)
    returning id into v_order;

    set local role authenticated;
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
    if exists (select 1 from storage.objects where bucket_id = 'product-problem-media' and name = v_name) then
      raise exception 'a equipe viu a foto antes do encaminhamento';
    end if;
    begin
      perform public.list_product_order_messages(v_order);
      raise exception 'a equipe leu a conversa antes do encaminhamento';
    exception when insufficient_privilege then null;
    end;

    perform public.sync_product_refunds();
    if not exists (select 1 from storage.objects where bucket_id = 'product-problem-media' and name = v_name) then
      raise exception 'a equipe não viu a foto durante a análise';
    end if;
    if not exists (select 1 from public.list_product_order_messages(v_order)
      where body = 'Produto chegou com avaria') then
      raise exception 'a equipe não leu a conversa durante a análise';
    end if;

    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
    if exists (select 1 from storage.objects where bucket_id = 'product-problem-media' and name = v_name) then
      raise exception 'terceiro autenticado viu a foto durante a análise';
    end if;
    begin
      perform public.list_product_order_messages(v_order);
      raise exception 'terceiro autenticado leu a conversa durante a análise';
    exception when insufficient_privilege then null;
    end;

    if v_closure = 'decisão da equipe' then
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
      perform public.decide_product_refund_case(v_order, false, 'Reembolso negado no teste');
    else
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
      perform public.answer_product_refund(v_order, true, null);
    end if;

    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
    if exists (select 1 from storage.objects where bucket_id = 'product-problem-media' and name = v_name) then
      raise exception 'a equipe ainda vê a foto após %', v_closure;
    end if;
    begin
      perform public.list_product_order_messages(v_order);
      raise exception 'a equipe ainda lê a conversa após %', v_closure;
    exception when insufficient_privilege then null;
    end;
    if exists (select 1 from public.messages where conversation_id = v_chat) then
      raise exception 'a equipe leu a conversa pelo acesso dos participantes após %', v_closure;
    end if;

    foreach v_actor in array array[v_buyer, v_seller] loop
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
      if not exists (select 1 from storage.objects where bucket_id = 'product-problem-media' and name = v_name) then
        raise exception 'participante perdeu acesso à foto após %', v_closure;
      end if;
      if not exists (select 1 from public.messages where conversation_id = v_chat and body = 'Produto chegou com avaria') then
        raise exception 'participante perdeu acesso à conversa após %', v_closure;
      end if;
    end loop;
    reset role;
  end loop;
end;
$test$;

rollback;
