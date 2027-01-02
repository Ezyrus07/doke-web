# Certificação local do MVP — matriz de resultados

Os resultados abaixo são do ambiente descartável, com contas sintéticas. Staging e produção ficam fora desta evidência. A jornada positiva e os cenários negativos de contestação passaram. A certificação do conteúdo binário de anexos continua aberta.

| Item | Causa e correção | Evidência local | Limite da verificação |
| --- | --- | --- | --- |
| MVP-001 — Anúncio | O provedor API retornava um objeto vazio para detalhe. 366685bd passou a consultar o repositório canônico. | Clique na Home, abertura do detalhe e recarregamento no navegador. Regressão do provedor cobre anúncio ausente e falha temporária. | O contrato antigo de CTA dinâmico ainda falha. |
| MVP-002 — CEP | O orçamento avulso consultava apenas endereço salvo. ca820f19 reaproveita o CEP da sessão. | A página avulsa consultou ViaCEP real para 01001-000 e preencheu Sé, São Paulo e SP. | Consulta de CEP no modal do anúncio e troca de contas não foram revalidadas. |
| MVP-003 — Local aproximado | A solicitação expunha dados do endereço completo. 7d182ce3 e af71eadf alinham formulário, modal e banco. | Comando de pedido presencial sem bairro foi recusado. O banco descartou rua, número e CEP dos dados de localização. No online, descartou toda a localização física. Uma solicitação foi enviada pelo modal real. | A jornada remota completa foi validada no comando, não pelo navegador. |
| MVP-004 — Recusa do pedido | A API não projetava o motivo do evento. 7d182ce3 e 74f6f5a6 expõem a justificativa canônica. | O profissional recusou pela interface. O cliente viu o motivo em Pedidos e Mensagens após recarregar. O banco negou a leitura a uma conta alheia. | Testado com uma recusa de pedido, distinta da recusa de proposta. |
| MVP-005 — Conversa após orçamento | O atalho faltava e a API só criava a conversa após o aceite. ca820f19 e af71eadf corrigem as duas entradas. | A confirmação de uma solicitação real abriu sua conversa. O teste anterior de recarregamento confirmou um único registro. | O envio de mensagem antes do aceite continua bloqueado. |
| MVP-006 — Contestação antes da conclusão | O comando antigo permitia liberação pelo cliente. 3d9f4df3 reserva a decisão ao Admin. | O cliente abriu antes da conclusão e o pagamento ficou retido. Banco local confirmou recusa de resolução por participantes e de conclusão ordinária durante a disputa. | Certificação restrita ao sandbox financeiro. |
| MVP-007 — Ações da proposta | A decisão precisava referenciar a proposta vigente. 25073073 vinculou a versão. | A primeira proposta foi paga com PIX de teste na interface. A recusa passou no navegador. A aprovação explícita de uma versão reenviada foi testada no banco. | Falta a sequência de reenviar e aprovar explicitamente na interface de ponta a ponta. |
| MVP-008 — Recusa mantém a negociação | A recusa antiga cancelava o pedido inteiro. 25073073 mantém a negociação e registra a versão. | Navegador confirmou pedido disponível após recusa. Banco confirmou nova versão pelo mesmo preço, bloqueio da versão antiga, corrida aceitar/recusar e PIX único. | O histórico e a corrida foram certificados no banco local. |
| MVP-009 — Conclusão e avaliação | Uma atualização em tempo real podia trocar o objeto usado para abrir a avaliação. ca6bfe37 usa o sucesso do comando. | Profissional pediu conclusão em Mensagens, cliente aprovou e enviou nota. O banco confirmou liberação e uma única avaliação. | O RPC opcional de recomendação de vizinhança estava ausente no stack de teste. |
| MVP-010 — Latência | O feedback esperava a URL assinada da foto. 2d9fffa6 retirou a espera e protegeu o botão contra envio concorrente. | Sete amostras controladas por versão. Mediana de 258,8 ms antes e 106,9 ms depois, com 150 ms simulados para assinar a URL. | A medição isola o fluxo JS; não estima latência real de rede ou de produção. |
| MVP-011 — Semântica | O texto e a ação antiga permitiam interpretar que o participante poderia liberar o valor. 3d9f4df3 removeu essa ação. | Jornadas locais mostram retenção, resposta, encerramento e avisos para cada participante. | Sem alteração de CSS; detalhes de acabamento visual seguem com o Claude. |
| MVP-012 — Administração | A lista interpretava a resposta incorretamente e o histórico não era exibido. 943bf420 e 0917abac corrigem a leitura e mostram eventos canônicos. | Reembolso e liberação com os três papéis. Admin conferiu abertura, resposta e justificativa. Pedido, aviso e carteira reconciliados. | O teste do histórico inclui os eventos persistidos do fluxo principal. |

