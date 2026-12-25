-- Desativar, reativar e excluir a própria conta. Tudo é desfeito no fim.
begin;

do $$
declare
  v_me uuid := gen_random_uuid();
  v_email text := 'closure-' || replace(gen_random_uuid()::text, '-', '') || '@conta.invalid';
  v_result jsonb;
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, last_sign_in_at)
  values ('00000000-0000-0000-0000-000000000000', v_me, 'authenticated', 'authenticated', v_email, 'x', '{}', '{"name":"Teste Exclusao"}', now(), now(), now() - interval '1 hour');
  perform private.materialize_auth_account(v_me);
  update public.users set onboarding_status = 'completed' where id = v_me;
  update public.user_profiles set city = 'Recife', bio = 'oi' where user_id = v_me;

  -- Sem sessão.
  perform set_config('request.jwt.claims', '', true);
  begin perform public.deactivate_my_account(); raise exception 'anonimo desativou';
  exception when sqlstate '28000' then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_me, 'role', 'authenticated')::text, true);

  v_result := public.get_account_closure_state();
  assert v_result ->> 'status' = 'active' and v_result -> 'deleteBlockers' = '[]'::jsonb, 'estado inicial: ' || v_result;

  perform public.deactivate_my_account();
  assert (select status from public.users where id = v_me) = 'deactivated', 'nao desativou';
  assert (public.reactivate_my_account() ->> 'reactivated')::boolean, 'nao reativou';
  assert (select status from public.users where id = v_me) = 'active', 'nao voltou a ativa';

  -- Suspensão da equipe não sai pelo reativar nem pelo excluir.
  update public.users set status = 'suspended' where id = v_me;
  assert not (public.reactivate_my_account() ->> 'reactivated')::boolean, 'reativou conta suspensa';
  begin perform public.delete_my_account('excluir minha conta'); raise exception 'suspensa excluiu';
  exception when insufficient_privilege then null; end;
  update public.users set status = 'active' where id = v_me;

  begin perform public.delete_my_account('excluir'); raise exception 'frase errada aceita';
  exception when sqlstate '22023' then null; end;
  begin perform public.delete_my_account('excluir minha conta'); raise exception 'sem senha recente';
  exception when insufficient_privilege then
    assert sqlerrm = 'DOKE_ACCOUNT_PASSWORD_REQUIRED', sqlerrm; end;
  update auth.users set last_sign_in_at = now() where id = v_me;

  insert into public.wallets (user_id, balance_cents) values (v_me, 100)
  on conflict (user_id) do update set balance_cents = 100;
  begin perform public.delete_my_account('excluir minha conta'); raise exception 'excluiu com saldo';
  exception when raise_exception then
    assert sqlerrm = 'DOKE_ACCOUNT_HAS_OPEN_ITEMS', sqlerrm; end;
  update public.wallets set balance_cents = 0 where user_id = v_me;

  perform public.delete_my_account(' Excluir minha conta ');
  assert (select status = 'deleted' and email is null from public.users where id = v_me), 'conta nao marcada';
  assert (select display_name = 'Conta excluída' and city is null and bio is null and username like 'conta\_%'
    from public.user_profiles where user_id = v_me), 'perfil com dado pessoal';
  assert (select email <> v_email and encrypted_password = '' and banned_until is not null from auth.users where id = v_me), 'acesso aberto';
  begin perform public.delete_my_account('excluir minha conta'); raise exception 'excluiu duas vezes';
  exception when insufficient_privilege then null; end;

  assert not has_function_privilege('anon', 'public.delete_my_account(text)', 'execute'), 'anon pode excluir';
  assert not has_function_privilege('authenticated', 'private.account_closure_blockers(uuid,boolean)', 'execute'), 'consulta de terceiros';
end;
$$;

select 'PASS 105 account closure' as result;
rollback;
