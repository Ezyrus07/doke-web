# Carregamento da central de notificações

**Causa.** A API respondia HTTP 200 com um objeto contendo a lista de avisos. O serviço entregava esse objeto à central, que esperava uma lista e exibia erro. O serviço agora extrai a lista, preserva respostas já em formato de lista e sinaliza respostas inválidas. A contagem de avisos não lidos usa a mesma leitura.

**Teste local.** Com duas contas no navegador, backend real e Supabase descartável, enviei uma mensagem como cliente. O profissional abriu a central, viu um único aviso e clicou em **Abrir conversa**. A conversa correta abriu com a mensagem enviada. A proposta continuou gerando somente o aviso próprio. O ambiente local registrou 404 de serviços auxiliares de perfil e conta que não bloquearam o cenário. Passaram duas regressões do contrato da API, sintaxe JS, verificação do diff e auditorias de assets. A auditoria de governança parou na matriz de domínios desatualizada.

**Entrega e reversão.** Alterado `assets/js/services/notification-service.js`. Adicionados `scripts/test-notifications-api-list.js` e este relatório. Nenhum arquivo removido. Nenhum ajuste visual. A validação com as contas do usuário e em staging ficou pendente. Se necessário, reverter apenas o commit deste relatório.
