-- "Trabalhos" do profissional acompanha os pedidos concluídos. Tudo é desfeito.
begin;

do $$
declare
  v_order public.orders;
  v_before int;
  v_after int;
begin
  if exists (select 1 from public.professional_profiles p
    where p.completed_orders_count is distinct from (select count(*) from public.orders o
      where o.professional_id = p.user_id and o.status = 'completed')) then
    raise exception 'contador diferente dos pedidos concluídos';
  end if;

  select * into v_order from public.orders o where o.status <> 'completed'
    and exists (select 1 from public.professional_profiles p where p.user_id = o.professional_id) limit 1;
  if v_order.id is null then raise exception 'sem pedido para testar'; end if;
  select completed_orders_count into v_before from public.professional_profiles where user_id = v_order.professional_id;

  -- Só o gatilho do contador interessa; as regras de transição do pedido têm teste próprio.
  alter table public.orders disable trigger user;
  alter table public.orders enable trigger trg_orders_professional_completed_count;
  update public.orders set status = 'completed' where id = v_order.id;
  select completed_orders_count into v_after from public.professional_profiles where user_id = v_order.professional_id;
  if v_after <> v_before + 1 then raise exception 'não somou: % -> %', v_before, v_after; end if;

  update public.orders set status = v_order.status where id = v_order.id;
  select completed_orders_count into v_after from public.professional_profiles where user_id = v_order.professional_id;
  if v_after <> v_before then raise exception 'não voltou: % -> %', v_before, v_after; end if;

  -- O próprio profissional não escreve o número.
  perform set_config('request.jwt.claims', json_build_object('sub', v_order.professional_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    update public.professional_profiles set completed_orders_count = 999 where user_id = v_order.professional_id;
    if found then raise exception 'profissional alterou o contador'; end if;
  exception when insufficient_privilege then null;
  end;
  reset role;
end;
$$;

select 'ok' as resultado;
rollback;
