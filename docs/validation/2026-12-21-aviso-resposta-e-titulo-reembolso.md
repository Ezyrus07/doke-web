# Aviso da resposta e título do reembolso

A abertura anterior à conclusão usava o comando da Carteira para registrar a resposta, sem criar o aviso que já existia no caminho de contestar a conclusão. A migration 20261221024500 registra um único aviso para o cliente quando a primeira resposta da Carteira é gravada. O aviso não inclui o texto da resposta e abre o detalhe do pedido. Edições não disparam novos avisos. A contestação da conclusão continua usando o aviso do seu próprio comando.

A Carteira reaproveitava o título genérico da movimentação mesmo quando já identificava um reembolso. O cartão agora usa **Reembolso ao cliente** quando esse título genérico chega do repositório, preservando títulos específicos.

No Edge local, com contas de cliente, profissional e administrador e PIX simulado, o profissional respondeu em Pedidos. O cliente recebeu **Contestação respondida** na central e clicou em **Ver resposta**. Confirmei o identificador do pedido e o texto da resposta no detalhe. Editei a resposta e conferi no banco descartável que continuava existindo um único aviso. O administrador reembolsou o caso. Na Carteira do profissional, o cartão exibiu **Reembolso ao cliente**. Os avisos da decisão continuaram chegando ao cliente e ao profissional.

Passaram a regressão SQL de destinatário, autoria, link e deduplicação, cinco regressões da API da Carteira, o contrato de autoridade dos avisos, a sintaxe JS, o diff e as auditorias de assets. A auditoria de governança parou na matriz de domínios desatualizada. Staging, entrega externa de avisos e o caminho da contestação depois da solicitação de conclusão ficaram sem teste nesta rodada.

Alterado `assets/js/pages/carteira.js`. Adicionados a migration, o teste SQL e este relatório. Nenhum arquivo removido ou ajuste visual. A migration foi aplicada somente à cópia local descartável. Para reverter este lote, reverter seu commit local. Se a migration já tiver sido aplicada em outro ambiente, remover o trigger e a função em uma migration de reversão, preservando os avisos existentes.