## Jornadas integradas

- **Positiva:** anúncio publicado → formulário do anúncio → solicitação → abrir conversa → profissional aceita e envia proposta → cliente paga por PIX de teste → profissional pede conclusão → cliente aprova em Mensagens → banco libera o pagamento → uma avaliação persistida. O fluxo da Home até o detalhe passou em um cenário separado.
- **Negativa, antes de pedir conclusão:** abertura, resposta, resolução administrativa nos dois sentidos, histórico, auditoria, avisos e Carteira. Restrições de acesso, retenção e concorrência foram exercitadas no banco descartável.
- **Negativa, depois de pedir conclusão:** abertura pelo cartão de conclusão, resposta profissional, aviso único ao cliente e leitura dos anexos no Admin. Reutilizada evidência local anterior para esse caminho já verificado.
- **Recusas:** cliente recusou proposta sem cancelar o pedido. Profissional recusou pedido com motivo, que continuou visível nas duas páginas após recarregar.
- **Storage:** requisição direta aceitou 5.242.880 bytes e rejeitou um byte a mais, TXT e GIF pelos tipos declarados. JPEG e WEBP válidos abriram no Admin. Isso comprova o limite e a lista de tipos declarados. O bucket e o verificador de caminho consultados não comprovam decodificação do conteúdo no servidor. A validação do conteúdo quando extensão e MIME divergem permanece aberta.

## Ordem de dependências para uma futura aplicação no staging

Esta ordem é um plano condicionado às definições reais e equivalências no banco. Não houve consulta ou alteração no staging nesta rodada.

1. Confirmar a autoridade do comando de pedidos e eventos, incluindo 20260729201000 e as correções correspondentes, e a autoridade de agenda de 20260731123000 quando necessária à jornada. Para a localização, confirmar 156 e 157 e a população do snapshot aprovado antes de ativar o gatilho.
2. Confirmar 20261215233000 para aprovação por versão, 20261215234500 para a projeção administrativa e 20261215235000 para anexos de transações, conforme os objetos e contratos já instalados. Os anexos de contestação têm bucket e regras próprias.
3. Confirmar as operações de contestação e liquidação já instaladas, incluindo 20261212160000, 20261212170000 e 20261217010000. Aplicar somente ausências comprovadas. Depois verificar 20261221013000, 20261221024500, 20261221031500 e 20261221040000, nessa ordem.
4. Coordenar 20261221043000 com o runtime de proposta. A migration substitui o comportamento antigo de recusa e passa a exigir identificação da versão. 20261220144435 implementava cancelamento e não deve ser ativada isoladamente. Confirmar se o legado já existe sob a mesma versão ou outra.
5. Aplicar 20261221050000 depois da autoridade do snapshot. Coordenar com o cliente de orçamento que envia bairro, cidade e UF para serviços presenciais.
6. Confirmar 20261220191446 antes de publicar o código de aviso de Mensagens que depende dela. As demais migrations de 20261220 para anexos gerais, perfil, metadados do pedido e suporte devem ser conferidas pelo respectivo contrato. Não há autorização de aplicação ou publicação embutida neste relatório.

Reverter código por responsabilidade. Para as migrations, preparar reversão compensatória das funções e políticas aplicadas, preservar o histórico financeiro e as versões registradas e retirar o gatilho de localização se necessário. Dados descartados pela minimização não são recuperados pela reversão.

Commits desta rodada: ca6bfe37 (avaliação), af71eadf (modal do anúncio) e 74f6f5a6 (motivo no cartão). Nenhum arquivo foi removido e não houve ajuste em CSS, push, publicação ou escrita no staging. A auditoria geral de governança permanece bloqueada pela matriz desatualizada.

## Revalidação local e reconciliação do staging

Consultas somente leitura ao histórico e aos catálogos do projeto zwkczgewzbsorbrjuzpb. A presença de uma versão foi confrontada com assinaturas, colunas, gatilhos e políticas. A tabela indica ordem de dependência e verificação, sem autorização de execução.

