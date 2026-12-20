# Meta 1 — Jornada principal

**Resultado parcial.** Contratos locais e cenários simulados passaram. Jornada autenticada com pagamento em modo de teste bloqueada. Base verificada na branch `ATUAL`, commit `b07af91f`, com alterações locais preexistentes.

- **Navegador local.** 21 testes passaram em `quote-submission-journey.spec.js` e `payment-entry-state-contract.spec.js`. Os cenários cobrem criação do pedido, aceite, proposta e entrada na tela de pagamento com dados simulados, incluindo cenários em 1366, 820 e 390 px.
- **Contratos locais.** Nove comandos passaram, cobrindo os ciclos de pedido e marketplace, decisão sobre proposta, cobrança, retenção, conclusão e liberação, avaliação e os dois contratos do sandbox financeiro.
- **Auditorias.** Governança, candidatos a arquivos sem uso, duplicação de assets e `git diff --check` passaram. A auditoria de assets listou 75 candidatos a revisão e zero grupos duplicados.
- **Bloqueio comprovado.** A consulta somente leitura aos bancos locais `kontrat-reconstrucao-local` e `kontrat-supabase-isolado` confirmou a ausência de `public.approve_order_proposal_command(uuid,uuid)`. O serviço de pedidos chama essa função, definida na migration `20261215233000`. Pelo caminho persistente que usa esse serviço, a aprovação da proposta está impedida nesses bancos. A checagem `ORD-A06 --check-env` também bloqueou a execução hospedada por falta de configuração do alvo e das contas de teste.
- **Pendente.** Rodar a jornada persistente com cliente e profissional em um ambiente de teste compatível. Ainda faltam evidências de pagamento no sandbox, conclusão, aprovação da conclusão e avaliação nessa mesma jornada. A situação da função em staging permanece desconhecida.
- **Arquivos e rollback.** Este relatório é a única alteração versionada. Nenhum arquivo removido, impacto visual esperado zero e lista para Claude sem itens desta rodada. Rollback, se necessário, por reversão do commit do relatório.
