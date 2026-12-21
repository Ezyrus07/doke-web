# Validação local dos 12 itens do MVP

Este relatório registra o que foi confirmado e o que ainda impede a certificação integrada. Foram usados contas sintéticas e banco descartável. Não houve publicação nem alteração no staging.

| Item | Causa ou estado de origem | Resultado local e pendência |
| --- | --- | --- |
| MVP-001 — Anúncio intermitente | O provedor API retornava um objeto vazio para a página de detalhe. | Corrigido em 366685b. Regressão automatizada cobre anúncio encontrado, ausente e erro temporário. O contrato antigo ainda falha na asserção de CTA dinâmico. Falta validar Home, URL direta e recarregamento no navegador. |
| MVP-002 — CEP | O orçamento não consultava o CEP informado na conta. | ca820f19 reutiliza o endereço e o serviço de CEP após a sessão confirmar o dono. O contrato do formulário passou. Falta validar preenchimento, edição e troca de contas no navegador. |
| MVP-003 — Local aproximado | O fluxo exige endereço completo no formulário. | Pendente. Ainda é preciso alinhar interface e comando canônico para presencial e remoto e minimizar o que é persistido. |
| MVP-004 — Justificativa da recusa do pedido | O evento canônico grava motivo, autor e data em order_status_history. | Pendente expor o evento nas leituras autorizadas e renderizar em Pedidos e Mensagens após recarregar. |
| MVP-005 — Abrir conversa | Faltava o atalho no sucesso e a API barrava a criação antes do aceite. | ca820f19. No navegador local, a confirmação reaberta por URL abriu a conversa canônica e o recarregamento preservou um único registro. Falta repetir a partir de uma submissão real do formulário. |
| MVP-006 — Contestação antes da conclusão | Um comando antigo permitia ao cliente liberar a retenção. | 3d9f4df3. Banco local confirmou bloqueio para o participante e retenção até a decisão administrativa. |
| MVP-007 — Ações da proposta | A versão precisava acompanhar o comando. | 25073073. Navegador executou recusa. A jornada positiva de aceite e PIX pela interface ainda não foi rodada neste candidato. |
| MVP-008 — Recusa mantém a negociação | A regra anterior cancelava o pedido inteiro. | 25073073. Navegador confirmou pedido aceito após a recusa. Banco local já confirmou nova versão, bloqueio da antiga, PIX único e exclusão mútua entre aceite e recusa. |
| MVP-009 — Conclusão em Mensagens | O fluxo depende dos comandos financeiros compartilhados. | A solicitação de conclusão pelo profissional foi observada na validação local anterior. Falta executar aprovação e avaliação no fluxo positivo integral. |
| MVP-010 — Latência | A causa da demora relatada ainda precisa de medição representativa. | Sem comparação antes e depois. |
| MVP-011 — Semântica da contestação | A opção de encerrar e liberar induzia a uma decisão unilateral. | A ação foi removida em 3d9f4df3. Falta revisar todos os textos e estados com os três papéis. |
| MVP-012 — Administração | Leitura incorreta do retorno e estados simulados ocultavam as contestações. | A leitura e os estados foram corrigidos em 943bf420. O banco local confirmou decisão de reembolso e liberação, idempotência, auditoria e notificações. Ainda falta expor e validar o histórico administrativo completo pela interface. |

## Storage

Teste HTTP anterior confirmou o limite de 5.242.880 bytes e a recusa de tipos declarados TXT e GIF. A configuração do bucket contém limite e lista de MIME. Esse teste e essa configuração não comprovam validação do conteúdo binário, portanto a rejeição com metadados inconsistentes permanece sem certificação.

## Migrations candidatas

- 20261221040000 reserva a decisão ao Admin. Reverter requer uma migration compensatória que restaure a definição anterior. Essa reversão reabre a liberação pelo participante e deve ser tratada como alteração de regra financeira.
- 20261221043000 registra a recusa por versão e protege o PIX de teste. Ela exige as definições de aprovação de proposta por versão e do sandbox financeiro. Antes de aplicação, verificar as definições efetivas no staging, manter o histórico de versões e coordenar o contrato da interface. Reverter por migration compensatória e preservar motivos registrados.
- A ordem acima é a ordem dos candidatos locais. A lista efetiva do staging exige comparação do esquema real e aprovação específica. A migration histórica 20261220144435 implementa recusa com cancelamento integral.

## Escopo desta rodada

366685b altera o provedor de API e acrescenta a regressão de detalhe. ca820f19 altera o orçamento, seu diálogo de endereço e o serviço de conversa. Nenhum arquivo foi removido. O impacto visível é restrito às ações e campos funcionais nos componentes existentes. Nenhum CSS foi editado. Os commits podem ser revertidos individualmente no código.

Passaram a regressão do detalhe API, a auditoria do controlador de detalhe, a auditoria do contrato de mensagens, o contrato do orçamento, a sintaxe e as verificações de diff dos arquivos próprios. O ambiente descartável retornou 404 para a projeção pública de papéis, sem impedir os dois cenários de navegador acima. As jornadas integradas completas e a certificação do staging seguem pendentes.

## Evidências adicionais

- MVP-001. Acesso direto e recarregamento do anúncio publicado passaram no navegador local. O clique na Home segue pendente.
- MVP-002. O formulário preencheu bairro, cidade e UF a partir do CEP da sessão. A consulta ao CEP recebeu resposta de teste determinística. Edição, troca de contas e integração real com ViaCEP seguem pendentes.
- MVP-003 e MVP-004. 7d182ce3 altera a solicitação, o diálogo de endereço, o serviço e a leitura de pedidos. No banco descartável, uma solicitação presencial sem bairro foi recusada, o endereço exato não foi persistido na localização enviada e uma solicitação online ficou sem localização física. O cliente leu o motivo canônico e uma conta alheia não conseguiu lê-lo. Falta conferir a exibição do motivo após recarregar na interface e a submissão pelo formulário.
- MVP-009. O profissional pediu a conclusão pela conversa, o cliente aprovou pela mesma conversa e o banco registrou o pagamento simulado como liberado. A automação de avaliação não conseguiu localizar o controle de nota. A persistência de uma avaliação nessa jornada permanece sem comprovação. Neste cenário o pedido e a etapa financeira foram preparados por comandos do banco.
- MVP-010. 2d9fffa6 retira a geração do link de evidência do caminho que confirma a contestação e bloqueia um segundo comando local em andamento para o pedido. A comparação antes e depois em milissegundos permanece pendente.
- MVP-012. 0917abac exibe os eventos canônicos. No navegador com cliente, profissional e Admin, o caso de reembolso mostrou abertura, resposta e justificativa registrada no histórico. Foram conferidos Pedido, Carteira e avisos dos participantes. A liberação administrativa havia sido confirmada em banco em rodada anterior. Falta conferir o histórico pela interface no cenário de liberação.
- A migration 20261221050000 depende da autoridade que popula o snapshot da versão aprovada, incluindo 156 e a correção 157. Foi aplicada só no banco descartável. A reversão do esquema remove o gatilho e sua função em migration compensatória. Dados descartados pela minimização não são recuperados pela reversão.
- Os commits desta rodada não removem arquivos. As mudanças funcionais aparecem nos componentes existentes, sem alterações de CSS. O lote permanece aberto. Não há cobertura contínua desde a Home até avaliação, comparação quantitativa de latência ou certificação do conteúdo binário dos anexos.