| Ordem | Migration do repositório | Evidência no staging e decisão | Dependência, risco e reversão |
| --- | --- | --- | --- |
| Base | 156 e 157 | Constam sob 20260728021551 e 20260728022158. Função e gatilho de snapshot presentes. Não reaplicar. | Pré-requisito de 20261221050000. Reverter a base afetaria a autoridade da versão aprovada. |
| Base | 20260729201000 | Consta sob 20260729193346. Comando canônico de criação presente. Não reaplicar. | Fundamento de Pedidos e histórico. Preservar comando e trilha de eventos. |
| Base | 20260731123000 | Mesma versão registrada. Não reaplicar. | Autoridade de reservas. Não retirar enquanto houver fluxos dependentes. |
| Base | 20261215233000 | Consta sob 20261220202748. Tabela privada e RPC de aprovação por versão presentes. Não reaplicar. | Pré-requisito de 20261221043000. Preservar recibos de aprovação. |
| Base | 20261215234500 | Mesma versão registrada. Não reaplicar. | Projeção administrativa de pedido e contestação. |
| Base | 20261220140000 | Consta sob 20261220202923. Gatilho de metadados presente. Não reaplicar. | Mantém a origem dos metadados de ciclo de vida no servidor. |
| Base | 20261220144435 | Consta sob 20261220202809. RPC antiga de dois argumentos presente. Substituir por 20261221043000 quando autorizado. | A regra antiga cancela o pedido. Evitar reativá-la ao reverter o cliente. |
| Base | 20261220191446 | Consta sob 20261220202906. Função e gatilho em messages presentes. Não reaplicar. | A dependência do aviso de Mensagens existe no esquema. |
| 1 | 20261221013000 | Ausente. A abertura atual não promove o pedido para disputado na RPC consultada. | Depende de pedidos, pagamentos e disputas. Conferir sua transição e retenção na mesma transação. Reverter restaurando a definição anterior, sem reescrever casos em andamento. |
| 2 | 20261221024500 | Ausente. Função e gatilho de resposta na Carteira ausentes. | Depende de payment_disputes, notificações e preferências. Conferir um único aviso. Reverter por remoção compensatória do gatilho e da função e preservar avisos já gravados. |
| 3 | 20261221031500 | Política específica ausente. Uma política já permite leitura a participantes e suporte/Admin. | Comparar o alcance efetivo e confirmar se a política adicional é necessária. Se aplicada, remover apenas a política adicionada na reversão. |
| 4 | 20261221040000 | Ausente. O corpo de withdraw_contest ainda contém a liberação unilateral. | Aplicar antes de publicar a interface correspondente. Reversão pelo corpo anterior reabre a regra antiga, portanto exige decisão explícita sobre o fluxo financeiro. |
| 5 | 20261221043000 | Ausente. Sem colunas de recusa, assinatura por orçamento ou comando delegado de pagamento. | Depende da aprovação já instalada, RPC legada e sandbox financeiro. Coordenar com o runtime que envia o orçamento. O controle de aprovação explícita testado permanece local. Reversão coordenada para aplicação e RPCs. Preservar as versões e razões gravadas. |
| 6 | 20261221050000 | Ausente. Gatilho de localização aproximada ausente. | Depende do snapshot aprovado e do formulário que envia bairro, cidade e UF. Clientes antigos podem receber recusa. Reverter retirando o gatilho e a função. Dados minimizados não retornam. |
| Separado | 20261215235000 e 20261220120000 | Versões ausentes. O esquema tem armazenamento e políticas antigas, sem o gatilho de associação de anexos confirmados. | Confirmar dependências de armazenamento e runtime antes de habilitar uploads assinados. Reverter restaurando políticas e RPCs anteriores e preservando objetos já confirmados. Estas migrations não certificam o conteúdo de order-evidence. |
| Separado | 20261220130000 | Ausente. Tabelas de perguntas e certificados presentes, função certificate_file_is_linked ausente. | Depende das tabelas e políticas de certificados e do fluxo de perguntas. Reverter restaurando as políticas e a função de pergunta anteriores. |
| Separado | 20261220142638 | Ausente. A função de abertura de chamado não projeta aviso na definição consultada. | Depende de suporte e notificações. Reverter restaurando a função de abertura anterior, preservando chamados e avisos. |

### Quatro pendências

- **CEP no modal.** 17e531a passou no navegador local com ViaCEP real para 01001-000, preenchendo Sé, São Paulo e SP após abrir o orçamento pelo anúncio.
- **Proposta reenviada.** de9064d remove a janela em que o botão de recusa estava disponível antes de carregar a versão. Recusa, reenvio e aprovação explícita da nova versão passaram pelo navegador com a configuração local.
- **Latência.** O navegador, com requisições reais ao Storage e à API locais, registrou 420 ms antes e 321 ms depois, uma amostra por versão. O upload oscilou de 239 ms para 104 ms, por isso a diferença total não mede o efeito isolado do código. A assinatura deixou o caminho de confirmação, de 23 ms na amostra anterior para nenhuma requisição de assinatura na nova.
- **Conteúdo dos anexos.** Continua sem certificação de validação binária. O staging confirma bucket privado, 5 MB e lista declarada de JPEG, PNG e WEBP. A revisão de catálogo não comprova que os bytes são decodificados.

