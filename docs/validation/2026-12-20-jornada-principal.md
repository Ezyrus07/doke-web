# Meta 1 — Jornada principal

**Bloqueada na criação do pedido pela interface.** Nesta rodada, apliquei apenas as migrations 156, 20260729201000, 20260731123000 e 20261215233000 em um banco local descartável. Confirmei a presença das três colunas que faltavam em Pedidos e o login das duas contas de teste.

Ao enviar a solicitação de orçamento pela interface, a API respondeu HTTP 500. O PostgreSQL registrou `42883` na função de gatilho `private.canonicalize_order_service_snapshot()`, criada pela 156. A declaração chama `pg_catalog.coalesce(text, unknown)`; `COALESCE` é uma expressão SQL e não pode ser chamada com esse prefixo. O banco confirmou zero pedidos e zero pagamentos. A migration 157 já substitui a função e corrige o uso de `COALESCE`; a aplicação dela está pendente de autorização.

Aceite, proposta, PIX de teste, conclusão, aprovação e avaliação ficaram sem execução pela interface. Na rodada anterior, essas etapas passaram no controle SQL com uma conversa sintética. A criação na interface também passou naquela rodada, antes da 156.

O banco e os serviços temporários foram descartados. Somente este relatório foi alterado, sem remoção de arquivos ou impacto visual. `git diff --check` passou. Para rollback do registro, reverta o commit do relatório.
