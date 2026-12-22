# Terceira homologação do MVP

Base publicada consultada em somente leitura: `d545ecbf41bdc4dda2f4f4618c05fa7539523753`. O candidato está na branch local `codex/kontrat-terceira-homologacao`. O histórico da branch contém as correções deste lote. A conferência do remoto apontou a base publicada. Nenhuma escrita foi feita no staging, na produção ou em MAIN.

## Matriz de validação

| Ocorrência | Resultado e evidência |
| --- | --- |
| PERF-001 | Aberto. O ganho local na inicialização da Home foi medido separadamente. A comparação mais ampla tem variação entre amostras e a medição hospedada depende de homologação. |
| PERF-002 | Corrigido localmente. Consumidores paralelos disparavam a mesma leitura de onboarding, inclusive em uma etapa que descartava o resultado. A leitura em curso é compartilhada, o cache tem escopo por conta e o backoff respeita `Retry-After`. O limite do servidor foi preservado. A amostra também carregou anúncios em rodadas com 429, portanto a relação causal com o desaparecimento de anúncios permanece sem comprovação. |
| PERF-003 | Investigado. O polling de oito segundos continua vigente. O projeto consultado publicava `community_posts` e `notifications`, sem Mensagens e Conversas. A proposta de assinatura privada e recuperação após reconexão está em [Realtime](terceira-homologacao-realtime.md). |
| Autenticação | Mensagens e Pedidos agora inicializam a sessão antes de seus controladores. Login, renovação, recarregamento, recuperação após um 503 provocado no teste e bloqueio do acesso anônimo foram exercitados. WebKit automatizado representa um teste diferente do Safari no iPad físico. |
| HOM-016 | A aprovação não muda o pedido até o pagamento. A conversa ativa relê a decisão da versão em aberto e ignora respostas para outra conta ou versão. Na rodada integrada, o profissional viu a aprovação sem navegar após 3.472 ms em Chromium e 2.954 ms em WebKit. Somente a proposta vigente de R$ 130 gerou um PIX simulado. |
| HOM-017 | Admin abriu pedido, conversa, registro de pagamento, histórico e as duas fotos por cliques independentes. A consulta exibe título real, nomes, valores pagos, taxas, repasse e reembolso. A conversa é vinculada a pedido e participantes. Cliente e suporte receberam 403. Reembolso antes da conclusão e liberação depois da solicitação foram confirmados no painel, com justificativa, Carteira e avisos. |
| VIS-007 | Cartões operacionais usam a anatomia compartilhada de Mensagens. Propostas vêm das versões do orçamento. Cobrança e conclusão usam o evento canônico e confirmam dados financeiros no servidor. Pedido e ações correntes continuam no cartão vinculado. |
| UX-001 | Uma aprovação e uma recusa visíveis no mesmo momento. Recarregamento, reenvio e aprovação foram exercitados pelos dois navegadores. |
| UX-002 e HOM-003 | A primeira proposta permaneceu como cartão recusado com valor e motivo, sem ação financeira. A segunda nasceu como cartão, sem gravar a antiga mensagem automática. A interface distingue abertura, resposta e decisão da Kontrat, inclusive quando a abertura aconteceu antes da conclusão. O texto legado só é considerado na adaptação de dados antigos e fica vinculado à versão já confirmada. |
| VIS-006 e VIS-010 | Ações secundária e principal alinhadas onde há espaço, com altura equivalente e quebra em tela estreita. A área de digitação ficou livre de ações da contratação. |
| VIS-012 | A decisão usa o mesmo cartão dos eventos financeiros. O layout anterior encaixava o texto na coluna estreita reservada ao ícone. Reembolso e repasse ficaram identificados pelo resultado financeiro e ambos abriram detalhes. |
| VIS-005 | O nome, o avatar e a prévia da conversa ficaram dentro do cartão nas seis dimensões em Chromium e WebKit. A mídia de teste incluiu uma prévia longa e conta persistida. |
| VIS-008 | A página externa ficou imóvel com conversa ou sala aberta nas orientações testadas. O controle de retorno foi exercitado. O comportamento do teclado e das barras do Safari permanece para o iPad físico. |
| VIS-009 | A reação fica junto à borda inferior, sem alterar a altura interna do balão. O indicador é compartilhado por Mensagens e Comunidades. O clique foi exercitado nos dois motores, também sobre publicação persistida. |
| VIS-011 | A descrição ocupa toda a largura disponível sem anexos. Com dois anexos reais, o modal preservou parágrafos, URL comprida e leitura autorizada em 390, 810 e 1366 px nos dois motores. |
| VIS-001 a VIS-004 | Sala criada com publicação persistida, sem header global no tablet. Home e Perfil exibiram a mesma publicação com 236 px em viewport de 390 px, 260 px em 810/820 px e 320 px em 1366 px, com proporção 4:3 nos dois motores. O visualizador prioriza a imagem em retrato, abre os comentários por ação e mantém o painel em horizontal. A primeira renderização de Mensagens usa a autenticação inicializada antes do controlador. |
| UX-003 | A resposta chega como mensagem ao banco. O vínculo ao original desaparece após recarregar porque o comando canônico de envio não grava uma referência. A persistência exige contrato de dados, autorização para leitura do original, comportamento de remoção e testes entre contas. Fica documentada no escopo complementar. |

