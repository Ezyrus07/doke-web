-- "Aparecer na busca": ligado aparece, desligado some, ligado de novo volta. Termina em rollback.
begin;
do $t$
declare pro uuid; total int;
begin
  select (i ->> 'professionalId')::uuid into pro
    from jsonb_array_elements(public.search_public_services_v1('{"pageSize": 24}') -> 'items') i limit 1;
  if pro is null then raise exception 'sem anuncio publicado para o teste'; end if;

  update public.users set settings = coalesce(settings, '{}') || '{"privacy": {"searchable": false}}' where id = pro;
  select count(*) into total from jsonb_array_elements(public.search_public_services_v1('{"pageSize": 24}') -> 'items') i
   where (i ->> 'professionalId')::uuid = pro;
  if total <> 0 then raise exception 'v1 ainda mostra'; end if;
  select count(*) into total from jsonb_array_elements(public.search_public_services_v2('{"pageSize": 24}') -> 'items') i
   where (i ->> 'professionalId')::uuid = pro;
  if total <> 0 then raise exception 'v2 ainda mostra'; end if;

  update public.users set settings = settings || '{"privacy": {"searchable": true}}' where id = pro;
  select count(*) into total from jsonb_array_elements(public.search_public_services_v2('{"pageSize": 24}') -> 'items') i
   where (i ->> 'professionalId')::uuid = pro;
  if total = 0 then raise exception 'nao voltou'; end if;

  if has_function_privilege('authenticated', 'private.is_searchable(uuid)', 'execute') then
    raise exception 'preferencia de outra pessoa exposta';
  end if;
end $t$;
rollback;
