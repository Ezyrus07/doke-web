begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('order-evidence-verified', 'order-evidence-verified', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

-- Only the server that decodes and re-encodes evidence writes either evidence bucket.
drop policy if exists order_evidence_client_insert on storage.objects;
drop policy if exists order_evidence_professional_insert on storage.objects;
drop policy if exists order_evidence_participants_select on storage.objects;
drop policy if exists order_evidence_dispute_staff_select on storage.objects;

create policy order_evidence_verified_server_write on storage.objects
as restrictive for insert to anon, authenticated
with check (bucket_id not in ('order-evidence', 'order-evidence-verified'));

create policy order_evidence_verified_server_update on storage.objects
as restrictive for update to anon, authenticated
using (bucket_id not in ('order-evidence', 'order-evidence-verified'))
with check (bucket_id not in ('order-evidence', 'order-evidence-verified'));

create policy order_evidence_verified_server_delete on storage.objects
as restrictive for delete to anon, authenticated
using (bucket_id not in ('order-evidence', 'order-evidence-verified'));

-- Retain historical originals privately until they can be revalidated.
create policy order_evidence_unverified_private on storage.objects
as restrictive for select to anon, authenticated
using (bucket_id <> 'order-evidence');

create policy order_evidence_verified_participants_select on storage.objects
for select to authenticated using (
  bucket_id = 'order-evidence-verified'
  and exists (
    select 1 from public.orders o
    where o.id::text = (storage.foldername(objects.name))[1]
      and (select auth.uid()) in (o.client_id, o.professional_id)
  )
);

create policy order_evidence_verified_staff_select on storage.objects
for select to authenticated using (
  bucket_id = 'order-evidence-verified'
  and (select public.is_support_or_admin())
  and exists (
    select 1 from public.payment_disputes d
    where d.order_id::text = (storage.foldername(objects.name))[1]
      and (
        ((storage.foldername(objects.name))[2] = d.client_id::text
          and d.metadata->>'evidencePath' = objects.name)
        or ((storage.foldername(objects.name))[2] = d.professional_id::text
          and d.metadata->>'responsePhotoPath' = objects.name)
      )
  )
);

create or replace function private.order_evidence_path(p_order_id uuid, p_actor_id uuid, p_path text)
returns text
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  v_path text := btrim(coalesce(p_path, ''));
begin
  if v_path = '' then return null; end if;
  if not exists (
    select 1 from storage.objects file
    where file.bucket_id = 'order-evidence-verified'
      and file.name = v_path
      and file.name like p_order_id::text || '/' || p_actor_id::text || '/%'
  ) then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_EVIDENCE_INVALID';
  end if;
  return v_path;
end;
$$;

commit;
