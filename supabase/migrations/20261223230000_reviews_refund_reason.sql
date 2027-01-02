-- Serviço que não aconteceu não tem o que avaliar: reembolso por "Serviço não realizado" ou por
-- "O profissional não apareceu" deixa de liberar a avaliação. Os demais motivos continuam.
-- "reason" é o motivo canônico da contestação; nos relatos anteriores à conclusão, "description"
-- guarda o código do relato. Usuários só leem payment_disputes, então não trocam o motivo.
-- Permissões: a mesma política, só mais restrita. Avaliações já publicadas não mudam.
-- Rollback: recriar a política de 20261221173000_reviews_after_dispute_refund.sql.
begin;

alter policy reviews_refunded_dispute_client_insert
  on public.reviews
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
        and d.reason is distinct from 'Serviço não realizado'
        and d.description is distinct from 'professional_absent'
    )
  );

commit;
