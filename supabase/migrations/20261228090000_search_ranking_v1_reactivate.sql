-- Religa a ordem por texto, avaliações de pedidos, agenda e novidade: o site já aceita a v1.
-- Para voltar: select private.activate_service_search_ranking_version('search-rank-v0', 'search-rank-v1', 'motivo');
do $$
begin
  if private.current_service_search_ranking_version() = 'search-rank-v0' then
    perform private.activate_service_search_ranking_version(
      'search-rank-v1', 'search-rank-v0', 'o site passou a aceitar v1: ordem por avaliacoes religada');
  end if;
end $$;