## Testes funcionais

- Cliente e profissional em sessões isoladas. Duas versões enviadas pela interface. Recusa com justificativa na primeira. Aprovação e um PIX simulado da segunda. Conclusão a partir de Mensagens, liberação e uma avaliação de cinco estrelas persistida.
- Contestação aberta antes da conclusão pelo cliente e depois de solicitar a conclusão pelo comando canônico em ambiente descartável. Em ambos os casos, o PIX permaneceu retido até a decisão. O profissional respondeu pela interface. Admin registrou os dois desfechos. Cada resolução gerou dois avisos de participantes. O cliente avaliou uma vez após reembolso e o profissional não recebeu a ação de avaliar.
- Um 503 deliberado no pedido inicial de conversas manteve a sessão e permitiu recuperar a conversa com o serviço restaurado. Também foram conferidos fixar, silenciar, marcar não lida/lida, arquivar, desarquivar e excluir da própria lista sem excluir do histórico do outro participante. O encaminhamento de texto chegou à segunda conversa real e a confirmação passou a depender do retorno do envio. Anexos não foram encaminhados entre conversas.
- O navegador usou a configuração de staging no gateway e no runtime locais, com Supabase descartável e Auth reais. O transporte financeiro local valida o usuário e usa o comando financeiro do banco descartável. A função financeira hospedada e o PSP real ficaram fora desse teste.
- Chromium e WebKit em 390 × 844, 608 × 912, 810 × 1080, 1080 × 810, 820 × 1180 e 1366 × 768. Evidências locais na pasta `hom3-visual` e nos logs `hom3-full-chromium.log`, `hom3-full-webkit.log` e `hom3-admin-final-*.log`.

## Desempenho

A amostra controlada da Home alternou três pares de execuções em cache frio e quente. Os usuários, o conteúdo inicial e o serviço de onboarding foram comparados no banco descartável. Números abaixo são medianas. A amostra não sustenta p95.

| Métrica | Cache frio, base → candidato | Cache quente, base → candidato |
| --- | ---: | ---: |
| Conteúdo útil | 1.619 → 784 ms | 625 → 532 ms |
| LCP | 1.180 → 620 ms | 192 → 308 ms |
| TTFB | 3 → 3 ms | 3 → 3 ms |
| API, respostas capturadas | 36 → 13 | 33 → 13 |
| Leituras de identidade | 20 → 1 | 15 → 1 |
| HTTP 429, soma de três observações | 0 → 0 | 37 → 0 |
| Recursos listados pelo navegador | 250 → 250 | 250 → 250 |
| Transferência | 2.931.387 → 2.936.999 B | 81.467 → 81.467 B |
| JavaScript transferido | 1.214.326 → 1.215.755 B | 0 → 0 B |
| CLS | 0,000010 → 0,000035 | 0 → 0 |

Na consulta de logs do staging, `self-service-operations` registrou 4.875 respostas 429 e 1.677 respostas 200 na janela consultada. As respostas 200 tiveram mediana de 1.456 ms e p95 de 5.107 ms. As 429 tiveram mediana de 2.627 ms e p95 de 10.236 ms. Esse recorte não foi usado como substituto do comparativo local. A melhora da Home com cache frio coexistiu com LCP mais alto no cache quente.

Uma segunda amostra alternou três pares para cada página, com checkouts distintos da base e do candidato, no mesmo Supabase descartável. A transferência, o CLS, a contagem de recursos, o TTFB, a latência da API e os códigos HTTP por rodada estão em `hom3-performance-por-pagina.json`. Perfil foi repetido com profissional verificado e serviço anunciado. Notificações foi repetida com evento persistido e a lista como marco de leitura. As duas amostras específicas estão em `hom3-performance-perfil-publico.json` e `hom3-performance-perfil-notificacoes.json`.

