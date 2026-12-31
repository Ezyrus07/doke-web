-- Outros endereços: cada um só o seu, no máximo cinco, e usar um troca com o que estava em uso. Termina em rollback.
begin;
do $$
declare v_me uuid; v_other uuid; v_saved uuid; n int; v_street text;
begin
  select id into v_me from public.users where status = 'active' order by id limit 1;
  select id into v_other from public.users where status = 'active' and id <> v_me order by id limit 1;
  if v_other is null then raise exception 'precisa de duas contas ativas'; end if;
  delete from public.saved_addresses where user_id in (v_me, v_other);
  delete from public.delivery_addresses where user_id in (v_me, v_other);

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_me, 'role', 'authenticated')::text, true);
  insert into public.delivery_addresses (recipient, postal_code, street, number, district, city, state)
  values ('Pessoa Teste', '41810000', 'Rua Em Uso', '1', 'Pituba', 'Salvador', 'BA');
  insert into public.saved_addresses (recipient, postal_code, street, number, district, city, state)
  values ('Pessoa Teste', '41830260', 'Rua Guardada', '2', 'Pituba', 'Salvador', 'BA') returning id into v_saved;

  perform public.use_saved_address(v_saved);
  select street into v_street from public.delivery_addresses where user_id = v_me;
  if v_street <> 'Rua Guardada' then raise exception 'não trocou o endereço em uso'; end if;
  select street into v_street from public.saved_addresses where id = v_saved;
  if v_street <> 'Rua Em Uso' then raise exception 'o antigo se perdeu'; end if;

  for i in 1..4 loop
    insert into public.saved_addresses (recipient, postal_code, street, number, district, city, state)
    values ('Pessoa Teste', '41810000', 'Rua Extra', i::text, 'Pituba', 'Salvador', 'BA');
  end loop;
  begin
    insert into public.saved_addresses (recipient, postal_code, street, number, district, city, state)
    values ('Pessoa Teste', '41810000', 'Rua Demais', '9', 'Pituba', 'Salvador', 'BA');
    raise exception 'passou do limite de cinco';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  select count(*) into n from public.saved_addresses; if n <> 0 then raise exception 'endereço alheio visível'; end if;
  delete from public.saved_addresses where id = v_saved; get diagnostics n = row_count; if n <> 0 then raise exception 'apagou endereço alheio'; end if;
  begin
    perform public.use_saved_address(v_saved);
    raise exception 'usou o endereço de outra pessoa';
  exception when no_data_found then null; end;
  begin
    insert into public.saved_addresses (user_id, recipient, postal_code, street, number, district, city, state)
    values (v_me, 'Intruso', '41810000', 'Rua X', '1', 'Pituba', 'Salvador', 'BA');
    raise exception 'gravou na conta alheia';
  exception when insufficient_privilege then null; end;

  set local role anon;
  begin
    select count(*) into n from public.saved_addresses;
    raise exception 'visitante leu endereços';
  exception when insufficient_privilege then null; end;
  begin
    perform public.use_saved_address(v_saved);
    raise exception 'visitante trocou endereço';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'saved addresses: PASS';
end $$;
rollback;
