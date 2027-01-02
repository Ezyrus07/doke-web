-- A busca passa a ordenar por texto, avaliações de pedidos reais, agenda e novidade (search-rank-v1).
-- Para voltar: select private.activate_service_search_ranking_version('search-rank-v0', 'search-rank-v1', 'motivo');
select private.activate_service_search_ranking_version('search-rank-v1', 'search-rank-v0', 'Ordem passa a considerar texto, avaliações de pedidos, agenda e novidade');
