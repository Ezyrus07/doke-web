# Contestação após solicitação de conclusão

No Edge local, com contas separadas de cliente e profissional, preparei um pedido com PIX simulado no banco descartável. O profissional clicou em **Marcar como concluído** e confirmou. O cliente abriu **Contestar** no cartão da conclusão e enviou o relato. O profissional clicou em **Responder** e enviou a resposta. O pedido ficou em disputa e o pagamento permaneceu retido.

O cliente recebeu um único aviso **Contestação respondida**. O botão **Ver resposta** abriu Mensagens com o identificador do mesmo pedido e exibiu a resposta escrita no teste. A regressão SQL repetiu o comando de resposta e confirmou que ele não gerou outro aviso nem liberou o pagamento. O fluxo usou seu aviso existente, sem duplicar o aviso criado para o fluxo anterior à solicitação de conclusão.

Na primeira execução, clicar no aviso abria a conversa, mas gravar a leitura retornava HTTP 400. A lista podia apresentar o identificador externo do aviso e a API aceitava apenas UUID. A API agora resolve o identificador externo no banco e aplica a mesma autorização antes de marcar o aviso. Repeti a jornada pela interface e conferi a leitura gravada, além do pedido e do texto da resposta. O teste da API também confirmou que a conta de outra pessoa não pode marcar a notificação.

Passaram a regressão SQL, o contrato de autoridade de notificações, as cinco regressões de contestação, a sintaxe JavaScript, o diff e as auditorias de assets. A auditoria de governança parou na matriz de domínios desatualizada. Alguns recursos auxiliares de perfil e conta retornaram 404 no ambiente local, sem impedir a jornada.

Alterados o serviço de notificações do backend e seu teste. Adicionados a regressão SQL e este relatório. Nenhum arquivo removido, mudança visual ou migration nova. Staging, anexos na contestação e avisos por canais externos ficaram fora do teste. Para reverter, reverter apenas o commit desta entrega.
