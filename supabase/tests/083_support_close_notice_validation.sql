-- Encerrar chamado: avisa o dono, e quem não é da equipe não encerra. Termina em rollback.
begin;
do $t$
declare owner_u uuid; staff_u uuid; t uuid; blocked boolean := false;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into staff_u from public.users u where u.status = 'active' and u.role in ('admin', 'moderator', 'support') order by u.id limit 1;
  if owner_u is null or staff_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.support_tickets where user_id = owner_u;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  t := public.open_support_ticket('account', 'Assunto', 'Descrição');
  begin perform public.close_support_ticket(t); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'usuario comum encerrou'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', staff_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', staff_u::text, true);
  perform public.close_support_ticket(t);
  reset role;
  if (select count(*) from public.notifications n where n.user_id = owner_u and n.title = 'Chamado encerrado'
        and n.target_url = 'ajuda.html?chamado=' || t) <> 1 then raise exception 'sem aviso de encerramento'; end if;
end $t$;
rollback;
