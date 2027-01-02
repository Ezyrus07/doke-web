# Meta 12 — Aviso de novo chamado

A abertura salvava o chamado e a primeira mensagem, mas só resposta e encerramento geravam avisos. Agora a própria RPC de abertura grava um aviso interno por admin, moderador e atendente de suporte ativo, excluindo quem abriu. O aviso chega pela área de Notificações e aponta para o chamado em Ajuda. O link e a autorização usam o fluxo existente. O chamado, a mensagem e os avisos são gravados na mesma transação.

- Arquivos adicionados: `supabase/migrations/20261220142638_support_ticket_open_notice.sql`, `supabase/tests/084_support_ticket_open_notice_validation.sql` e este relatório. Arquivos removidos: nenhum. Impacto visual: novo aviso no cartão existente, sem alteração de interface para o Claude.
- Local: o teste 084 falhou com a versão anterior e passou com a migration. Confirmou um aviso não lido por integrante ativo, acesso ao chamado pelo destinatário, exclusão de contas suspensas e comuns, exclusão do autor da abertura e ausência de aviso para abertura inválida. Também passaram 080 e 083 e os contratos de autoridade e repositório de notificações.
- Regressão preexistente: o teste 082 reproduziu, com e sem a nova migration, a aceitação de arquivo em chamado encerrado. O problema é independente do aviso e permanece pendente.
- Auditorias locais: governança, candidatos a assets sem uso, duplicatas e verificação do diff dos arquivos da meta.
- Limites: a validação usou o banco local descartável com rollback e zero avisos persistidos. Exibição e clique no navegador, push e ambiente hospedado ficaram fora. A entrega desta meta é pela central de Notificações do site.
- Rollback: antes de aplicar em outro ambiente, reverter o commit. Se já aplicada, restaurar em migration corretiva a definição de `public.open_support_ticket(text, text, text)` de `20261219200000_support_tickets.sql`. Avisos já emitidos permanecem no histórico.
