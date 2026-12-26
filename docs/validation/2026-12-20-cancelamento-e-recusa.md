# Meta 4 — Cancelamento de pedido e recusa de proposta

**Validação concluída no banco local descartável.** A matriz cobriu dez etapas persistidas com 30 tentativas de cancelamento pelo comando SQL, usando os papéis de cliente, profissional e terceiro. A recusa percorreu o serviço de pedidos do navegador, o serviço de backend e a transição SQL no mesmo banco, por um adaptador local de teste.

| Etapa | Cancelamento genérico no banco | Recusa pelo cliente no serviço |
| --- | --- | --- |
| Solicitado ou aceito, sem proposta | Cliente e profissional conseguiram | Bloqueada |
| Proposta aguardando decisão | Cliente e profissional conseguiram | Encerrou o pedido |
| Proposta aprovada, sem pagamento | Cliente e profissional conseguiram | Encerrou o pedido, apesar da aprovação registrada |
| Agendado, sem reserva canônica | Cliente e profissional conseguiram | Bloqueada |
| PIX retido ou conclusão aguardando aprovação | Bloqueado para ambos | Bloqueada |
| Em contestação, concluído ou já cancelado | Bloqueado para ambos | Bloqueada |

Terceiros foram bloqueados em todas as etapas no banco. O profissional também foi bloqueado ao tentar recusar a proposta pelo serviço destinado ao cliente. Comparei pagamentos, transações, recebíveis e Carteira antes e depois das tentativas. Nenhuma delas alterou esses registros. Depois de recusar a proposta, a tentativa de pagar via PIX foi bloqueada, inclusive no caso que já tinha uma aprovação registrada.

**Achado de produto.** O fluxo de Mensagens bloqueia a recusa quando reconhece a aprovação. A chamada direta ao serviço aceitou a recusa com a aprovação já persistida porque a ordem continuava em `quoted`. Nesse caso o pedido foi cancelado sem movimentar dinheiro. A diferença fica registrada para correção funcional.

A cópia recebeu as migrations `20260729201000`, `20260729223000`, `20261215233000` e `20261217040000`. O sandbox foi limitado ao banco descartável pelo socket local. O banco foi descartado após os testes. Os contratos de cancelamento/contestação e decisão de proposta passaram, assim como `git diff --check`.

Somente este relatório foi alterado. Nenhum arquivo removido, impacto visual zero e nenhum item visual para Claude. A interface, o cancelamento de reserva canônica e ambientes hospedados ficaram fora desta rodada. Rascunho não entrou na matriz porque o comando de criação só persiste pedidos a partir de `requested`. Para desfazer o registro, reverta o commit do relatório.
