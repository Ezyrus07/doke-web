-- Chamados: sucesso, erro e quem não tem permissão. Termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; out_u uuid; staff_u uuid; t uuid; j jsonb; blocked boolean; i int;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into staff_u from public.users u where u.status = 'active' and u.role in ('admin', 'moderator', 'support') order by u.id limit 1;
  if out_u is null or staff_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.support_tickets where user_id in (owner_u, out_u);

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  t := public.open_support_ticket('account', ' Assunto ', 'Descrição');
  j := public.get_support_ticket(t);
  if j->>'subject' <> 'Assunto' or j->>'status' <> 'open' or jsonb_array_length(j->'messages') <> 1 then raise exception 'chamado errado'; end if;
  if (select count(*) from public.list_my_support_tickets()) <> 1 then raise exception 'lista errada'; end if;

  blocked := false;
  begin perform public.open_support_ticket('account', '  ', 'x'); exception when check_violation then blocked := true; end;
  if not blocked then raise exception 'aceitou assunto vazio'; end if;
  blocked := false;
  begin perform public.list_support_ticket_queue(); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'usuario comum viu a fila'; end if;
  blocked := false;
  begin perform public.close_support_ticket(t); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'usuario comum encerrou'; end if;
  blocked := false;
  begin perform 1 from public.support_tickets; exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'tabela aberta para leitura direta'; end if;
  for i in 1..4 loop perform public.open_support_ticket('other', 'n' || i, 'x'); end loop;
  blocked := false;
  begin perform public.open_support_ticket('other', 'sexto', 'x'); exception when program_limit_exceeded then blocked := true; end;
  if not blocked then raise exception 'passou do limite de 5'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  blocked := false;
  begin perform public.get_support_ticket(t); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'outra pessoa leu o chamado'; end if;
  blocked := false;
  begin perform public.reply_support_ticket(t, 'x'); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'outra pessoa respondeu'; end if;
  if (select count(*) from public.list_my_support_tickets()) <> 0 then raise exception 'lista vazou'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', staff_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', staff_u::text, true);
  if not exists (select 1 from public.list_support_ticket_queue() q where q.id = t) then raise exception 'fila sem o chamado'; end if;
  perform public.reply_support_ticket(t, 'Resposta');
  reset role;
  if (select status from public.support_tickets where id = t) <> 'answered' then raise exception 'situacao errada'; end if;
  if not exists (select 1 from public.notifications where user_id = owner_u and target_url = 'ajuda.html?chamado=' || t) then raise exception 'sem aviso'; end if;
  set local role authenticated;
  perform public.close_support_ticket(t);

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  blocked := false;
  begin perform public.reply_support_ticket(t, 'x'); exception when object_not_in_prerequisite_state then blocked := true; end;
  if not blocked then raise exception 'respondeu chamado encerrado'; end if;
  reset role;
end $t$;
rollback;
