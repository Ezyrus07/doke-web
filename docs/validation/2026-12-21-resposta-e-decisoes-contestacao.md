# Resposta e decisões de contestação no navegador local

Executei dois pedidos independentes com PIX simulado e três sessões no Edge local. Em ambos, o cliente abriu a contestação, o profissional respondeu em **Pedidos → Ver detalhes** e o administrador viu o texto da resposta e confirmou a decisão com justificativa.

| Verificação | Reembolso | Liberação |
|---|---|---|
| Pedido do cliente e do profissional | Cancelado | Concluído |
| Pagamento e garantia no banco | Reembolsados | Liberados |
| Carteira do profissional | Reembolso registrado, saldo disponível e em garantia de R$ 0,00 | R$ 118,75 disponíveis e R$ 0,00 em garantia |
| Avisos da decisão | Um para o cliente e um para o profissional, visíveis na central | Um para o cliente e um para o profissional, visíveis na central |
| Administração | Resposta, decisão e justificativa conferidas | Resposta, decisão e justificativa conferidas |

A Carteira pessoal do cliente permaneceu sem movimentação nos dois testes. A devolução simulada foi confirmada pelo status do pagamento e pelo aviso. A conta administradora registrou as decisões no Admin e não recebeu aviso pessoal delas. Ao abrir a Carteira nessa conta, a interface redirecionou para o painel. Após a resposta profissional e antes da decisão, não foi criado um aviso ao cliente pelo caminho testado. A interface agora informa apenas que a resposta foi registrada para análise. O cartão de reembolso na Carteira profissional mostrou o status correto, mas ainda usou o título genérico “Pedido concluído”.

O modal do Admin usava o mesmo atributo dos botões de ação e capturava o clique da própria confirmação. O controlador agora guarda a escolha em um atributo separado. As chamadas de resposta e decisão passaram a enviar as chaves exigidas pela API. O detalhe do pedido consulta a contestação pelo identificador do pedido sob as permissões existentes. A Carteira extrai os dados de saldo da resposta da API.

Passaram cinco regressões da API, a verificação de autoridade administrativa, o contrato da Carteira, o contrato de cancelamento e contestação e as verificações de sintaxe e diff. A auditoria de governança parou na matriz de domínios desatualizada. Integrações auxiliares apresentaram 404 na cópia local, sem bloquear os dois cenários. Não houve teste de aviso externo, pagamento real, dispositivo móvel ou staging.

Foram alterados os controladores de Admin e detalhes do pedido, os serviços de Carteira do navegador e do backend e o teste existente. Nenhum arquivo removido, mudança de CSS ou nova migration. Para reverter este lote, reverter seu commit local.
