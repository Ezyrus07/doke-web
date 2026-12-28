-- Fazer pedido segura os anúncios e confere o que gravou. Termina em rollback.
-- Uma conexão só não reproduz duas pessoas ao mesmo tempo: o comportamento normal é o teste 119.
begin;
do $$
declare v_def text := pg_get_functiondef('public.create_product_orders(integer, uuid[])'::regprocedure);
begin
  if v_def not like '%for share of v, p%' then raise exception 'sem trava nos anúncios'; end if;
  if v_def not like '%any (v_orders)%' then raise exception 'sem conferência do que foi gravado'; end if;
  if has_function_privilege('anon', 'public.create_product_orders(integer, uuid[])', 'execute')
     or not has_function_privilege('authenticated', 'public.create_product_orders(integer, uuid[])', 'execute') then
    raise exception 'permissão mudou';
  end if;
  raise notice 'product order checkout lock: PASS';
end $$;
rollback;
