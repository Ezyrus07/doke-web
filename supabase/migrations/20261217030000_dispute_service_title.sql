-- O operador não participa do pedido e não o lê. A contestação guarda o nome do serviço na abertura.
-- Permissões: a função só roda pelo gatilho; a leitura continua sob a RLS de payment_disputes.
-- Rollback: drop trigger trg_payment_disputes_service_title on public.payment_disputes;
--           drop function private.stamp_dispute_service_title();
begin;

create or replace function private.stamp_dispute_service_title()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  new.metadata := coalesce(new.metadata, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
    'serviceTitle', (select nullif(btrim(o.title), '') from public.orders o where o.id = new.order_id)
  ));
  return new;
end;
$$;

revoke all on function private.stamp_dispute_service_title() from public, anon, authenticated;

drop trigger if exists trg_payment_disputes_service_title on public.payment_disputes;
create trigger trg_payment_disputes_service_title
before insert on public.payment_disputes
for each row execute function private.stamp_dispute_service_title();

update public.payment_disputes d
set metadata = coalesce(d.metadata, '{}'::jsonb) || jsonb_build_object('serviceTitle', btrim(o.title))
from public.orders o
where o.id = d.order_id and nullif(btrim(o.title), '') is not null;

commit;
