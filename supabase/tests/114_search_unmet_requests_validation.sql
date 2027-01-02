-- Registro de busca sem resultado: sucesso, erro e quem não tem permissão. Tudo é desfeito.
begin;

do $$
declare
  v_a uuid; v_b uuid; v_n int;
begin
  select id into v_a from auth.users u where not exists (select 1 from public.users p where p.id = u.id and p.role in ('admin', 'moderator', 'support')) order by id limit 1;
  select id into v_b from auth.users u where u.id <> v_a and not exists (select 1 from public.users p where p.id = u.id and p.role in ('admin', 'moderator', 'support')) order by id limit 1;
  if v_a is null or v_b is null then raise exception 'preciso de duas contas comuns'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.search_unmet_requests (query, state, city) values ('teste 114', 'BA', 'Salvador');
  begin
    insert into public.search_unmet_requests (query, state, city) values ('Teste 114', 'BA', 'salvador');
    raise exception 'aceitou repetido';
  exception when unique_violation then null;
  end;
  begin
    insert into public.search_unmet_requests (query) values ('');
    raise exception 'aceitou vazio';
  exception when check_violation then null;
  end;
  begin
    insert into public.search_unmet_requests (user_id, query) values (v_b, 'em nome de outro');
    raise exception 'gravou em nome de outra pessoa';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.search_unmet_requests;
    raise exception 'apagou';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  select count(*) into v_n from public.search_unmet_requests where user_id = v_a;
  if v_n <> 0 then raise exception 'leu o pedido de outra pessoa'; end if;

  reset role;
  set local role anon;
  begin
    perform 1 from public.search_unmet_requests;
    raise exception 'visitante leu';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.search_unmet_requests (query) values ('visitante');
    raise exception 'visitante gravou';
  exception when insufficient_privilege then null;
  end;
  reset role;
end;
$$;

select 'ok' as resultado;
rollback;
