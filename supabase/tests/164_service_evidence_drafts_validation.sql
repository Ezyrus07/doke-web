-- Banco descartável com pedido em andamento e comprador ativo.
begin;
do $test$
declare
  v_order public.orders;
  v_attached text;
  v_draft text;
  v_response text;
begin
  select o.* into strict v_order from public.orders o
  join public.users u on u.id = o.client_id
  where o.status = 'in_progress' and u.status = 'active' limit 1;
  v_attached := public.reserve_service_evidence_draft(v_order.id, v_order.client_id, repeat('a', 64), 'png');
  if public.reserve_service_evidence_draft(v_order.id, v_order.client_id, repeat('a', 64), 'png') <> v_attached then
    raise exception 'Retry consumiu uma vaga extra';
  end if;
  v_draft := public.reserve_service_evidence_draft(v_order.id, v_order.client_id, repeat('b', 64), 'png');
  perform public.reserve_service_evidence_draft(v_order.id, v_order.client_id, repeat('c', 64), 'png');
  begin
    perform public.reserve_service_evidence_draft(v_order.id, v_order.client_id, repeat('d', 64), 'png');
    raise exception 'Limite de rascunhos ignorado';
  exception when check_violation then
    if sqlerrm <> 'DOKE_EVIDENCE_DRAFT_LIMIT' then raise; end if;
  end;

  insert into storage.objects (bucket_id, name) values
    ('order-evidence-verified', v_attached), ('order-evidence-verified', v_draft);
  perform private.order_evidence_path(v_order.id, v_order.client_id, v_attached);
  update private.service_evidence_drafts set expires_at = now() - interval '1 minute'
    where object_path in (v_attached, v_draft);
  if not exists (select 1 from public.claim_service_evidence_cleanup(100) where object_path = v_draft) then
    raise exception 'Rascunho vencido não entrou na limpeza';
  end if;
  if (select state from private.service_evidence_drafts where object_path = v_attached) <> 'attached' then
    raise exception 'Prova anexada foi selecionada para limpeza';
  end if;
  begin
    perform private.order_evidence_path(v_order.id, v_order.client_id, v_draft);
    raise exception 'Anexação permitida após a reserva de remoção';
  exception when check_violation then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_EVIDENCE_INVALID' then raise; end if;
  end;
  perform public.finish_service_evidence_cleanup(v_draft);
  if (select state from private.service_evidence_drafts where object_path = v_draft) <> 'removed' then
    raise exception 'A confirmação da remoção não registrou o resultado';
  end if;

  update public.orders set status = 'disputed' where id = v_order.id;
  v_response := public.reserve_service_evidence_draft(v_order.id, v_order.professional_id, repeat('b', 64), 'png');
  if not exists (select 1 from private.service_evidence_drafts where object_path = v_response
      and stage = 'professional_response' and actor_id = v_order.professional_id) then
    raise exception 'A resposta não tem vaga própria';
  end if;
  set local role authenticated;
  begin
    perform public.claim_service_evidence_cleanup(100);
    raise exception 'Uma sessão do navegador chamou a limpeza';
  exception when insufficient_privilege then null;
  end;
  reset role;
end;
$test$;
rollback;
