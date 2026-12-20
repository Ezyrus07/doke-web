-- Troca do @: correção inicial, limite mensal, reserva do antigo, sem sessão. Termina em rollback.
begin;
do $t$
declare a uuid; b uuid; original text; denied boolean;
begin
  select user_id, username into a, original from public.user_profiles order by created_at limit 1;
  select user_id into b from public.user_profiles where user_id <> a order by created_at limit 1;
  if a is null or b is null then raise exception 'precisa de duas contas'; end if;
  delete from private.username_changes where user_id in (a, b);
  update public.user_profiles set created_at = now() where user_id = a;
  update public.user_profiles set created_at = now() - interval '10 days' where user_id = b;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  update public.user_profiles set username = 'teste084_um' where user_id = a;   -- correção livre
  update public.user_profiles set username = 'teste084_dois' where user_id = a; -- troca do mês
  denied := false;
  begin update public.user_profiles set username = 'teste084_tres' where user_id = a;
  exception when others then denied := sqlerrm = 'DOKE_PROFILE_USERNAME_CHANGE_TOO_SOON'; end;
  if not denied then raise exception 'deixou trocar antes de um mes'; end if;
  if public.get_username_change_status() ->> 'nextChangeAt' is null then raise exception 'sem data'; end if;
  update public.user_profiles set bio = 'mesmo @', username = 'teste084_dois' where user_id = a;

  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  if (select available from public.check_username_availability(original)) then raise exception 'reserva invisivel'; end if;
  denied := false;
  begin update public.user_profiles set username = original where user_id = b;
  exception when others then denied := sqlerrm = 'DOKE_PROFILE_USERNAME_TAKEN'; end;
  if not denied then raise exception 'pegou @ reservado'; end if;

  update private.username_changes set changed_at = now() - interval '91 days' where user_id = a;
  update public.user_profiles set username = original where user_id = b;          -- reserva vencida

  if has_function_privilege('anon', 'public.get_username_change_status()', 'execute') then raise exception 'anon ve status'; end if;
  if has_table_privilege('authenticated', 'private.username_changes', 'select') then raise exception 'historico exposto'; end if;
end $t$;
rollback;
