# Meta 8 — Chaves no front-end e validação de valores e estados

**Concluída no banco local descartável.** A varredura por formatos conhecidos analisou 3.591 arquivos texto rastreados, incluindo 1.011 classificados como front-end. Não encontrou chave secreta nos arquivos analisados. A configuração do Supabase usa chave publicável e token com papel `anon`. A varredura registrou somente tipos e nomes de arquivos, sem valores de chaves.

**Correção.** Embora a coluna de estado já fosse definida pelo comando de criação, metadados livres do formulário podiam persistir projeções de pagamento e do ciclo do pedido. A migration `20261220140000_order_request_metadata_authority.sql` filtra esses campos na gravação de novas solicitações. O teste SQL `090` confirmou o estado inicial canônico, a preservação do texto, das respostas e da versão aprovada do anúncio e a exclusão dos campos reservados. A migration não reescreve pedidos existentes.

**Validação financeira e de estados.** Passaram os testes SQL 032, 034, 040 e 042, cobrindo valor da proposta e da conclusão, método de teste e pré-condições de estado. O primeiro 040 revelou que a base reconstruída usava funções anteriores à validação do método. A migration já versionada `20261213200000` foi aplicada à cópia, e os testes foram repetidos com sucesso. Também passaram os contratos de pedidos, autoridade financeira e sandbox, as auditorias de repositório após regeneração da matriz em cópia isolada e `git diff --check`.

**Escopo e rollback.** A cópia local foi descartada. A varredura não cobre segredos em arquivos fora do checkout, histórico Git ou artefatos efetivamente hospedados. O teste do banco usou as funções do sandbox; provedor real, navegador e ambiente hospedado ficaram fora desta rodada. Mudaram apenas migration, teste e relatório, sem remoções ou impacto visual. Antes de aplicar a migration, basta reverter o commit. Se ela já tiver sido aplicada, use uma migration compensatória para retirar o gatilho e sua função.

Referência. [Chaves de API do Supabase](https://supabase.com/docs/guides/getting-started/api-keys).
