-- Requires an open wallet dispute without a professional response.
begin;

do $test$
declare
  v_dispute public.payment_disputes;
  v_key text;
  v_notice public.notifications;
begin
  select d.* into strict v_dispute from public.payment_disputes d
   where d.status = 'open' and d.professional_response is null
   order by d.created_at desc, d.id limit 1;

  v_key := 'order_dispute_response:' || v_dispute.id || ':' || v_dispute.client_id;
  set local role service_role;
  perform public.execute_self_service_operation_internal(
    v_dispute.professional_id, 'respond_wallet_dispute',
    jsonb_build_object('p_dispute_external_id', v_dispute.id, 'p_response', 'Resposta registrada pelo profissional.')
  );
  perform public.execute_self_service_operation_internal(
    v_dispute.professional_id, 'respond_wallet_dispute',
    jsonb_build_object('p_dispute_external_id', v_dispute.id, 'p_response', 'Resposta atualizada pelo profissional.')
  );
  reset role;

  select * into strict v_notice from public.notifications where event_key = v_key;
  if v_notice.user_id is distinct from v_dispute.client_id
      or v_notice.actor_id is distinct from v_dispute.professional_id
      or v_notice.target_url is distinct from ('pedidos.html?order=' || v_dispute.order_id || '&view=details')
      or v_notice.data->>'eventType' is distinct from 'dispute_responded' then
    raise exception 'Aviso da resposta tem destinatário, autoria, destino ou evento incorreto';
  end if;
end;
$test$;

rollback;
