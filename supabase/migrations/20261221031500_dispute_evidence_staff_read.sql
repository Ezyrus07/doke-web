begin;

-- Staff can read submitted dispute evidence through the dispute they can already see.
create policy order_evidence_dispute_staff_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'order-evidence'
    and (select public.is_support_or_admin())
    and exists (
      select 1
      from public.payment_disputes d
      where d.order_id::text = (storage.foldername(objects.name))[1]
        and (
          ((storage.foldername(objects.name))[2] = d.client_id::text
            and d.metadata->>'evidencePath' = objects.name)
          or
          ((storage.foldername(objects.name))[2] = d.professional_id::text
            and d.metadata->>'responsePhotoPath' = objects.name)
        )
    )
  );

commit;
