-- A permissão da equipe termina com a análise. A política dos participantes é independente.
begin;

alter policy order_evidence_verified_staff_select on storage.objects
using (
  bucket_id = 'order-evidence-verified'
  and (select public.is_support_or_admin())
  and exists (
    select 1 from public.payment_disputes d
    where d.order_id::text = (storage.foldername(objects.name))[1]
      and d.status in ('open', 'responded', 'under_review')
      and (
        ((storage.foldername(objects.name))[2] = d.client_id::text
          and d.metadata->>'evidencePath' = objects.name)
        or ((storage.foldername(objects.name))[2] = d.professional_id::text
          and d.metadata->>'responsePhotoPath' = objects.name)
      )
  )
);

commit;
