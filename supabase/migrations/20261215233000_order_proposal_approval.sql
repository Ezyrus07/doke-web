-- A proposal decision is independent of fulfillment and payment state.
alter table private.order_domain_events drop constraint order_domain_events_event_type_check;
alter table private.order_domain_events add constraint order_domain_events_event_type_check
  check (event_type in ('order.requested', 'order.accepted', 'order.quoted', 'order.scheduled',
    'order.started', 'order.completed', 'order.cancelled', 'order.disputed', 'order.proposal_approved'));

create table private.order_proposal_approvals (
  order_id uuid primary key references public.orders(id) on delete cascade,
  budget_id uuid not null references public.budgets(id),
  client_id uuid not null references public.users(id),
  approved_at timestamptz not null default clock_timestamp(),
  budget_snapshot jsonb not null
);
revoke all on private.order_proposal_approvals from public, anon, authenticated;

-- The existing quote command locks the same order before inserting a version.
-- Also protect inserts through other server-side writers.
create function private.guard_order_budget_after_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.orders where id = new.order_id for update;
  if exists (
    select 1 from private.order_proposal_approvals where order_id = new.order_id
  ) then
    raise exception using errcode = 'P0001', message = 'DOKE_PROPOSAL_ALREADY_APPROVED';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_order_budget_after_approval() from public, anon, authenticated;

create trigger order_budget_after_approval_guard
before insert on public.budgets
for each row execute function private.guard_order_budget_after_approval();

create function public.approve_order_proposal_command(p_order_id uuid, p_budget_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_budget public.budgets;
  v_decision private.order_proposal_approvals;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_AUTH_REQUIRED';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.client_id is distinct from v_actor then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_CLIENT_REQUIRED';
  end if;

  select * into v_decision
  from private.order_proposal_approvals where order_id = p_order_id;

  if found then
    if v_decision.budget_id is distinct from p_budget_id then
      raise exception using errcode = 'P0001', message = 'DOKE_PROPOSAL_CHANGED';
    end if;
  else
    if v_order.status <> 'quoted' then
      raise exception using errcode = 'P0001', message = 'DOKE_ORDER_CONFLICT';
    end if;
    select * into v_budget
    from public.budgets
    where order_id = p_order_id
    order by created_at desc, id desc limit 1 for update;

    if not found or v_budget.id is distinct from p_budget_id then
      raise exception using errcode = 'P0001', message = 'DOKE_PROPOSAL_CHANGED';
    end if;
    if v_budget.professional_id is distinct from v_order.professional_id
      or v_budget.status <> 'sent' or coalesce(v_budget.amount_cents, 0) <= 0
      or v_budget.currency <> 'BRL'
      or (v_budget.valid_until is not null and v_budget.valid_until <= clock_timestamp()) then
      raise exception using errcode = 'P0001', message = 'DOKE_PROPOSAL_UNAVAILABLE';
    end if;

    insert into private.order_proposal_approvals (order_id, budget_id, client_id, budget_snapshot)
    values (p_order_id, p_budget_id, v_actor, to_jsonb(v_budget))
    returning * into v_decision;

    -- Orders writers serialize on the parent row, including status projections.
    insert into private.order_domain_events (
      event_key, order_id, sequence_no, event_type, previous_status, next_status,
      actor_id, actor_role, action, payload, cache_tags, created_at
    ) values (
      'order:' || p_order_id || ':proposal-approved:' || p_budget_id,
      p_order_id,
      (select coalesce(max(e.sequence_no), 0) + 1 from private.order_domain_events e where e.order_id = p_order_id),
      'order.proposal_approved', v_order.status, v_order.status,
      v_actor, 'client', 'approveProposal',
      jsonb_build_object('orderId', p_order_id, 'budgetId', p_budget_id, 'amountCents', v_budget.amount_cents,
        'currency', v_budget.currency, 'clientId', v_actor, 'professionalId', v_order.professional_id,
        'occurredAt', v_decision.approved_at),
      array['order:' || p_order_id, 'orders:client:' || v_actor,
        'orders:professional:' || v_order.professional_id, 'conversation:order:' || p_order_id],
      v_decision.approved_at
    );
  end if;

  return jsonb_build_object(
    'order', to_jsonb(v_order),
    'budget', v_decision.budget_snapshot,
    'decision', jsonb_build_object('budgetId', v_decision.budget_id, 'approvedAt', v_decision.approved_at,
      'amountCents', (v_decision.budget_snapshot ->> 'amount_cents')::integer,
      'currency', v_decision.budget_snapshot ->> 'currency')
  );
end;
$$;
revoke all on function public.approve_order_proposal_command(uuid, uuid) from public, anon;
grant execute on function public.approve_order_proposal_command(uuid, uuid) to authenticated;

create function public.read_order_proposal_decision(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('budgetId', a.budget_id, 'approvedAt', a.approved_at,
    'amountCents', (a.budget_snapshot ->> 'amount_cents')::integer,
    'currency', a.budget_snapshot ->> 'currency')
  from private.order_proposal_approvals a
  join public.orders o on o.id = a.order_id
  where o.id = p_order_id and auth.uid() in (o.client_id, o.professional_id);
$$;
revoke all on function public.read_order_proposal_decision(uuid) from public, anon;
grant execute on function public.read_order_proposal_decision(uuid) to authenticated;