Veredito local condicionado. Os fluxos registrados ficaram validados no alcance descrito, com conteúdo binário dos anexos em aberto. O lote ainda não reúne evidência suficiente para certificação integral. As alterações preexistentes foram preservadas. Nenhum CSS foi modificado, nenhum arquivo foi removido e não houve push, publicação ou escrita no staging.

Na sequência com aprovação explícita da nova versão, a interface confirmou a aprovação e apresentou o estado “Aguardando cobrança”. Esse cenário não percorreu uma nova cobrança por PIX. O PIX da primeira proposta e o pagamento da proposta substituta no banco continuam sendo evidências distintas.

## Revisão do candidato de 26 commits e política de evidências

O intervalo do upstream até 50775cd2 contém 26 commits e 50 arquivos. Revisei a lista de commits, o diff acumulado e as alterações transversais de Carteira, notificações, Mensagens, Pedidos, Admin e sandbox. O diff contém código e testes dos fluxos autorizados, migrations do lote e relatórios. Não contém CSS, remoções, alterações de configuração de publicação ou mudanças de dependências. As alterações preexistentes da árvore de trabalho, inclusive CSS e issue-report-dialog.js, ficaram fora do intervalo. Passaram git diff --check e git fsck --connectivity-only.

A reconciliação somente leitura de 20261221031500 confirmou três predicados efetivos no staging:

- A política existente de storage.objects consulta orders e inclui um teste de suporte/Admin.
- A RLS de leitura de orders só expõe a linha ao cliente ou ao profissional do pedido. Portanto o teste de suporte/Admin no Storage não abre o objeto de um pedido alheio à equipe.
- A RLS de payment_disputes inclui suporte e Admin. A 20261221031500 cria um caminho por essa tabela, limitado ao objeto cujo caminho exato está registrado na contestação, com pasta do participante correspondente. Isso confere o acesso administrativo necessário e não acrescenta leitura para anexos soltos ou outros papéis.

A ordem recomendada para o lote, sujeita a autorização, é 20261221013000 → 20261221024500 → 20261221031500 → 20261221040000 → 20261221043000 → 20261221050000. A política 20261221031500 deve entrar uma única vez e manter a política existente para participantes. A reversão dessa migration remove somente order_evidence_dispute_staff_select. Dependências, riscos e reversões das outras cinco constam na tabela acima. Migrations historicamente equivalentes e as frentes de perfil, suporte e anexos gerais ficam fora dessa aplicação.

O Storage ainda aceita uploads diretos dos participantes e sua configuração declara tipos MIME. A checagem do caminho associado à contestação verifica o objeto e seu vínculo, sem decodificar seus bytes. Assim o item de validação binária permanece em aberto e impede o veredito de certificação integral. A autorização para escrita, push e deploy permanece pendente.

A pendência de PIX da proposta reenviada foi concluída em 8220523. O recibo da versão aprovada agora oferece ao cliente o checkout de teste com o orçamento específico. O teste pelo navegador recusou a primeira versão, enviou outra de R$ 130,00, aprovou a nova e pagou pelo PIX simulado. O banco confirmou pedido em andamento, pagamento retido, referência à versão aprovada, uma versão recusada e um único pagamento. O contrato de pagamento e a sintaxe passaram. Para reverter esta correção local, reverter 8220523 preserva os demais comandos e registros.

## Fechamento local da validação binária

**Veredito do bloqueador: aprovado para novos anexos no ambiente local.** O cliente envia os bytes à Edge Function order-evidence-upload, usando a sessão de quem envia. O servidor confirma o vínculo e o estado do pedido antes de decodificar. O ImageMagick WASM, única dependência nova e fixada no lockfile, decodifica PNG, JPEG e WEBP com limites de memória e dimensões, reencoda a imagem e remove metadados. O nome e o tipo gravados são derivados da imagem validada. O limite de 5.242.880 bytes vale para a entrada e a saída. O bucket novo é privado e a autoridade financeira só vincula evidências dele.

Arquivos rejeitados ficam fora do Storage. O reenvio dos mesmos bytes usa um caminho estável por pedido e conta, sem sobrescrever o objeto nem criar uma segunda cópia. A gravação direta por usuário autenticado foi negada tanto no bucket histórico quanto no verificado. Os participantes mantêm a leitura de evidências verificadas do pedido. Suporte e Admin leem apenas objetos referenciados pelos caminhos exatos do relato e da resposta. A conta alheia ficou sem acesso.

