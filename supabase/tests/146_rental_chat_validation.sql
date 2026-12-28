-- Conversa do aluguel: só depois do aceite, só para os dois, uma por pedido. Termina em rollback.
begin;
do $$
declare
  v_owner uuid; v_ana uuid; v_bia uuid; v_item uuid; v_first uuid; v_chat uuid; v_count integer;
  v_day date := (now() at time zone 'America/Sao_Paulo')::date + 10;
begin
  select id into strict v_owner from public.users u where u.status = 'active' and not private.is_suspended(u.id)
    and u.role not in ('admin', 'moderator', 'support') order by id limit 1;
  select id into strict v_ana from public.users u where u.status = 'active' and not private.is_suspended(u.id)
    and u.role not in ('admin', 'moderator', 'support') and id <> v_owner order by id limit 1;
  select id into strict v_bia from public.users u where u.status = 'active' and not private.is_suspended(u.id)
    and u.role not in ('admin', 'moderator', 'support') and id not in (v_owner, v_ana) order by id limit 1;

  insert into public.products (seller_id, category_id, name, description, city, state, mode, rental_day_cents, rental_deposit_cents)
  values (v_owner, 'ferramentas', 'Furadeira do teste', 'Item usado só neste teste.', 'Salvador', 'BA', 'rent', 3500, 15000)
  returning id into v_item;
  update public.products set review_status = 'approved' where id = v_item;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  v_first := public.request_rental(v_item, v_day, v_day + 2);
  begin
    perform public.open_rental_conversation(v_first);
    raise exception 'Abriu conversa antes do aceite.';
  exception when raise_exception then if sqlerrm <> 'DOKE_CHAT_NOT_AVAILABLE' then raise; end if; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.decide_rental(v_first, true);
  v_chat := public.open_rental_conversation(v_first);
  insert into public.messages (conversation_id, sender_id, body) values (v_chat, v_owner, 'Pode retirar às 9h?');

  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  if public.open_rental_conversation(v_first) <> v_chat then raise exception 'Abriu outra conversa.'; end if;
  insert into public.messages (conversation_id, sender_id, body) values (v_chat, v_ana, 'Posso.');
  select count(*) into v_count from public.messages where conversation_id = v_chat;
  if v_count <> 2 then raise exception 'Quem aluga não leu a conversa.'; end if;
  begin
    update public.rental_requests set conversation_id = null where id = v_first;
    raise exception 'Mudou o vínculo direto na tabela.';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_bia, 'role', 'authenticated')::text, true);
  begin
    perform public.open_rental_conversation(v_first);
    raise exception 'Outra pessoa abriu a conversa.';
  exception when insufficient_privilege then null; end;
  select count(*) into v_count from public.messages where conversation_id = v_chat;
  if v_count <> 0 then raise exception 'Outra pessoa leu a conversa.'; end if;
end $$;
select 'ok' as resultado;
rollback;
