-- Perguntas do perfil: sucesso, erro e quem não tem permissão. Termina em rollback (nada fica no banco).
begin;
do $t$
declare pro uuid; asker uuid; other uuid; q uuid; blocked boolean;
begin
  select u.id into pro from public.users u where u.status = 'active' and u.role = 'professional' order by u.id limit 1;
  select u.id into asker from public.users u where u.status = 'active' and u.id <> pro order by (u.role = 'client') desc, u.id limit 1;
  select u.id into other from public.users u where u.status = 'active' and u.id not in (pro, asker) order by u.id limit 1;
  if pro is null or asker is null or other is null then raise exception 'faltam contas para o teste'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', asker, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', asker::text, true);
  set local role authenticated;
  q := public.ask_profile_question(pro, '  Atende no sábado?  ');
  if not exists (select 1 from public.list_profile_questions(pro) x where x.id = q and x.mine and x.answer is null) then raise exception 'quem perguntou nao ve'; end if;
  blocked := false;
  begin perform public.ask_profile_question(pro, 'a'); exception when check_violation then blocked := true; end;
  if not blocked then raise exception 'aceitou pergunta curta'; end if;
  blocked := false;
  begin perform public.answer_profile_question(q, 'eu respondo'); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'quem perguntou respondeu'; end if;
  perform public.ask_profile_question(pro, 'Segunda pergunta');
  perform public.ask_profile_question(pro, 'Terceira pergunta');
  blocked := false;
  begin perform public.ask_profile_question(pro, 'Quarta pergunta'); exception when program_limit_exceeded then blocked := true; end;
  if not blocked then raise exception 'passou do limite'; end if;
  blocked := false;
  begin perform 1 from public.profile_questions; exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'tabela aberta para leitura direta'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', other, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', other::text, true);
  if exists (select 1 from public.list_profile_questions(pro) x where x.id = q) then raise exception 'terceiro ve pergunta sem resposta'; end if;
  blocked := false;
  begin perform public.remove_profile_question(q); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'terceiro apagou'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', pro, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pro::text, true);
  blocked := false;
  begin perform public.ask_profile_question(pro, 'para mim mesmo'); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'perguntou a si mesmo'; end if;
  perform public.answer_profile_question(q, 'Atendo, sim.');
  perform public.answer_profile_question(q, 'Atendo até 13h.');

  reset role;
  if (select count(*) from public.notifications n where n.user_id = asker and n.type = 'profile_answer' and n.actor_id = pro and n.created_at = now()) <> 1 then
    raise exception 'aviso de resposta errado'; end if;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  if (select count(*) from public.list_profile_questions(pro) x where x.answer is not null and x.id = q) <> 1 then raise exception 'visitante nao ve a respondida'; end if;
  if exists (select 1 from public.list_profile_questions(pro) x where x.answer is null) then raise exception 'visitante ve sem resposta'; end if;
  blocked := false;
  begin perform public.ask_profile_question(pro, 'sem conta'); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'visitante perguntou'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', asker, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', asker::text, true);
  set local role authenticated;
  blocked := false;
  begin perform public.remove_profile_question(q); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'quem perguntou apagou respondida'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', pro, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pro::text, true);
  perform public.remove_profile_question(q);
  if exists (select 1 from public.list_profile_questions(pro) x where x.id = q) then raise exception 'apagada continua'; end if;
  reset role;
end $t$;
rollback;
select 'ok' as resultado;