| Verificação local | Resultado |
| --- | --- |
| Decodificação efetiva | PNG, JPEG e WEBP válidos. JPEG cujo cabeçalho HTTP declarava PNG foi armazenado como JPEG. A requisição não transmite o nome do arquivo. |
| Rejeição | Arquivo truncado e PNG com estrutura corrompida recusados. Corpo acima de 5 MB recebeu HTTP 413. Arquivo inválido recebeu HTTP 422. |
| Controle do Storage | Upload direto de imagem válida recusado nos dois buckets. Reenvio dos mesmos bytes retornou o mesmo caminho. Nenhum objeto inválido foi persistido. |
| Vínculo e permissões | Abertura e resposta pela função financeira aceitaram as fotos verificadas. Admin abriu as duas no navegador. A equipe não leu a foto antes do vínculo e conta alheia continuou sem acesso. |
| Desempenho | Upload HTTP local de imagens de 800 × 600 levou 136–200 ms na execução integrada. A decodificação e reencodificação JPEG de 12 MP levou 392–557 ms em três amostras locais. Essas medidas não estimam a latência ou o consumo de recursos do Edge hospedado. |

### Ordem de aplicação e reversão atualizadas

Ordem do lote para uma futura execução autorizada: 20261221013000 → 20261221024500 → 20261221040000 → 20261221043000 → 20261221050000 → 20261221053000. A 20261221053000 instala no bucket verificado as restrições de leitura da equipe da 20261221031500, que fica dispensada numa aplicação nova. Se a 20261221031500 já tiver sido aplicada, a 053000 retira apenas sua política do bucket histórico. A nova migration precisa da autoridade de evidências e do bucket privado originais. Preparar e verificar a função nova com seu WASM antes de coordenar a troca de esquema e cliente, pois o cliente antigo perde a escrita direta quando o esquema muda.

O bucket histórico permanece intacto, mas seus objetos não voltam a ser entregues como evidências verificadas. Anexos históricos ficam indisponíveis pela nova interface até revalidação sob autorização específica. URLs históricas já assinadas podem permanecer válidas até expirar. Uma reversão segura preserva o bucket verificado e seus vínculos e mantém a escrita direta fechada. Se houver necessidade de retirar o novo cliente ou a função, pausar novos uploads até restaurar um caminho de validação. Restaurar as políticas antigas reabriria a entrada de bytes sem validação e não é a reversão recomendada.

Arquivos alterados: repositório de finanças, Edge Function e lockfile, testes de imagem, upload e acesso às evidências, migration 20261221053000 e este relatório. Nenhum arquivo removido ou CSS alterado. Empacotamento e desempenho no Edge hospedado, revalidação de anexos históricos e revogação antecipada de URLs históricas ficam sem verificação. Nenhuma escrita no staging, push ou publicação foi feita.

## Bundle compacto de order-evidence-upload

O ESZIP de referência media 40.633.190 bytes. O pacote npm do decoder incluía duas variantes de WASM, com 15.647.232 e 16.029.589 bytes. Apenas a primeira é usada. O restante inclui os módulos do decoder, do SDK Supabase e os dados do contêiner ESZIP. O wrapper UMD e a variante x64 não são necessários para esta função.

A solução conserva o ImageMagick WASM 0.0.47, suas licenças e os mesmos limites do decoder. O binário usado é o mesmo byte a byte após descompressão e fica em um módulo gzip/base64. Uma tentativa com arquivo estático gerou um ESZIP menor, mas a execução isolada falhou ao localizar o arquivo. Incorporar o binário ao módulo eliminou a dependência de um caminho de arquivo no runtime. O SDK Supabase permaneceu no lockfile. Não foi preciso trocar de biblioteca nem passar o corpo de até 5 MB pelo backend Node.

| Verificação | Resultado |
| --- | --- |
| Bundle real | 15.583.816 bytes, redução de 61,6%. SHA-256 38d14ebbe58d037c00655c6f62fd427d2b4590083446b9b84bfa5e2df63dc998. Gerado com Supabase Edge Runtime v1.74.2. |
| WASM empacotado | Um ESZIP de teste montado sem acesso às fontes decodificou PNG, JPEG e WEBP válidos e recusou as três amostras truncadas. |
| Regressões HTTP e banco | Aceitou PNG, JPEG e WEBP. JPEG com MIME de PNG foi identificado pelos bytes. Imagem corrompida, payload acima de 5 MB, conta alheia e upload direto foram recusados. O reenvio usou o mesmo objeto. A equipe leu as fotos vinculadas. Passaram os testes de RLS, contrato e decodificador. |
| Desempenho | No Edge Runtime local, amostras de 800 × 600 levaram cerca de 433 ms na primeira decodificação e 80–155 ms com decoder aquecido. A integração HTTP local mediu 430 ms no primeiro upload e 175–274 ms nos uploads válidos seguintes dessa rodada. Sem estimativa de desempenho hospedado. |

