-- Seguir: o próprio entra e sai; não dá para seguir em nome de outro, a si mesmo ou quem não é profissional.
begin;
do $t$
declare pro uuid; fan uuid; other uuid; n int; blocked int := 0;
begin
  select p.user_id into pro from public.professional_profiles p where p.setup_status = 'active' limit 1;
  select u.id into fan from public.users u where u.status = 'active' and u.id <> pro
    and not exists (select 1 from public.professional_profiles p where p.user_id = u.id) limit 1;
  select u.id into other from public.users u where u.id not in (pro, fan) limit 1;
  if pro is null or fan is null or other is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.professional_follows where follower_id = fan;
  perform set_config('request.jwt.claims', json_build_object('sub', fan, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', fan::text, true);
  set local role authenticated;

  insert into public.professional_follows(professional_id) values (pro);
  if (public.follow_counts(pro)->>'followers')::int < 1 then raise exception 'contagem errada'; end if;
  begin insert into public.professional_follows(professional_id) values (fan);
  exception when others then blocked := blocked + 1; end;
  begin insert into public.professional_follows(professional_id) values (other);
    if exists (select 1 from public.professional_follows where professional_id = other) then
      if not exists (select 1 from public.professional_profiles p where p.user_id = other and p.setup_status = 'active') then
        raise exception 'seguiu quem nao e profissional'; end if;
    end if;
  exception when insufficient_privilege then null; end;
  begin insert into public.professional_follows(professional_id, follower_id) values (pro, other);
  exception when insufficient_privilege then blocked := blocked + 1; end;
  if blocked <> 2 then raise exception 'insercao indevida aceita'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', pro, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pro::text, true);
  select count(*) into n from public.professional_follows where follower_id = fan;
  if n <> 0 then raise exception 'lista alheia visivel'; end if;
  delete from public.professional_follows where follower_id = fan;

  perform set_config('request.jwt.claims', json_build_object('sub', fan, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', fan::text, true);
  select count(*) into n from public.professional_follows where professional_id = pro;
  if n <> 1 then raise exception 'outra pessoa apagou o meu seguir'; end if;
  delete from public.professional_follows where professional_id = pro;
  reset role;

  set local role anon;
  begin perform 1 from public.professional_follows; raise exception 'visitante leu a tabela';
  exception when insufficient_privilege then null; end;
  perform public.follow_counts(pro);
  reset role;
end $t$;
rollback;
