-- Lembrete "Conte como foi": nasce quando o cliente aprova o serviço ou recebe o produto e
-- fica lido quando a avaliação entra. Só acrescenta funções e gatilhos; não apaga nada.
-- Permissões: as funções são de gatilho, sem execução liberada; o aviso vai só para quem comprou
-- e a regra de leitura de notifications continua a mesma.
begin;

create function private.review_reminder() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_order uuid; v_key text; v_url text;
begin
  if tg_table_name = 'order_completions' then
    select o.id, o.client_id into v_order, v_user from public.orders o where o.id = new.order_id;
    v_key := 'review_reminder:' || new.order_id;
    v_url := 'pedidos.html?avaliar=' || new.order_id;
    -- Quem já avaliou não recebe lembrete.
    if exists (select 1 from public.reviews r where r.order_id = new.order_id and r.reviewer_id = v_user) then return new; end if;
  else
    v_user := new.buyer_id;
    v_key := 'review_reminder:produto:' || new.id;
    v_url := 'produtos.html?ver=pedidos&aba=compras&avaliar_produto=' || new.id;
  end if;
  if v_user is null or exists (select 1 from public.notifications n where n.user_id = v_user and n.event_key = v_key) then
    return new;
  end if;
  insert into public.notifications (user_id, type, category, title, body, event_key, target_url, action_label, order_id)
  values (v_user, 'review_reminder', 'system', 'Conte como foi',
          case when v_order is null then 'Seu produto chegou. Sua nota ajuda outras pessoas a escolher.'
               else 'Serviço aprovado. Sua nota ajuda outras pessoas a escolher.' end,
          v_key, v_url, 'Avaliar', v_order);
  return new;
end $$;

create function private.review_reminder_done() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications set read_at = now()
   where user_id = new.reviewer_id and read_at is null
     and event_key = 'review_reminder:' || case when tg_table_name = 'reviews' then '' else 'produto:' end || new.order_id;
  return new;
end $$;

revoke all on function private.review_reminder() from public, anon, authenticated;
revoke all on function private.review_reminder_done() from public, anon, authenticated;

create trigger review_reminder_service after update of status on public.order_completions
  for each row when (new.status = 'approved' and old.status is distinct from 'approved')
  execute function private.review_reminder();
create trigger review_reminder_product after update of received_at on public.product_orders
  for each row when (new.received_at is not null and old.received_at is null)
  execute function private.review_reminder();
create trigger review_reminder_done after insert on public.reviews
  for each row execute function private.review_reminder_done();
create trigger review_reminder_done after insert on public.product_reviews
  for each row execute function private.review_reminder_done();

commit;
