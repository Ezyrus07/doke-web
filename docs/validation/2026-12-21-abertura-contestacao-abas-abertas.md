# Abrir contestação e acompanhar nas abas já abertas

O formulário de Mensagens só era acionado depois de uma solicitação de conclusão. O pedido pago em andamento agora oferece a ação **Abrir contestação** no cartão da conversa. A ação usa o formulário e o comando financeiro existentes.

Mensagens passou a detectar mudanças no status do pedido mesmo quando a conversa não recebe uma nova mensagem. Pedidos consulta periodicamente os pedidos da conta quando há um caso em andamento ou em disputa. A aba Contestações do Admin consulta a lista autorizada e atualiza os cartões quando o resultado muda. As leituras ocorrem a cada oito segundos enquanto as telas pertinentes estão abertas. A frequência pode variar quando o navegador limita as abas em segundo plano.

No Edge local, mantive cinco abas abertas antes de iniciar a ação, com três sessões independentes. O cliente clicou em **Abrir contestação**, informou o motivo e enviou o relato antes da solicitação de conclusão. Após 7.986 ms da confirmação da API, as duas abas de Pedidos e as duas de Mensagens, de cliente e profissional, mostravam a disputa. A aba Contestações do administrador mostrava uma nova contestação vinculada ao mesmo pedido. Confirmei que as cinco abas permaneceram no mesmo documento. O banco descartável registrou uma contestação, pedido em disputa e pagamento retido em PIX simulado.

Passaram as regressões da API, o contrato de cancelamento e contestação, a sintaxe JS, a verificação do diff e as auditorias de assets. A auditoria de governança parou na matriz de domínios desatualizada. Alguns serviços auxiliares deram 404 na cópia local sem impedir esse fluxo.

Foram alterados os controladores de Mensagens, Pedidos e Admin e adicionado este relatório. Nenhum arquivo foi removido. O botão reaproveita as classes e o formulário existentes, sem alterações de CSS. A atualização de um modal de detalhes que já estivesse aberto, navegadores móveis e staging ficaram fora da validação. Nenhuma migration adicional é necessária além da migration da transição de status do commit anterior. Para reverter esta entrega, reverter seu commit local.
