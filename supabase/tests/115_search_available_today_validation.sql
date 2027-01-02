-- Rodar depois da migration 20261227230000. Só leitura: compara a busca com os dias dos anúncios.
do $$
declare
  v_today text := lower(to_char(now() at time zone 'America/Bahia', 'FMDay'));
  v_now text := to_char(now() at time zone 'America/Bahia', 'HH24:MI');
  v_item jsonb;
begin
  for v_item in
    select value from jsonb_array_elements(public.search_public_services_v1('{"availableToday":true,"pageSize":20}'::jsonb) -> 'items')
  loop
    if not exists (
      select 1 from public.services s
      join public.service_versions av on av.id = s.approved_version_id,
      jsonb_array_elements(coalesce(av.snapshot -> 'availabilitySchedule', s.metadata -> 'availabilitySchedule')) slot
      where s.id::text = v_item ->> 'serviceId' and slot ->> 'day' = v_today
        and v_now < case when slot ->> 'end' > slot ->> 'start' then slot ->> 'end' else '24:00' end
    ) then
      raise exception 'anuncio % veio como disponivel hoje sem atender agora', v_item ->> 'id';
    end if;
  end loop;
end $$;
