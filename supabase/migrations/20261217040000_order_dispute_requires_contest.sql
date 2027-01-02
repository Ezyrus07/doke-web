-- Um pedido só vira "em disputa" com contestação registrada, venha ele de onde vier.
-- Antes, a regra valia só para pedidos em andamento: um participante marcava um pedido concluído
-- como disputado, sem contestação, e impedia a avaliação.
-- Permissões: inalteradas; é a mesma função de gatilho.
-- Rollback: voltar a condição para old.status = 'in_progress' and new.status = 'disputed'.
begin;

create or replace function private.enforce_order_payment_authority()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if new.status = 'in_progress' and old.status <> 'disputed' and not exists (
    select 1 from public.payments p where p.order_id = new.id and p.status = 'held'
  ) then
    raise exception using errcode = '23514', message = 'DOKE_ORDER_PAYMENT_REQUIRED';
  end if;
  if new.status = 'cancelled' and exists (
    select 1 from public.payments p where p.order_id = new.id and p.status = 'held'
  ) then
    raise exception using errcode = '23514', message = 'DOKE_ORDER_PAYMENT_HELD';
  end if;
  if old.status = 'in_progress' and new.status = 'completed' and not exists (
    select 1 from public.order_completions c where c.order_id = new.id and c.status = 'approved'
  ) then
    raise exception using errcode = '23514', message = 'DOKE_ORDER_APPROVAL_REQUIRED';
  end if;
  if new.status = 'disputed' and old.status <> 'disputed' and not exists (
    select 1 from public.payment_disputes d where d.order_id = new.id and d.status in ('open', 'responded', 'under_review')
  ) then
    raise exception using errcode = '23514', message = 'DOKE_ORDER_DISPUTE_REQUIRED';
  end if;
  return new;
end;
$$;

commit;
