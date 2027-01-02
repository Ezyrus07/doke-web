-- Kontrat — "Aparecer na busca": quem desliga some dos resultados e listas (link direto, pedidos e conversas continuam).
-- A preferência fica em users.settings.privacy.searchable, gravada só pela própria pessoa (update_account_settings).
-- Reversão: repetir o bloco trocando o texto de volta e drop function private.is_searchable(uuid).
create function private.is_searchable(p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select u.settings -> 'privacy' ->> 'searchable' from public.users u where u.id = p_user_id), 'true') <> 'false'
$$;
revoke all on function private.is_searchable(uuid) from public, anon, authenticated;

-- As duas buscas são grandes: só o filtro entra, sem recopiar o corpo.
do $migration$
declare v_name text; v_def text;
begin
  foreach v_name in array array['private.search_public_services_v2_core(jsonb)', 'public.search_public_services_v1(jsonb)'] loop
    v_def := pg_get_functiondef(v_name::regprocedure);
    if position('where s.status = ''published''' in v_def) = 0 then raise exception 'filtro nao encontrado em %', v_name; end if;
    execute replace(v_def, 'where s.status = ''published''', 'where private.is_searchable(s.professional_id) and s.status = ''published''');
  end loop;
end $migration$;
