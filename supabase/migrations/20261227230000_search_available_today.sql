-- "Disponível hoje" passa a valer pelos dias e horários do anúncio, no fuso da Bahia:
-- atende no dia de hoje e o expediente ainda não terminou. Troca só essa expressão nas duas buscas.
do $migration$
declare
  v_target text;
  v_definition text;
  v_old constant text := $old$pg_catalog.lower(coalesce(av.snapshot ->> 'availableToday', s.metadata ->> 'availableToday', 'false')) in ('true', '1', 'yes', 'sim')$old$;
  v_new constant text := $new$exists (
          select 1
          from pg_catalog.jsonb_array_elements(
                 case when pg_catalog.jsonb_typeof(coalesce(av.snapshot -> 'availabilitySchedule', s.metadata -> 'availabilitySchedule')) = 'array'
                      then coalesce(av.snapshot -> 'availabilitySchedule', s.metadata -> 'availabilitySchedule')
                      else '[]'::jsonb end) as slot(item),
               (select pg_catalog.now() at time zone 'America/Bahia' as at) as local_time
          where slot.item ->> 'day' = pg_catalog.lower(pg_catalog.to_char(local_time.at, 'FMDay'))
            and pg_catalog.to_char(local_time.at, 'HH24:MI') <
                case when slot.item ->> 'end' > slot.item ->> 'start' then slot.item ->> 'end' else '24:00' end
        )$new$;
begin
  foreach v_target in array array['public.search_public_services_v1(jsonb)', 'private.search_public_services_v2_core(jsonb)'] loop
    v_definition := pg_catalog.pg_get_functiondef(v_target::regprocedure);
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'expressao de availableToday nao encontrada em %', v_target;
    end if;
    execute pg_catalog.replace(v_definition, v_old, v_new);
  end loop;
end
$migration$;
