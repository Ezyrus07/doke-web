-- Executar em banco descartável com uma disputa aberta e uma foto vinculada.
begin;
do $test$
declare
  v_dispute public.payment_disputes;
  v_staff uuid;
  v_path text;
begin
  select d.* into strict v_dispute from public.payment_disputes d
   where d.status in ('open', 'responded', 'under_review')
     and exists (select 1 from storage.objects o where o.bucket_id = 'order-evidence-verified'
       and o.name = d.metadata->>'evidencePath')
   limit 1;
  select id into strict v_staff from public.users where role = 'admin' and status = 'active'
    and id not in (v_dispute.client_id, v_dispute.professional_id) limit 1;
  v_path := v_dispute.metadata->>'evidencePath';

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  if not exists (select 1 from storage.objects where bucket_id = 'order-evidence-verified' and name = v_path) then
    raise exception 'Equipe não leu a foto durante a disputa';
  end if;
  reset role;
  update public.payment_disputes set status = 'refunded', resolution = 'refund_client',
    resolved_at = now(), resolved_by = v_staff where id = v_dispute.id;
  set local role authenticated;
  if exists (select 1 from storage.objects where bucket_id = 'order-evidence-verified' and name = v_path) then
    raise exception 'Equipe ainda leu a foto após o encerramento';
  end if;
  perform set_config('request.jwt.claim.sub', v_dispute.client_id::text, true);
  if not exists (select 1 from storage.objects where bucket_id = 'order-evidence-verified' and name = v_path) then
    raise exception 'Participante perdeu acesso à própria prova';
  end if;
  reset role;
end;
$test$;
rollback;
