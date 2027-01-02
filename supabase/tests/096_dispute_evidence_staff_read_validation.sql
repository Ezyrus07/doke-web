-- Requires a dispute with both photos verified, an administrator and an unrelated account.
begin;

do $test$
declare
  v_dispute public.payment_disputes;
  v_admin uuid;
  v_other uuid;
  v_client_photo text;
  v_professional_photo text;
  v_unlinked_photo text;
begin
  select d.* into strict v_dispute from public.payment_disputes d
  where d.status in ('open', 'responded', 'under_review')
    and d.metadata ?& array['evidencePath', 'responsePhotoPath']
    and exists (select 1 from storage.objects where bucket_id = 'order-evidence-verified' and name = d.metadata->>'evidencePath')
    and exists (select 1 from storage.objects where bucket_id = 'order-evidence-verified' and name = d.metadata->>'responsePhotoPath')
  order by d.response_at desc nulls last, d.id limit 1;

  select id into strict v_admin from public.users where role = 'admin' and status = 'active' limit 1;
  select id into strict v_other from public.users
  where role in ('client', 'professional') and status = 'active'
    and id not in (v_dispute.client_id, v_dispute.professional_id)
  limit 1;

  v_client_photo := v_dispute.metadata->>'evidencePath';
  v_professional_photo := v_dispute.metadata->>'responsePhotoPath';
  v_unlinked_photo := v_dispute.order_id || '/' || v_dispute.client_id || '/' || gen_random_uuid() || '.png';
  insert into storage.objects (bucket_id, name) values ('order-evidence-verified', v_unlinked_photo);

  insert into storage.objects (bucket_id, name) values ('order-evidence', v_unlinked_photo);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_dispute.client_id::text, true);
  if exists (select 1 from storage.objects where bucket_id = 'order-evidence' and name = v_unlinked_photo) then
    raise exception 'A foto nao verificada nao deve ser visivel ao cliente';
  end if;
  begin
    insert into storage.objects (bucket_id, name) values (
      'order-evidence-verified', v_dispute.order_id || '/' || v_dispute.client_id || '/' || gen_random_uuid() || '.png'
    );
    raise exception 'Somente o servidor pode gravar no bucket de evidencias verificadas';
  exception when insufficient_privilege then
    null;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if (select count(*) from storage.objects where bucket_id = 'order-evidence-verified'
      and name in (v_client_photo, v_professional_photo, v_unlinked_photo)) <> 2
     or exists (select 1 from storage.objects where bucket_id = 'order-evidence-verified' and name = v_unlinked_photo) then
    raise exception 'A equipe deve ler somente as duas fotos vinculadas ao caso';
  end if;

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  if exists (select 1 from storage.objects where bucket_id = 'order-evidence-verified'
             and name in (v_client_photo, v_professional_photo)) then
    raise exception 'Uma conta alheia ao pedido não deve ler suas fotos';
  end if;
  reset role;
end;
$test$;

rollback;
