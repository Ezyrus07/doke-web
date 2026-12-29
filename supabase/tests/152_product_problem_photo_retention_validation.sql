-- A foto do problema de um produto é prova: não sai junto com a conta excluída. Termina em rollback.
begin;
do $$
declare v_buyer uuid; v_seller uuid; v_photo uuid := gen_random_uuid(); v_path text;
begin
  select id into strict v_buyer from public.users where status = 'active' and role not in ('admin', 'moderator', 'support') order by id limit 1;
  select id into strict v_seller from public.users where status = 'active' and id <> v_buyer order by id limit 1;
  v_path := v_buyer::text || '/' || v_photo::text;
  insert into storage.objects (bucket_id, name) values ('product-problem-media', v_path);
  insert into public.product_orders (buyer_id, seller_id, method, status, items_cents, shipping_cents, paid_at, problem_photo)
    values (v_buyer, v_seller, 'pickup', 'paid', 900, 0, now(), v_photo);
  update public.users set status = 'deleted' where id = v_buyer;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  if private.is_closed_account_file('product-problem-media', v_path) then
    raise exception 'Conta excluída apaga a prova do problema.'; end if;
  if not private.is_closed_account_file('product-problem-media', v_buyer::text || '/' || gen_random_uuid()) then
    raise exception 'Foto solta ficou presa.'; end if;
end $$;
select 'ok' as resultado;
rollback;
