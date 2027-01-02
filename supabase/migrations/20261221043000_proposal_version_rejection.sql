begin;

alter table public.budgets add column declined_at timestamptz, add column decline_reason text;

create or replace function public.reject_order_proposal_command(p_order_id uuid, p_budget_id uuid, p_note text)
returns public.orders
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_budget public.budgets;
  v_conversation uuid;
  v_reason text := left(btrim(coalesce(p_note, '')), 500);
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_actor is null or not found or v_order.client_id is distinct from v_actor then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_CLIENT_REQUIRED';
  end if;
  if v_reason = '' then
    raise exception using errcode = '22023', message = 'DOKE_PROPOSAL_REASON_REQUIRED';
  end if;

  select * into v_budget from public.budgets
  where order_id = p_order_id and professional_id = v_order.professional_id
  order by created_at desc, id desc limit 1 for update;
  if not found or v_budget.id is distinct from p_budget_id then
    raise exception using errcode = '40001', message = 'DOKE_ORDER_CONFLICT';
  end if;

  if exists (select 1 from private.order_proposal_approvals where order_id = p_order_id)
     or exists (select 1 from public.payments where order_id = p_order_id and status in ('processing', 'held', 'released')) then
    raise exception using errcode = 'P0001', message = 'DOKE_PROPOSAL_ALREADY_APPROVED';
  end if;
  if v_order.status = 'accepted' and v_budget.status = 'declined' then
    return v_order;
  end if;
  if v_order.status <> 'quoted' or v_budget.status <> 'sent' then
    raise exception using errcode = '40001', message = 'DOKE_ORDER_CONFLICT';
  end if;

  update public.budgets set status = 'declined', declined_at = now(), decline_reason = v_reason, updated_at = now()
  where id = v_budget.id;
  perform public.transition_order_status(p_order_id, 'quoted', 'accepted', 'reject_proposal', v_reason);
  update public.orders
     set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
       'lastProposalRejection', jsonb_build_object('budgetId', v_budget.id, 'reason', v_reason, 'rejectedAt', now())
     )
   where id = p_order_id returning * into v_order;
  select c.id into v_conversation from public.conversations c
   where c.order_id = p_order_id and c.client_id = v_order.client_id
     and c.professional_id = v_order.professional_id
   order by c.created_at desc, c.id desc limit 1;
  if v_conversation is not null then
    insert into public.messages (conversation_id, sender_id, body, status, message_type, metadata)
    values (v_conversation, v_actor, 'Proposta recusada pelo cliente. Motivo: ' || v_reason,
      'sent', 'text', jsonb_build_object('budgetId', v_budget.id));
    update public.conversations set last_message_at = now(), updated_at = now()
    where id = v_conversation;
  end if;
  return v_order;
end;
$$;

revoke all on function public.reject_order_proposal_command(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reject_order_proposal_command(uuid, uuid, text) to authenticated;

-- An old client has no proposal identity to authorize.
create or replace function public.reject_order_proposal_command(p_order_id uuid, p_note text)
returns public.orders
language plpgsql security definer set search_path = pg_catalog
as $$
begin
  raise exception using errcode = '22023', message = 'DOKE_PROPOSAL_VERSION_REQUIRED';
end;
$$;

alter function private.finance_sandbox_pay_quote(uuid, jsonb) rename to finance_sandbox_pay_current_quote;

create function private.finance_sandbox_pay_quote(p_actor_id uuid, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  v_order public.orders;
  v_budget public.budgets;
  v_order_ref text := btrim(coalesce(p_payload->>'orderId', ''));
  v_expected_budget text := nullif(btrim(p_payload->>'budgetId'), '');
begin
  perform private.assert_staging_finance_sandbox();
  select * into v_order from public.orders
    where id::text = v_order_ref or external_id = v_order_ref
    order by (id::text = v_order_ref) desc limit 1 for update;
  if not found or v_order.client_id is distinct from p_actor_id then
    raise exception using errcode = '42501', message = 'DOKE_FINANCE_SANDBOX_CLIENT_REQUIRED';
  end if;
  select * into v_budget from public.budgets
    where order_id = v_order.id and professional_id = v_order.professional_id
    order by created_at desc, id desc limit 1;

  -- The delegated payment command orders by timestamp only. Refuse ambiguous inputs.
  if exists (select 1 from public.budgets where order_id = v_order.id
      and professional_id = v_order.professional_id and created_at = v_budget.created_at and id <> v_budget.id) then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_QUOTE_CHANGED';
  end if;

  if (v_expected_budget is not null and v_budget.id::text is distinct from v_expected_budget)
     or (v_expected_budget is null and exists (
       select 1 from public.budgets where order_id = v_order.id and id <> v_budget.id
     )) then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_QUOTE_CHANGED';
  end if;
  if exists (select 1 from public.budgets where order_id = v_order.id and id <> v_budget.id)
     and not exists (select 1 from private.order_proposal_approvals where order_id = v_order.id and budget_id = v_budget.id) then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_QUOTE_NOT_PAYABLE';
  end if;
  return private.finance_sandbox_pay_current_quote(p_actor_id, p_payload);
end;
$$;

revoke all on function private.finance_sandbox_pay_quote(uuid, jsonb) from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
