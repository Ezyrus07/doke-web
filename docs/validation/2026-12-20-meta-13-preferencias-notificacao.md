# Meta 13 — Preferências de notificação

A Home e outras páginas usavam um componente de avisos que não consultava as preferências da conta. O resumo de Não perturbe também mantinha itens silenciados depois de entrarem na fila. Além disso, o componente tratava avisos distintos da mesma conversa como repetição, o que podia impedir um novo aviso após reativar a origem.

O componente de avisos agora consulta a política compartilhada. O resumo reaplica categoria, origem e prioridade na saída da fila. A deduplicação usa a identidade do aviso quando disponível. As preferências controlam a apresentação local, e os avisos continuam na central de Notificações.

- Validação local: controles reais de Configurações no Edge headless, com conta e eventos sintéticos. Foram exercitados mensagens, menções, reações, eventos, alertas sociais, som, os quatro períodos de Não perturbe e o desligamento, resumo acumulado, três limites de prioridade e silenciar/reativar origem. A execução com o componente anterior reproduziu o aviso de mensagens na Home mesmo com a preferência desligada. A validação da fila também cobre alterações de preferência após enfileirar.
- Contratos executados: política de entrega, integração com toast, delegação do adaptador, controles, adaptador em execução e auditoria do componente de avisos. O teste antigo de notificações do navegador falhou na expectativa de marca `Doke`; o código existente produz `Kontrat`. O teste novo usa a implementação real da ponte com a API de notificações simulada.
- Auditorias: duplicatas e candidatos a desuso executadas. Governança parou na matriz de domínios desatualizada. Sintaxe JS e diff verificados.
- Arquivos alterados: `assets/js/core/notification-delivery.js`, `assets/js/components/operational-event-toast.js` e `scripts/test-ux-notif-007-delivery-policy.js`. Arquivos adicionados: `scripts/test-notification-preferences-browser.js` e este relatório. Arquivos removidos: nenhum. Sem mudança de layout, CSS ou markup.
- Limites: o teste substitui as dependências remotas e a API de aviso do sistema. Push, áudio físico, sessão hospedada e entrega em produção ficaram fora. Itens antigos na fila que foram gravados sem origem só podem ser filtrados por categoria e prioridade.
- Rollback: reverter o commit da meta. A alteração não exige migration.
