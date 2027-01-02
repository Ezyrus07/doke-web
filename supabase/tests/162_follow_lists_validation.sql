-- Listas de seguidores: visíveis por padrão, escondidas por quem desligar, dono vê tudo. Termina em rollback.
begin;
do $$
declare v_pro uuid; v_fan uuid; v_other uuid; r jsonb;
begin
  select p.user_id into v_pro from public.professional_profiles p join public.users u on u.id = p.user_id
   where p.setup_status = 'active' and u.status = 'active' order by p.user_id limit 1;
  select id into v_fan from public.users where status = 'active' and id <> v_pro order by id limit 1;
  select id into v_other from public.users where status = 'active' and id not in (v_pro, v_fan) order by id limit 1;
  if v_other is null then raise exception 'precisa de um profissional e mais duas contas ativas'; end if;
  delete from public.professional_follows where professional_id = v_pro or follower_id = v_fan;
  update public.users set settings = coalesce(settings, '{}'::jsonb) - 'privacy' where id in (v_pro, v_fan);
  insert into public.professional_follows (professional_id, follower_id) values (v_pro, v_fan);

  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  r := public.list_follows(v_pro, 'followers');
  if not (r ->> 'visible')::boolean or r -> 'people' -> 0 ->> 'user_id' <> v_fan::text then raise exception 'visitante não viu a lista aberta: %', r; end if;
  r := public.list_follows(v_fan, 'following');
  if r -> 'people' -> 0 ->> 'user_id' <> v_pro::text or not (r -> 'people' -> 0 ->> 'professional')::boolean then raise exception 'seguindo errado: %', r; end if;
  begin
    perform 1 from public.professional_follows;
    raise exception 'visitante leu a tabela';
  exception when insufficient_privilege then null; end;

  reset role;
  update public.users set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{privacy}', '{"followLists": false}') where id = v_fan;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  r := public.list_follows(v_fan, 'following');
  if (r ->> 'visible')::boolean or jsonb_array_length(r -> 'people') <> 0 then raise exception 'lista escondida apareceu: %', r; end if;
  r := public.list_follows(v_pro, 'followers');
  if jsonb_array_length(r -> 'people') <> 0 then raise exception 'quem escondeu apareceu na lista de outro: %', r; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_fan, 'role', 'authenticated')::text, true);
  r := public.list_follows(v_fan, 'following');
  if not (r ->> 'visible')::boolean or jsonb_array_length(r -> 'people') <> 1 then raise exception 'o dono não viu a própria lista: %', r; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_pro, 'role', 'authenticated')::text, true);
  r := public.list_follows(v_pro, 'followers');
  if jsonb_array_length(r -> 'people') <> 1 then raise exception 'o profissional não viu quem o segue: %', r; end if;

  begin
    perform public.list_follows(v_pro, 'outra');
    raise exception 'aceitou tipo inválido';
  exception when invalid_parameter_value then null; end;
  reset role;
  raise notice 'follow lists: PASS';
end $$;
rollback;
