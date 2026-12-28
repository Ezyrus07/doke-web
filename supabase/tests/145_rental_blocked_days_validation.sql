-- Dias bloqueados pelo dono: quem pode marcar, e nenhum pedido passa por cima. Termina em rollback.
begin;
do $$
declare
  v_owner uuid; v_ana uuid; v_item uuid; v_id uuid; v_count integer;
  v_day date := (now() at time zone 'America/Sao_Paulo')::date + 10;
begin
  select id into strict v_owner from public.users u where u.status = 'active' and not private.is_suspended(u.id)
    and u.role not in ('admin', 'moderator', 'support') order by id limit 1;
  select id into strict v_ana from public.users u where u.status = 'active' and not private.is_suspended(u.id)
    and u.role not in ('admin', 'moderator', 'support') and id <> v_owner order by id limit 1;
  insert into public.products (seller_id, category_id, name, description, city, state, mode, rental_day_cents, rental_deposit_cents)
  values (v_owner, 'ferramentas', 'Item com dias fechados', 'Item usado só neste teste.', 'Salvador', 'BA', 'rent', 3500, 0)
  returning id into v_item;
  update public.products set review_status = 'approved' where id = v_item;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  begin
    perform public.set_rental_blocked(v_item, v_day, true);
    raise exception 'Outra pessoa bloqueou um dia.';
  exception when insufficient_privilege then null; end;
  v_id := public.request_rental(v_item, v_day + 5, v_day + 7);

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  begin
    insert into public.rental_blocked_days (product_id, day) values (v_item, v_day);
    raise exception 'Gravou direto na tabela.';
  exception when insufficient_privilege then null; end;
  perform public.set_rental_blocked(v_item, v_day, true);
  perform public.set_rental_blocked(v_item, v_day + 6, true);
  begin
    perform public.decide_rental(v_id, true);
    raise exception 'Aceitou por cima de um dia bloqueado.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_BUSY' then raise; end if; end;
  perform public.set_rental_blocked(v_item, v_day + 6, false);
  perform public.decide_rental(v_id, true);
  begin
    perform public.set_rental_blocked(v_item, v_day + 6, true);
    raise exception 'Bloqueou um dia já alugado.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_BUSY' then raise; end if; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.rental_blocked_days where product_id = v_item;
  if v_count <> 0 then raise exception 'Outra pessoa viu os dias marcados.'; end if;
  select count(*) into v_count from public.rental_busy_dates(v_item);
  if v_count <> 2 then raise exception 'Bloqueio e aluguel não aparecem como ocupados: %', v_count; end if;
  begin
    perform public.request_rental(v_item, v_day - 1, v_day + 1);
    raise exception 'Pediu por cima de um dia bloqueado.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_BUSY' then raise; end if; end;
end $$;
select 'ok' as resultado;
rollback;
