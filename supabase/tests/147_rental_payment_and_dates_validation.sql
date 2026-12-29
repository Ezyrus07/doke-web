-- Aluguel: pagar em teste no prazo de 24h e mudar a data antes de pagar. Termina em rollback.
begin;
do $$
declare
  v_owner uuid; v_ana uuid; v_bia uuid; v_item uuid; v_id uuid; v_row public.rental_requests; v_count integer;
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
  v_id := public.request_rental(v_item, v_day, v_day + 1);
  begin
    perform public.pay_rental_test(v_id, 18500, 'pix');
    raise exception 'Pagou antes do aceite.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.decide_rental(v_id, true);
  select * into v_row from public.rental_requests where id = v_id;
  if v_row.pay_by is null or v_row.pay_by < now() + interval '23 hours' or v_row.pay_by > now() + interval '25 hours' then
    raise exception 'Aceite sem prazo de 24 horas.'; end if;
  begin
    perform public.pay_rental_test(v_id, 18500, 'pix');
    raise exception 'O dono pagou o próprio aluguel.';
  exception when insufficient_privilege then null; end;
  begin
    perform public.ask_rental_change(v_id, v_day + 3, v_day + 5);
    raise exception 'O dono mudou a data.';
  exception when insufficient_privilege then null; end;

  -- Quem aluga pede outra data; nada muda até o dono aceitar.
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  perform public.ask_rental_change(v_id, v_day + 3, v_day + 5);
  select * into v_row from public.rental_requests where id = v_id;
  if v_row.starts_on <> v_day or v_row.new_starts_on <> v_day + 3 or v_row.new_rent_cents <> 7000 then
    raise exception 'Proposta errada.'; end if;
  begin
    perform public.ask_rental_change(v_id, v_day + 4, v_day + 5);
    raise exception 'Abriu duas propostas.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGE_PENDING' then raise; end if; end;
  begin
    perform public.decide_rental_change(v_id, true, v_day + 3, v_day + 5);
    raise exception 'Quem pediu aceitou a própria mudança.';
  exception when insufficient_privilege then null; end;
  begin
    update public.rental_requests set paid_at = now() where id = v_id;
    raise exception 'Marcou pago direto na tabela.';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_bia, 'role', 'authenticated')::text, true);
  begin
    perform public.decide_rental_change(v_id, false, v_day + 3, v_day + 5);
    raise exception 'Outra pessoa respondeu.';
  exception when insufficient_privilege then null; end;
  begin
    perform public.pay_rental_test(v_id, 18500, 'pix');
    raise exception 'Outra pessoa pagou.';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  begin
    perform public.decide_rental_change(v_id, true, v_day + 6, v_day + 8);
    raise exception 'Aceitou datas que não viu.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;
  -- Resposta vazia não vale como "aceito".
  begin
    perform public.decide_rental_change(v_id, null, v_day + 3, v_day + 5);
    raise exception 'Resposta vazia aceitou a mudança.';
  exception when invalid_parameter_value then null; end;
  perform public.decide_rental_change(v_id, true, v_day + 3, v_day + 5);
  select * into v_row from public.rental_requests where id = v_id;
  if v_row.starts_on <> v_day + 3 or v_row.ends_on <> v_day + 5 or v_row.rent_cents <> 7000
     or v_row.new_starts_on is not null or v_row.status <> 'accepted' then raise exception 'Mudança não entrou.'; end if;

  -- Recusar deixa a data como estava.
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  perform public.ask_rental_change(v_id, v_day + 7, v_day + 8);
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.decide_rental_change(v_id, false, v_day + 7, v_day + 8);
  select * into v_row from public.rental_requests where id = v_id;
  if v_row.starts_on <> v_day + 3 or v_row.new_starts_on is not null then raise exception 'Recusa mudou a data.'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  begin
    perform public.pay_rental_test(v_id, 100, 'pix');
    raise exception 'Pagou valor errado.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;
  begin
    perform public.pay_rental_test(v_id, 22000, 'dinheiro');
    raise exception 'Aceitou forma desconhecida.';
  exception when invalid_parameter_value then null; end;
  -- Conta suspensa não paga: ficaria com os dias presos.
  reset role;
  insert into public.seller_suspensions (user_id) values (v_ana);
  set local role authenticated;
  begin
    perform public.pay_rental_test(v_id, 22000, 'pix');
    raise exception 'Conta suspensa pagou.';
  exception when insufficient_privilege then null; end;
  reset role;
  delete from public.seller_suspensions where user_id = v_ana and lifted_at is null;
  set local role authenticated;
  perform public.pay_rental_test(v_id, 22000, 'pix');
  perform public.pay_rental_test(v_id, 22000, 'pix');
  select * into v_row from public.rental_requests where id = v_id;
  if v_row.paid_at is null or v_row.payment_method <> 'sandbox_pix' then raise exception 'Não ficou pago.'; end if;
  begin
    perform public.ask_rental_change(v_id, v_day + 7, v_day + 8);
    raise exception 'Mudou a data depois de pago.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;
  begin
    perform public.cancel_rental(v_id);
    raise exception 'Cancelou aluguel pago sem devolver o valor.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_PAID' then raise; end if; end;
  select count(*) into v_count from public.rental_busy_dates(v_item);
  if v_count <> 1 then raise exception 'Aluguel pago não ocupa os dias.'; end if;

  -- Sem pagamento no prazo, o aluguel cai e os dias voltam.
  v_id := public.request_rental(v_item, v_day + 20, v_day + 21);
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.decide_rental(v_id, true);
  reset role;
  update public.rental_requests set pay_by = now() - interval '1 minute' where id = v_id;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  begin
    perform public.pay_rental_test(v_id, 18500, 'pix');
    raise exception 'Pagou fora do prazo.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_EXPIRED' then raise; end if; end;
  select count(*) into v_count from public.rental_busy_dates(v_item);
  if v_count <> 1 then raise exception 'O prazo vencido ainda ocupa os dias.'; end if;
  select * into v_row from public.rental_requests where id = v_id;
  if v_row.status <> 'cancelled' then raise exception 'Não cancelou o aluguel vencido.'; end if;
  perform public.sync_rentals();
  select count(*) into v_count from public.notifications where user_id = v_ana and title = 'Aluguel cancelado por falta de pagamento';
  if v_count <> 1 then raise exception 'Aviso de prazo vencido errado: %', v_count; end if;

  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin
    perform public.sync_rentals();
    raise exception 'Visitante chamou a atualização.';
  exception when insufficient_privilege then null; end;
  begin
    perform public.pay_rental_test(v_id, 18500, 'pix');
    raise exception 'Visitante pagou.';
  exception when insufficient_privilege then null; end;
end $$;
select 'ok' as resultado;
rollback;
