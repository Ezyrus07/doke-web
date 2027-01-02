-- O site só aceita search-rank-v0: com a v1 ativa a busca não carregava.
do $$
begin
  if private.current_service_search_ranking_version() = 'search-rank-v1' then
    perform private.activate_service_search_ranking_version(
      'search-rank-v0', 'search-rank-v1', 'o site so aceita v0: a busca parou de carregar');
  end if;
end $$;
