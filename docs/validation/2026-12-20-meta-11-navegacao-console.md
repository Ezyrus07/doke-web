# Meta 11 — Navegação e console

Base `34d204f8` (ATUAL), com as alterações locais preexistentes presentes na cópia testada. Edge headless, servidor estático em loopback, sessões sintéticas de cliente, profissional e admin, tráfego externo bloqueado. URL direta via navegador. Navegação interna via `DokeNavigate`, incluindo a troca de documento quando o roteador recorre a esse caminho.

## Cobertura

Foram observadas 118 combinações de página, entrada e viewport nas duas rodadas, além dos cinco cliques. Quatro timeouts da rodada sem injeção tinham captura correspondente na primeira rodada.

- 41 arquivos HTML versionados, incluindo autenticação e páginas auxiliares, verificados por URL direta e pelo roteador a 1366×768.
- Nove páginas prioritárias repetidas a 820×1180 e 390×844: início, perfil, pedidos, mensagens, notificações, comunidade, resultados, detalhe do anúncio e ajuda.
- Cinco cliques em links reais da Home chegaram ao destino pelo shell: Resultados, Pedidos, Mensagens, Comunidade e Ajuda.
- `perfil.html` encaminhou a conta sintética para `meu-perfil.html` na rodada inicial. `comunidade-interna.html` sem comunidade selecionada encaminhou para `comunidade.html`.
- A partir da Home, as três subrotas de administração terminaram em `admin.html` na rodada inicial. Iniciando a navegação pelo painel administrativo, as três chegaram ao caminho solicitado. Revisão de anúncio e verificação exigem um ID válido. Operação de pedidos exige a conexão segura.

## Console

| Mensagem observada | Onde e em que condições |
| --- | --- |
| `404 /padrao.css` | `labs/ui-system/index.html`, pela navegação interna. A folha existe em `/labs/ui-system/padrao.css`. |
| `Falha ao carregar CSS essencial` e aviso de fallback | Google Fonts em Mensagens e Pedidos dos protótipos e no laboratório de UI. Também ocorreu para folhas locais em algumas passagens de Carteira, Comunidade, sala de Comunidade, Mensagens, Orçamento, Pedidos e Pagamento profissional. Os avisos de folhas locais variaram entre as rodadas e vieram sem um 404 correspondente. |
| `Cannot read properties of null (reading 'from')` / `(reading 'rpc')` | Home (lista de profissionais) / Comunidade (listagem), respectivamente, com o cliente de dados indisponível. São avisos com exceção capturada. |
| `Autoridade server-side de onboarding indisponível` | Mensagem recorrente do runtime compartilhado com sessão sintética, inclusive quando o HTML de destino abria normalmente. |
| `Falha fechada no guard de autenticação` | Configurações, após o bloqueio do SDK Supabase da CDN. |
| `Cliente Supabase indisponível para a sessão autenticada` | Mensagens, no bootstrap do repositório. |
| `Autoridade server-side de acesso profissional indisponível` | Anunciar serviço e Perfil profissional, no guard ou na inicialização. |
| `Autoridade server-side de revisão profissional indisponível` / `A conexão segura com as operações de pedidos não está disponível` | Painel administrativo / Operação de pedidos. |
| `A versão para análise não foi informada` / `A verificação solicitada não foi informada` | Revisão de anúncio / Verificação administrativa, por URL sem registro selecionado. |
| `Falha ao carregar script opcional` | Ícones Lucide na Home, com a CDN bloqueada. |
| `Autoridade remota do catálogo indisponível em gravação` | Primeira rodada, causada pela tentativa do teste de semear um anúncio via repositório. A segunda rodada removeu essa injeção. |

## Para o Claude

- No desktop, partir da Home e abrir `/labs/ui-system/index.html` via `DokeNavigate`; comparar com a URL direta. A referência relativa `padrao.css` é clonada no documento de origem pelo carregador de folhas do shell, que a resolve como `/padrao.css` antes de trocar a URL. Validar o estilo do laboratório pelos dois caminhos.
- A rodada sem injeção registrou excesso horizontal de 814 px em Login no desktop e de 814, 1360 e 1790 px na entrada interna de Perfil nos três tamanhos. Perfil ainda estava em carregamento nesse ponto. A primeira rodada mediu zero onde houve comparação. Reproduzir em execução isolada e aguardar a estabilização antes de alterar estilos.

## Entrega

- Arquivo alterado: este relatório. Arquivos removidos: nenhum. Impacto visual do commit: nenhum.
- Validações de repositório: auditorias de assets sem uso e de duplicatas executadas. Foram apontados 75 candidatos a desuso e zero grupos duplicados. A auditoria de governança parou na matriz de domínios desatualizada. O diff do relatório passou em `git diff --check`.
- Limites: este teste cobre carregamento e troca de rota em ambiente local sintético. Ficaram fora autenticação real, conteúdo protegido com dados válidos, comportamento hospedado, comparação com baseline visual e clique em todos os controles do site.
- Rollback: reverter o commit deste relatório caso seja necessário retirá-lo do histórico funcional.
