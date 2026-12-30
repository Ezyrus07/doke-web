-- CPF: validação, permissões e gatilhos. Roda depois da migração 20261230290000; não grava nada.
begin;
do $$
begin
  if not private.cpf_is_valid('52998224725') or not private.cpf_is_valid('11144477735') then
    raise exception 'CPF válido recusado';
  end if;
  if private.cpf_is_valid('52998224724') or private.cpf_is_valid('11111111111') or private.cpf_is_valid('123') then
    raise exception 'CPF inválido aceito';
  end if;
  if has_table_privilege('authenticated', 'private.account_cpfs', 'select')
     or has_table_privilege('authenticated', 'private.cpf_secret', 'select') then
    raise exception 'tabela do CPF exposta';
  end if;
  if has_function_privilege('anon', 'public.save_cpf(text)', 'execute')
     or has_function_privilege('anon', 'public.my_cpf()', 'execute')
     or not has_function_privilege('authenticated', 'public.save_cpf(text)', 'execute')
     or has_function_privilege('authenticated', 'private.has_cpf(uuid)', 'execute') then
    raise exception 'permissões das funções do CPF erradas';
  end if;
  if (select count(*) from pg_trigger where tgname in
      ('require_cpf_to_buy', 'require_cpf_to_rent', 'require_cpf_to_approve', 'require_cpf_to_pay', 'release_cpf_on_account_deletion')) <> 5 then
    raise exception 'gatilho do CPF faltando';
  end if;
  begin
    perform public.save_cpf('52998224725');
    raise exception 'visitante salvou CPF';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