O artefato cabe no limite de 20 MB de empacotamento local. O limite de 5 MB para empacotamento pela API do Supabase ainda impede esse caminho. Uma publicação futura deve usar a CLI com Docker. A ordem das migrations e a preservação do bucket histórico continuam iguais. Não foram aplicadas migrations nesta rodada, nem realizados push, publicação ou alterações no staging. A reversão local consiste em reverter este commit. Isso volta à implementação anterior e ao bundle que excede o limite.

## Correção do bloqueio de aprovação em staging

O candidato 28f7283a tinha dois bloqueios independentes. O serviço de pedidos habilitava a aprovação apenas com uma opção local, e o gateway de staging não aceitava POST /orders/:id/proposal/approve. Esta correção habilita o comando canônico quando a autoridade de pedidos é a API de staging ou a API local em loopback, libera somente essa rota no gateway e bloqueia o checkout se a resposta atual do pedido não confirmar a aprovação do mesmo orçamento. A aprovação não movimenta valores. A retenção continua sendo resultado do comando financeiro, com as verificações originais no banco.

### Evidência integrada

Navegador local com runtimeConfig.environment igual a staging, dataProvider igual a api, endpoint /api/staging-gateway e sem a opção de aprovação exclusiva do loopback. O gateway real encaminhou para o servidor HTTP real do runtime, que conferiu o contrato e a impressão digital do release, a sessão e os comandos no Supabase descartável. Os sockets e as chaves públicas apontaram apenas para a infraestrutura local. O transporte local do sandbox chamou a RPC financeira real no banco descartável.

- A primeira proposta foi recusada pela interface e o pedido continuou aceito.
- O profissional reenviou uma proposta de R$ 130,00. O cliente aprovou no gateway de staging, que respondeu com a impressão digital do release. O banco registrou uma aprovação e nenhum pagamento.
- Após recarregar a conversa, o cliente executou o PIX simulado. O banco registrou um único pagamento sandbox_pix, retido, com o valor de 13.000 centavos e a referência exata da versão aprovada.
- Passaram os testes do gateway, do contrato de pagamento, da sintaxe dos quatro arquivos JavaScript modificados, do contrato da API de pedidos e da API da Carteira.

### Verificação direcionada dos 12 itens

| Itens | Evidência e divergência de configuração |
| --- | --- |
| 001–003. Anúncio, CEP e endereço | A leitura do detalhe usa o repositório canônico; o CEP depende da sessão e da consulta postal. A autoridade remota do staging não deve receber o fallback de anúncios local. O formulário usa a criação permitida no gateway e o filtro de localização permanece no banco. Revisão de código, sem repetir a jornada já certificada localmente. |
| 004–005. Motivo da recusa e conversa | O motivo vem da leitura de pedido e a criação de conversa tem rota no gateway. A conversa canônica foi aberta e recarregada na integração desta rodada. O cenário de recusa do pedido pelo profissional não foi repetido. |
| 007–008. Proposta e negociação | Recusa, reenvio, aprovação e pagamento da versão vigente passaram pelo caminho de staging no ambiente descartável. O bloqueio original está corrigido. |
| 009. Conclusão e avaliação | Conclusão e aprovação financeira usam a Edge Function do sandbox; avaliação usa a tabela autorizada. Nenhuma nova condicional de ambiente foi introduzida. A jornada positiva anterior já exercitou essas ações no ambiente local. |
| 006 e 010–012. Contestação, anexos e Admin | O envio validado e o fluxo financeiro do cartão usam Edge Functions. A Carteira API usa rotas de abertura e resposta de disputa, e Admin usa rotas de reembolso, liberação e auditoria. O gateway de staging reprovou essas rotas com DOKE_GATEWAY_ROUTE_FORBIDDEN no teste local direcionado. A leitura de um aviso por POST também foi bloqueada. O proxy direto usado em rodadas locais anteriores não exercitava essa lista. Estes bloqueios são distintos da aprovação de proposta e não foram alterados neste commit. |

### Migrations e corte

As seis migrations seguem sem alteração, na ordem 20261221013000 → 20261221024500 → 20261221040000 → 20261221043000 → 20261221050000 → 20261221053000. O banco descartável confirmou os comandos de disputa e resposta, a exigência de decisão administrativa, as RPCs versionadas, a exigência de aprovação antes do pagamento da proposta reenviada, a função de localização aproximada e o bucket privado de evidência verificada com 5 MB. A 20261221031500 segue incorporada pela última migration.

