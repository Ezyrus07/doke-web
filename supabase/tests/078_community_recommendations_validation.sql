-- Indicados: sucesso, erro e quem não pode. Termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; out_u uuid; pro uuid; svc uuid; com uuid; ord uuid; blocked boolean; n bigint;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role = 'client' order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  -- O pedido precisa de um serviço publicado e aprovado.
  select s.id, s.professional_id into svc, pro from public.services s
    join public.users u on u.id = s.professional_id and u.status = 'active'
    join public.user_profiles p on p.user_id = u.id
    join public.service_versions v on v.id = s.approved_version_id and v.review_status = 'approved'
   where s.status = 'published' and s.moderation_status in ('published', 'changes_pending_review', 'changes_required')
     and s.professional_id not in (owner_u, out_u)
   order by s.id limit 1;
  if owner_u is null or out_u is null or pro is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;
  insert into public.orders (client_id, service_id, title, status) values (owner_u, svc, 'Teste indicados', 'completed') returning id into ord;
  insert into public.reviews (order_id, reviewer_id, reviewed_user_id, rating) values (ord, owner_u, pro, 5);

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  com := public.create_community('Condominio teste', null, 'private', 'condominios', null, null);
  perform public.recommend_to_neighbors(ord, com);
  perform public.recommend_to_neighbors(ord, com);
  select neighbors into n from public.list_community_recommendations(com) where professional_id = pro and by_me;
  if n is distinct from 1 then raise exception 'indicacao nao apareceu'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  if exists (select 1 from public.list_community_recommendations(com)) then raise exception 'quem nao e membro leu'; end if;
  blocked := false;
  begin perform public.recommend_to_neighbors(ord, com);
  exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'indicou pedido alheio'; end if;
  perform public.remove_my_recommendation(com, pro);

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  if not exists (select 1 from public.list_community_recommendations(com)) then raise exception 'outra pessoa retirou'; end if;
  perform public.remove_my_recommendation(com, pro);
  if exists (select 1 from public.list_community_recommendations(com)) then raise exception 'nao retirou'; end if;
  reset role;
end $t$;
rollback;
