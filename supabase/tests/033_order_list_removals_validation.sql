-- Conferência, só leitura, depois de aplicar 20261213120000_order_list_removals.sql.
select
  (select relrowsecurity from pg_class where oid = 'public.order_list_removals'::regclass) as rls_ligado,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'order_list_removals') as politicas_2,
  has_table_privilege('anon', 'public.order_list_removals', 'select') as anonimo_le_false,
  has_table_privilege('authenticated', 'public.order_list_removals', 'update') as usuario_altera_false,
  has_table_privilege('authenticated', 'public.order_list_removals', 'delete') as usuario_apaga_false;