Este commit é compatível com as seis migrations no fluxo de propostas demonstrado. O corte integral permanece suspenso por causa das rotas bloqueadas no gateway. Antes de autorizar outro corte, resolver e validar o caminho de Carteira, Admin e avisos no gateway real, atualizar para o novo SHA e reconfirmar os alvos. Manter a janela coordenada para os aliases da branch, a reversão anterior e o teste obrigatório de decodificação WASM hospedada com contas autorizadas. A Edge Function order-evidence-upload já publicada não foi alterada. Nenhum CSS, migration, push ou deploy foi feito nesta rodada. Para reverter este ajuste local, reverter somente o commit de aprovação por versão e preservar a autoridade financeira do banco.

## Reconciliação do gateway para o corte de staging

Os 403 com código `DOKE_GATEWAY_ROUTE_FORBIDDEN` ocorriam antes do runtime. A lista explícita não incluía abertura e resposta de contestação, reembolso, liberação, marcação de aviso ou o histórico financeiro. Dispensar um aviso e marcar todos como lidos tinham o mesmo bloqueio. O gateway permite oito operações identificadas pelo registro de rotas, com os respectivos métodos e caminhos exatos. Autenticação, origem, branch, restrição de métodos, limite de corpo e restrição de loopback continuam valendo. Criação administrativa de avisos, escrita genérica de status e operações de saque continuam fechadas pelo gateway.

| Operação | Autoridade exercitada |
| --- | --- |
| `POST /disputes` e `POST /disputes/:id/respond` | Cliente do pedido e profissional da contestação, respectivamente. O banco valida o vínculo do pagamento e da conta. |
| `POST /admin/disputes/:id/refund`, `POST /admin/disputes/:id/release` e `GET /admin/audit-events` | Admin e suporte ativos. A decisão exige justificativa e permanece nas RPCs financeiras já existentes. O histórico e as transações consultados pelo painel mantêm escopo de equipe. |
| `POST /notifications/:id/read`, `POST /notifications/:id/dismiss` e `POST /notifications/read-all` | Sessão do proprietário, com RLS. Dispensar grava nas colunas autorizadas, sem atualizar o JSON do aviso. A listagem e a consulta individual projetam o pedido, a conversa e o link canônicos. |

Com o acesso global de serviço desligado, o runtime usa `DOKE_ENABLE_DISPUTE_SERVICE_ROLE=1` exclusivamente no preview da branch de staging. O acesso elevado fica limitado aos comandos e às leituras administrativas acima e requer o papel ativo já previsto no contrato. A aprovação da proposta usa a opção existente de decisão de pedidos para persistir idempotência e auditoria, enquanto o comando de aprovação continua na sessão do cliente. Nenhum grant ou regra financeira do banco mudou.

O teste de contrato executa o provedor da interface e confronta 26 pares de método e caminho com o gateway real e o registro do runtime. Verifica também a rejeição sem sessão. A integração usou o provedor HTTP da interface com configuração `staging`, o gateway e o runtime Node reais, tokens do Auth local e o PostgREST do banco descartável já preparado com as seis migrations. A impressão digital do runtime esteve presente nas respostas encaminhadas. O PIX simulado usou o transporte local para a RPC financeira existente.

- As duas jornadas criaram pedido e conversa, exigiram aceite antes de enviar mensagem, recusaram a versão inicial, reenviaram, recusaram aprovação da versão antiga e retiveram um único PIX de R$ 130,00 a partir da versão aprovada.
- O cliente abriu contestação de forma idempotente, o profissional vinculado respondeu, o Admin reembolsou um caso e o suporte liberou o outro. Pedido, pagamento, recebível, saldo, eventos e auditoria foram conferidos. A resposta gerou um aviso com link para o pedido. Leitura, descarte e marcação em lote confirmaram o escopo do dono.
- Sessão ausente, contas alheias e combinações de papéis indevidas foram recusadas no gateway, runtime ou banco conforme o caso. Participantes não puderam decidir nem consultar auditoria. Nem Admin nem suporte puderam marcar ou dispensar aviso alheio pelos comandos de proprietário.
- A jornada de liberação também passou no navegador local com cliente, profissional e Admin, mantendo as abas de Pedidos, Mensagens e Admin abertas durante a contestação. A resposta apareceu no painel, o repasse final do cenário foi R$ 118,75 e os avisos apareceram nas contas participantes. O banco descartável não serve algumas funções de moderação e verificação consultadas pelo painel. Os 404 desses recursos ficaram fora da certificação do gateway.

