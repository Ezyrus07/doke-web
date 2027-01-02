begin;

-- Refunded orders keep their actual order status. Only the linked client can
-- review that experience, and only after a financial dispute was resolved.
create policy reviews_refunded_dispute_client_insert
  on public.reviews for insert to authenticated
  with check (
    reviewer_id = (select auth.uid())
    and reviewer_id <> reviewed_user_id
    and status = 'published'
    and public.current_user_role() in ('client', 'professional')
    and exists (
      select 1 from public.orders o
      join public.payment_disputes d on d.order_id = o.id
      where o.id = reviews.order_id
        and o.status = 'cancelled'
        and o.client_id = (select auth.uid())
        and o.professional_id = reviews.reviewed_user_id
        and d.client_id = o.client_id
        and d.professional_id = o.professional_id
        and d.status = 'refunded'
        and d.resolved_by is not null
        and d.resolved_at is not null
    )
  );

commit;
