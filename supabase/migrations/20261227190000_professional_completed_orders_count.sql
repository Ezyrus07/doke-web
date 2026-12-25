-- "Trabalhos" no perfil vem de professional_profiles.completed_orders_count, que nada
-- atualizava. O banco passa a contar os pedidos concluídos, e acerta o que já existe.
begin;

create or replace function private.refresh_professional_completed_orders()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old uuid := case when tg_op <> 'INSERT' then old.professional_id end;
  v_new uuid := case when tg_op <> 'DELETE' then new.professional_id end;
begin
  update public.professional_profiles p
  set completed_orders_count = (select count(*) from public.orders o
    where o.professional_id = p.user_id and o.status = 'completed')
  where p.user_id in (v_old, v_new);
  return null;
end;
$$;

revoke all on function private.refresh_professional_completed_orders() from public, anon, authenticated;

drop trigger if exists trg_orders_professional_completed_count on public.orders;
create trigger trg_orders_professional_completed_count
  after insert or delete or update of status, professional_id on public.orders
  for each row execute function private.refresh_professional_completed_orders();

update public.professional_profiles p
set completed_orders_count = (select count(*) from public.orders o
  where o.professional_id = p.user_id and o.status = 'completed')
where p.completed_orders_count is distinct from (select count(*) from public.orders o
  where o.professional_id = p.user_id and o.status = 'completed');

commit;