| Página ou ação | Conteúdo útil frio, base → candidato | Conteúdo útil quente, base → candidato | LCP frio / quente, base → candidato |
| --- | ---: | ---: | --- |
| Home | 1.387 → 771 ms | 674 → 558 ms | 504 → 544 ms / 172 → 192 ms |
| Anúncio | 464 → 405 ms | 196 → 278 ms | 472 → 408 ms / 228 → 276 ms |
| Perfil público | 551 → 528 ms | 295 → 294 ms | 548 → 524 ms / 260 → 292 ms |
| Pedidos | Sem marca na base / 528 ms no candidato | Sem marca na base / 295 ms no candidato | 360 → 492 ms / 212 → 208 ms |
| Mensagens | Sem marca na base / 675 ms no candidato | Sem marca na base / 534 ms no candidato | 568 → 456 ms / 296 → 336 ms |
| Notificações | 469 → 542 ms | 340 → 358 ms | 472 → 324 ms / 244 → 240 ms |
| Confirmação de envio | — | Sem marca na base / 259 ms no candidato | — |

O cenário de envio registrou três respostas 200 e três gravações únicas no candidato. O cenário da Home da segunda amostra reduziu 18 respostas 429 em cache quente para zero. Os resultados locais têm ganhos e regressões de renderização e não certificam o desempenho geral.

Em eventual homologação hospedada autorizada, medir base e candidato em pares alternados, mesmos perfis de rede, navegador, contas e volume de dados. Capturar Home, anúncio, perfil, Pedidos, Mensagens e Notificações, além de abertura de conversa e confirmação de envio. Separar carregamento inicial, reload, cache frio, cache quente e primeira requisição do runtime. Colete pelo menos 30 amostras por cenário antes de comparar p95 e correlacione 429, 401, 403 e 5xx aos logs do gateway, runtime e Supabase. Use apenas dados e pagamentos simulados.

## Corte e reversão

1. Reconfirmar branch de staging, SHA publicado, aliases do frontend e runtime, projeto Supabase `zwkczgewzbsorbrjuzpb`, e guardar deployments ativos. O candidato não inclui migration nova. O histórico de versões usa as colunas de recusa já presentes e a autoridade da migration `20261221180000`, a aprovação versionada já instalada e as permissões existentes. O runtime pode receber a nova leitura de histórico antes de o frontend começar a usá-la.
2. Com autorização específica, preparar frontend e runtime do mesmo candidato. Ativar o runtime e o frontend de forma coordenada. Conferir gateway, autenticação, aprovação, histórico de versões, anexos privados, notificações e ambos os desfechos financeiros. Preservar flags de realtime e dados.
3. Para reverter, restabelecer os aliases anteriores de frontend e runtime e conferir o acesso. Se já houver propostas gravadas pelo candidato, preservar os orçamentos e bloquear novos testes financeiros até disponibilizar a leitura compatível em Mensagens. O frontend anterior espera a mensagem automática legada para apresentar o cartão. O retorno dos aliases não apaga os registros, mas pode ocultar a representação dessas propostas na conversa.
4. No Safari físico, testar login e retomada após suspender o iPad, abrir e recarregar perfil, pedido e conversa, alternar orientação, digitar com teclado virtual, voltar pelo cabeçalho interno e conferir rolagem. Exercitar uma proposta reenviada com PIX de teste e as duas decisões em pedidos diferentes. Verificar anexos das duas partes no Admin. Os logins e o teste físico são do proprietário.

## Ressalvas de validação

As auditorias de duplicação e de candidatos a ativos não usados foram executadas. A auditoria de governança já falhava na base por matriz desatualizada. Também foram reproduzidas na base a divergência textual no teste AUTH-A06, a expectativa antiga de pagamento do teste de contrato de proposta e a autoridade do fixture no teste de cancelamento e contestação. Os testes não foram flexibilizados. O descartável não oferece alguns RPCs e funções auxiliares de moderação, certificações e suporte. Os 404 correspondentes foram registrados.

As alterações são locais nos controladores de autenticação, Mensagens, Comunidades e Admin, no contrato de leitura de pedidos e conversas, nos estilos dos cartões e nas validações direcionadas. Nenhum arquivo foi removido. O impacto visual fica nas superfícies autorizadas de Mensagens, Comunidades, detalhes de Pedidos e publicações.

## Commits

| Commit | Responsabilidade |
| --- | --- |
| `ad7a8df6` | Deduplicação e backoff do onboarding |
| `1547859a` | Inicialização da autenticação em Pedidos e Mensagens |
| `e872c2cf` | Sincronização da aprovação da versão vigente |
| `bf03d878` | Contexto, valores e permissões no Admin de contestação |
| `68d7f3cf` | Título do pedido no histórico administrativo |
| `d84df735` | Rolagem de chat e largura da descrição |
| `8b97652a` | Histórico canônico, cards e resolução na conversa |
| `f0c8ac05` | Rolagem e reações em Comunidades |
| `bc43d7fd` | Largura de publicação e identificação da decisão nas conversas |
| `eab4787b` | Confirmação do encaminhamento após o envio |
| `d11606a9` | Diagnóstico e proposta de homologação do realtime |
| `b19701f5` | Relatório da certificação local |
| `65b2f08d` | Compatibilidade com pedidos cancelados antes de atribuir um profissional |
