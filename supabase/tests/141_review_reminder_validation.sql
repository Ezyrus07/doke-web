-- Lembrete de avaliação: nasce na aprovação e no recebimento, uma vez, e some de não lidos. Termina em rollback.
begin;
do $$
declare v_order uuid; v_client uuid; v_pro uuid; v_p public.product_orders; v_product uuid; n int; k text;
begin
  select o.id, o.client_id, o.professional_id into v_order, v_client, v_pro
    from public.orders o join public.order_completions c on c.order_id = o.id limit 1;
  select * into v_p from public.product_orders limit 1;
  if v_order is null or v_p.id is null then raise exception 'faltam pedidos de teste'; end if;
  select product_id into v_product from public.product_order_items where order_id = v_p.id and product_id is not null limit 1;
  k := 'review_reminder:' || v_order;

  delete from public.reviews where order_id = v_order;
  delete from public.notifications where event_key in (k, 'review_reminder:produto:' || v_p.id);
  update public.order_completions set status = 'requested' where order_id = v_order;
  update public.order_completions set status = 'approved' where order_id = v_order;
  update public.order_completions set status = 'requested' where order_id = v_order;
  update public.order_completions set status = 'approved' where order_id = v_order;
  select count(*) into n from public.notifications where event_key = k and user_id = v_client and read_at is null;
  if n <> 1 then raise exception 'serviço: esperava um lembrete, veio %', n; end if;
  if exists (select 1 from public.notifications where event_key = k and user_id <> v_client) then
    raise exception 'serviço: lembrete foi para outra pessoa'; end if;
  insert into public.reviews (order_id, reviewer_id, reviewed_user_id, rating) values (v_order, v_client, v_pro, 5);
  if exists (select 1 from public.notifications where event_key = k and read_at is null) then
    raise exception 'serviço: continuou não lido depois de avaliar'; end if;

  k := 'review_reminder:produto:' || v_p.id;
  delete from public.product_reviews where order_id = v_p.id;
  update public.product_orders set received_at = null where id = v_p.id;
  update public.product_orders set received_at = now() where id = v_p.id;
  select count(*) into n from public.notifications where event_key = k and user_id = v_p.buyer_id and read_at is null;
  if n <> 1 then raise exception 'produto: esperava um lembrete, veio %', n; end if;
  insert into public.product_reviews (order_id, product_id, reviewer_id, rating) values (v_p.id, v_product, v_p.buyer_id, 4);
  if exists (select 1 from public.notifications where event_key = k and read_at is null) then
    raise exception 'produto: continuou não lido depois de avaliar'; end if;

  if has_function_privilege('authenticated', 'private.review_reminder()', 'execute') then
    raise exception 'função de gatilho liberada'; end if;
end $$;
select 'OK' as resultado;
rollback;
