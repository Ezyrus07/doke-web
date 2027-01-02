# Pedido de produto, da compra ao reembolso

## Mapa para abrir no VS Code

| Etapa | Onde começar | Onde a regra é aplicada |
| --- | --- | --- |
| Catálogo e carrinho | [produto.html](../../produto.html), [produto.js](../../assets/js/pages/produto.js), [cart.js](../../assets/js/components/cart.js) | [Carrinho e endereço](../../supabase/migrations/20261229200000_products_cart_address.sql), [checkout e cota de pedidos abertos](../../supabase/migrations/20261230380000_product_open_order_limit.sql) |
| Meus pedidos e vendas | [pedidos.html](../../pedidos.html), [orders-products.js](../../assets/js/components/orders-products.js), [product-orders.js](../../assets/js/components/product-orders.js) | [Pedidos e RLS](../../supabase/migrations/20261229300000_product_orders.sql), [frete](../../supabase/migrations/20261229900000_product_order_local_delivery.sql), [cancelamento](../../supabase/migrations/20261230240000_closing_reasons_and_hidden_rentals.sql) |
| Pagamento de teste, estoque e recebimento | [product-orders.js](../../assets/js/components/product-orders.js) | [Pagamento e baixa](../../supabase/migrations/20261230030000_product_payment_eligibility.sql), [recebimento e avaliação](../../supabase/migrations/20261229970000_product_reviews.sql), [visibilidade do endereço](../../supabase/migrations/20261230340000_product_order_address_dispute_closure.sql) |
| Problema, foto e conversa | [product-orders.js](../../assets/js/components/product-orders.js), [review-dialog.js](../../assets/js/components/review-dialog.js), [mensagens.js](../../assets/js/pages/mensagens.js) | [Foto vinculada ao pedido](../../supabase/migrations/20261230360000_product_dispute_photo_slot.sql), [conversa do pedido](../../supabase/migrations/20261229999000_product_order_chat_in_messages.sql), [acesso da equipe às provas](../../supabase/migrations/20261230350000_product_dispute_evidence_access.sql) |
| Fila da equipe, decisão e reembolso | [admin.html](../../admin.html), [admin-publication-reports.js](../../assets/js/pages/admin-publication-reports.js) | [Decisão da equipe](../../supabase/migrations/20261229995000_product_refund_team_help.sql), [reposição de estoque](../../supabase/migrations/20261230090000_product_refund_restock.sql), [encaminhamento agendado](../../supabase/migrations/20261230370000_product_refund_escalation_schedule.sql) |

No VS Code, busque por `create_product_orders`, `pay_product_order_test`, `request_product_refund` ou `decide_product_refund_case` para acompanhar a chamada da tela até o banco. Ao revisar uma função SQL, abra a migration mais recente que a redefine.

## Contratos para preservar

- O checkout usa itens, quantidades, preços e frete confirmados pelo comprador. O banco calcula e grava os valores em centavos. O pagamento simulado confere novamente o total e baixa estoque uma só vez.
- A cota de 30 pedidos inclui os que aguardam frete, pagamento ou recebimento e as disputas ainda abertas. O histórico encerrado não ocupa a cota.
- Quem comprou pode informar um problema e, se desejar, anexar uma foto. A vaga nova fica em `comprador/pedido`. Um rascunho pode ser substituído antes do envio. Após o vínculo, a prova fica protegida. Fotos históricas mantêm o caminho original.
- A recusa do vendedor encaminha o caso na hora. O job `doke-product-refund-escalation` roda a cada cinco minutos e pega até 100 casos vencidos por execução. A tarefa ignora pedidos em uso por outra transação e a próxima rodada pode retomá-los.
- A equipe acessa as provas enquanto analisa o caso. O painel consulta a foto com a sessão atual. O reembolso repõe o estoque de itens não recebidos, respeitando o teto da variante.

## Validação

- Interface local: `node scripts/test-product-orders.js` e `node scripts/test-asset-versions.js`.
- Banco descartável: rode [a jornada de compra a reembolso](../../supabase/tests/163_product_order_purchase_to_refund_validation.sql) com pagamento sandbox autorizado. Ela cobre cota de pedidos, preço divergente, repetição de pagamento, acesso de terceiros, vínculo da foto, prazo de 48 horas e reposição de estoque.
- Rode também os testes de [endereço](../../supabase/tests/161_product_order_address_dispute_closure_validation.sql) e [provas após encerramento](../../supabase/tests/162_product_dispute_evidence_access_validation.sql). Os três testes encerram com `rollback`.
- Na homologação autorizada, confira o registro e a execução do job, o envio e o download pelo Storage real e a jornada com contas sintéticas. O teste SQL chama a rotina do job diretamente.

O pagamento e o reembolso neste fluxo são de teste. O Storage pode conservar um rascunho abandonado até uma nova tentativa com foto. Cada pedido possui uma única vaga para esse rascunho. A migration da vaga e a interface devem ir para homologação no mesmo lote, pois a interface anterior usava um nome aleatório para novos envios.