### Corte e reversão

1. Com autorização, reconfirmar o SHA deste lote, branch, projeto Supabase `zwkczgewzbsorbrjuzpb`, deployments ativos, aliases automáticos, possibilidade de reversão e ausência de vínculo com produção. Preparar o runtime de preview com `DOKE_ENABLE_DISPUTE_SERVICE_ROLE=1`, a chave de serviço existente somente no servidor e as opções atuais de decisões de pedidos e mensagens. Verificar os alvos antes de permitir que o push troque aliases.
2. Manter a ordem reconciliada `20261221013000 → 20261221024500 → 20261221040000 → 20261221043000 → 20261221050000 → 20261221053000`. A última incorpora a política da `20261221031500`. Verificar cada migration e coordenar a ativação dos deployments do frontend e runtime do mesmo SHA dentro da janela de incompatibilidade.
3. Confirmar a impressão digital, o WASM hospedado, os anexos autorizados e inválidos, e a jornada com contas de cliente, profissional e equipe. Se um teste crítico falhar, restaurar os aliases e a configuração do runtime anterior, preservar os objetos históricos e os vínculos verificados e pausar uploads até restabelecer a validação. Não reabrir a escrita direta no Storage.

Arquivos alterados neste lote pertencem ao gateway, runtime, serviços de Carteira e notificações, testes e este relatório. Nenhum removido. Sem alteração visual esperada. Não foram feitas escritas remotas, mudanças de migrations ou na Edge Function publicada. A homologação hospedada, a interface completa com os papéis no staging e os fluxos alheios aos 12 pontos não foram executados. A auditoria de governança parou na matriz de domínios preexistente desatualizada. A auditoria de ativos não usados terminou com 75 candidatos, sem remoções, e a de duplicados encontrou zero grupos.

## Autoridade definitiva para decisões de contestação

A regra atual substitui a autoridade de decisão do suporte registrada no teste do candidato anterior. Somente o administrador ativo decide reembolso ou liberação. O suporte continua consultando casos, histórico, auditoria e evidências previamente vinculadas dentro de suas permissões. O painel só apresenta as ações financeiras a administradores. O método, o caminho e a assinatura da RPC são os mesmos.

A migration `20261221060000_dispute_admin_only_settlement` transfere a implementação de liquidação para uma função privada sem execução por `service_role`. A entrada pública conserva o grant exclusivo de `service_role` e verifica o papel e o estado do ator no banco antes de delegar. O bloqueio compartilhado da linha do ator mantém a autoridade válida até o fim da decisão. A Edge financeira existente já traduz `DOKE_FINANCIAL_ROLE_REQUIRED` em 403, por isso este lote dispensa a republicação dela e da Edge de anexos.

No preview da branch autorizada, `DOKE_ENABLE_DISPUTE_SERVICE_ROLE=1` ativa apenas os escopos necessários e inibe o modo global mesmo se `DOKE_ENABLE_SERVICE_ROLE` estiver configurado por engano como 1. O plano mantém `DOKE_ENABLE_SERVICE_ROLE=0`. O suporte recebe o cliente elevado somente onde já precisa consultar o caso, sem autorização para os comandos de decisão.

Regressão focada no gateway, no runtime real e no Supabase descartável. O Admin concluiu um reembolso e uma liberação. Suporte, cliente, profissional e Admin suspenso receberam 403, inclusive com papel de Admin enviado no corpo. A chamada de serviço que reproduz a fronteira da Edge recebeu 403 para o ator de suporte. A sessão comum não executou a RPC e a credencial de serviço não tem grant nas duas funções privadas. O pagamento ficou retido até a decisão legítima, que registrou um único evento de auditoria. O suporte leu o caso, histórico, auditoria e evidências vinculadas pela política real de Storage. Um cliente alheio não leu as evidências. Passaram também os testes de contrato e de escopo do runtime. A Edge hospedada e o clique no painel não foram retestados nesta rodada.

No corte autorizado, aplicar as seis migrations acima na mesma ordem e acrescentar `20261221060000` depois de `20261221053000`, antes de ativar frontend e runtime. Verificar que a entrada pública exige Admin ativo e as duas funções privadas estão sem grant para o papel de serviço. Se o frontend ou runtime precisarem voltar ao deployment anterior, conservar a nova proteção de banco. Se for preciso pausar decisões durante a reversão, fechar a rota ou remover temporariamente o grant do ponto de entrada, mantendo a trava de administrador e os anexos existentes. Nenhuma escrita remota ocorreu.
