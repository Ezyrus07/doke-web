-- Run against a disposable database with the canonical order commands.
begin;

do $test$
declare
  buyer uuid := gen_random_uuid();
  seller uuid := gen_random_uuid();
  waiting uuid;
  approved uuid;
  cancelled public.orders;
  waiting_budget uuid;
  approved_budget uuid;
begin
  insert into auth.users(id, email, raw_user_meta_data, created_at, updated_at) values
    (buyer, buyer || '@example.invalid', '{"name":"Cliente de teste"}', now(), now()),
    (seller, seller || '@example.invalid', '{"name":"Profissional de teste"}', now(), now());
  insert into public.users(id, email, role, status, onboarding_status) values
    (buyer, buyer || '@example.invalid', 'client', 'active', 'completed'),
    (seller, seller || '@example.invalid', 'professional', 'active', 'completed')
  on conflict (id) do update set role = excluded.role, status = excluded.status, onboarding_status = excluded.onboarding_status;

  insert into public.orders(client_id, professional_id, title, status)
  values (buyer, seller, 'Proposta aguardando decisão', 'requested') returning id into waiting;
  insert into public.orders(client_id, professional_id, title, status)
  values (buyer, seller, 'Proposta já aprovada', 'requested') returning id into approved;

  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', seller::text, true);
  set local role authenticated;
  perform public.transition_order_status(waiting, 'requested', 'accepted', 'accept', null);
  perform public.transition_order_status(approved, 'requested', 'accepted', 'accept', null);
  waiting_budget := (public.submit_order_quote_command(waiting, 'accepted', 12500, 'BRL', 'Teste', null) #>> '{budget,id}')::uuid;
  approved_budget := (public.submit_order_quote_command(approved, 'accepted', 12500, 'BRL', 'Teste', null) #>> '{budget,id}')::uuid;

  begin
    perform public.reject_order_proposal_command(waiting, 'Recusa pelo profissional');
    raise exception 'The professional was able to reject a proposal as its client';
  exception when insufficient_privilege then
    if sqlerrm <> 'DOKE_ORDER_CLIENT_REQUIRED' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', buyer::text, true);
  perform public.approve_order_proposal_command(approved, approved_budget);
  select * into cancelled from public.reject_order_proposal_command(waiting, 'Valor acima do esperado');
  if cancelled.status is distinct from 'cancelled' then
    raise exception 'A proposal awaiting decision did not cancel the order';
  end if;

  begin
    perform public.reject_order_proposal_command(approved, 'Recusa após aprovação');
    raise exception 'An approved proposal was rejected';
  exception when raise_exception then
    if sqlerrm <> 'DOKE_PROPOSAL_ALREADY_APPROVED' then raise; end if;
  end;
  begin
    perform public.approve_order_proposal_command(waiting, waiting_budget);
    raise exception 'A rejected proposal was approved';
  exception when raise_exception then
    if sqlerrm <> 'DOKE_ORDER_CONFLICT' then raise; end if;
  end;
  reset role;

  if (select status from public.orders where id = approved) is distinct from 'quoted'
     or (select budget_id from private.order_proposal_approvals where order_id = approved) is distinct from approved_budget
     or exists (select 1 from private.order_proposal_approvals where order_id = waiting)
     or (select count(*) from private.order_domain_events where order_id = waiting and event_type = 'order.cancelled') <> 1
     or exists (select 1 from private.order_domain_events where order_id = approved and event_type = 'order.cancelled')
     or exists (select 1 from public.payments where order_id in (waiting, approved)) then
    raise exception 'Unexpected persisted status, decision, cancellation event or payment';
  end if;
end;
$test$;

rollback;
