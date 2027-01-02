# Recusa depois da aprovação da proposta

A recusa usava o cancelamento genérico. Como o pedido continua em `quoted` depois da aprovação por versão, o serviço podia cancelá-lo apesar da decisão já registrada. A recusa agora chama um comando SQL próprio que trava o pedido, confirma o cliente e consulta a aprovação persistida antes de cancelar. A operação genérica de cancelamento mantém o contrato existente. O serviço do navegador também respeita a aprovação já disponível na leitura do pedido.

| Caso | Resultado no banco descartável |
| --- | --- |
| Antes da aprovação | Cliente recusou, pedido foi cancelado e houve um único evento de cancelamento. A aprovação posterior foi bloqueada. |
| Depois da aprovação | O serviço retornou conflito 409 e preservou o pedido cotado e a versão aprovada. Na versão anterior, a mesma chamada cancelava o pedido. |
| Aprovação e recusa concorrentes | A recusa aguardou a trava mantida pela aprovação e foi bloqueada depois do commit. |
| Profissional tentando recusar pelo cliente | Comando recusado. |

A integração usou o serviço do navegador e o serviço do backend por um adaptador local ligado ao PostgreSQL real. Não houve efeito em pagamentos, transações ou recebíveis. Passaram a regressão SQL 091, o contrato do serviço e os contratos de decisão de proposta e ciclo de pedidos. Passaram também sintaxe, diff e auditorias de assets; a auditoria geral parou na matriz de domínios desatualizada.

Arquivos alterados: serviços de pedidos no navegador e no backend e o teste da fronteira de comandos. Arquivos adicionados: migration `20261220144435`, teste SQL 091 e este relatório. Arquivos removidos: nenhum. Sem mudanças visuais ou itens para o Claude.

A cópia local foi descartada. A interface operada por cliques, a API hospedada e produção ficaram fora desta validação. Para implantação, aplicar o comando SQL depois de `20261215233000` e antes de disponibilizar o backend novo. Para rollback após aplicação, reverter o backend primeiro e remover `public.reject_order_proposal_command(uuid, text)` por migration compensatória.
