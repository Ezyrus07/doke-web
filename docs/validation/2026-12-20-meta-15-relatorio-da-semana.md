# Meta 15 — Relatório da semana

As 14 metas anteriores ficaram registradas em commits. A jornada principal passou de ponta a ponta pela interface local, com duas contas autenticadas e PIX de teste. A revisão encontrou e corrigiu problemas de telemetria, avisos, permissões e validação dos dados enviados pela tela. A varredura de botões foi parcial. A evidência desta semana vem dos ambientes locais descritos em cada meta.

## Feito e commits

| Dia | Meta | Resultado registrado | Commit |
| --- | --- | --- | --- |
| 1 | [1. Jornada principal](2026-12-20-jornada-principal.md) | Pedido → proposta → PIX de teste → conclusão → aprovação → avaliação publicada. PIX de R$ 125,00 liberado e R$ 118,75 creditados na Carteira. | `3586c094` |
| 1 | [2. Correções do fluxo](2026-12-20-jornada-principal-correcoes.md) | Corrigidos o vínculo da telemetria ao pedido e a tentativa de emitir aviso de proposta pela rota indevida. As duas regressões passaram, e o cliente recebeu um único aviso. | `8f78749a` |
| 2 | [3. Contestação](2026-12-20-contestacao.md) | Abertura, resposta e decisão autorizada por funções locais. Conferidos liberação, reembolso e efeitos em pagamentos, recebíveis e Carteira. | `349334aa` |
| 2 | [4. Cancelamento e recusa](2026-12-20-cancelamento-e-recusa.md) | Dez etapas e 30 tentativas de cancelamento. Depois do PIX retido, os comandos foram bloqueados. A recusa após aprovação registrada revelou uma divergência. | `fc07a7f0` |
| 2 | [5. Repetição](2026-12-20-repeticao-de-acoes.md) | Clique duplo na interface, chamadas concorrentes e reenvio após timeout simulado. Cada ação produziu um único efeito de pagamento, aprovação e avaliação. | `3e52b2ed` |
| 3 | [6. RLS de transações](2026-12-20-rls-transacoes.md) | Revisados pagamento, pedidos, mensagens e anexos. Restringida a escrita direta de metadados de anexos de mensagens e removida uma função pública antiga, com regressões locais. | `158f74d5` |
| 3 | [7. RLS de perfil, notícias, comunidade e suporte](2026-12-20-rls-perfil-comunidade-suporte.md) | Revisados os cinco domínios. Corrigidos o período do limite de perguntas removidas e a exclusão da foto vinculada ao certificado, com testes SQL e do componente. | `08e2e258` |
| 3 | [8. Chaves e entradas da tela](2026-12-20-chaves-e-validacao-de-entradas.md) | Varredura por formatos conhecidos sem segredo detectado nos 3.591 arquivos de texto rastreados. Banco passou a filtrar metadados reservados do novo pedido. Testes locais verificaram valores, método e pré-condições de estado. | `0c8b1c84` |
| 4 | [9. Diagnóstico dos testes](2026-12-20-diagnostico-testes.md) | Seis grupos revisados. As falhas reproduzidas apontaram expectativas antigas ou fixtures incompletas. Passaram 25 testes Playwright complementares, além dos recibos em navegador. | `13bc1ebe` |
| 4 | [10. Migrations de proposta e anexos](2026-12-20-migrations-proposta-e-anexos.md) | Comparação somente leitura em dois bancos locais. `20261215233000` ausente no esquema efetivo de ambos. Os objetos relevantes de `20261215235000` já estavam presentes. | `34d204f8` |
| 4 | [11. Navegação e console](2026-12-20-meta-11-navegacao-console.md) | 41 HTMLs, 118 combinações por URL e roteador, cinco cliques reais e console registrado. Replicadas nove páginas prioritárias em tablet e celular. | `56595c76` |
| 5 | [12. Aviso à equipe](2026-12-20-meta-12-aviso-de-chamado.md) | Abrir chamado gera um aviso interno por integrante ativo da equipe, exclui o autor e inclui link para o chamado. Teste no banco passou com rollback. | `cb2a7658` |
| 5 | [13. Preferências de notificação](2026-12-20-meta-13-preferencias-notificacao.md) | Testados os controles de Configurações no navegador local. Avisos da Home e resumo passaram a respeitar preferências, e a deduplicação foi corrigida. | `786494dc` |
| 5 | [14. Botões](2026-12-20-meta-14-botoes.md) | 320 acionamentos programáticos em 28 páginas no desktop e nove no celular, mais nove cliques reais dirigidos e 12 testes Playwright. Desativados compartilhar anúncio, emoji da sala e o atalho sem ação na tela de erro administrativa. | `1799623b` |

A Meta 1 teve etapas intermediárias registradas em `38e3c317`, `96d48712`, `c709e6f6` e `6ac8223f`. O resultado final está em `3586c094`. A Meta 15 é o commit que adiciona este relatório.

## Ficou pendente

- **Recusa depois da aprovação.** Em Mensagens, a recusa fica bloqueada quando a aprovação já é reconhecida. A chamada direta ao serviço aceitou recusar um pedido ainda em `quoted` com aprovação persistida. O cenário cancelou o pedido sem movimentação financeira. Falta alinhar a regra no serviço e retestar.
- **Implantação e histórico.** Alinhar o esquema de criação e envio de proposta antes de decidir a aplicação de `20261215233000` nos ambientes de destino. Conferir o histórico antes de qualquer operação com `20261215235000`; os objetos já existem nas duas cópias consultadas. O ciclo de anexos assinados segue desativado na configuração registrada na Meta 10. As migrations das correções e do aviso de chamado tiveram validação local; o rollout hospedado ficou fora.
- **Upload de chamado encerrado.** O relatório da Meta 12 reproduziu a aceitação indevida em uma montagem que ficou sem `20261219240000_support_upload_open_only.sql`. A migration já está no repositório em `7d634a4d` e exige chamado aberto na política de upload, compatível com o resultado da Meta 7. A confirmação que falta é a presença da política em cada ambiente de destino e a regressão com a montagem completa usada na Meta 12.
- **Testes e ambiente.** As expectativas antigas da Meta 9 continuam registradas, incluindo a marca Doke no teste de notificações. A auditoria geral nas rodadas finais parou na matriz de domínios desatualizada. A cópia reduzida registrou dependências auxiliares ausentes e falhas de bootstrap no console; a lista por página está nas metas 2 e 11.

## Não testado nesta semana

- PIX real, provedor externo, função Edge hospedada e efeitos financeiros em staging ou produção. A aprovação de uma versão em ação separada foi verificada por SQL na Meta 5; a jornada da interface aprovou no ato do pagamento.
- Contestação completa pela interface e cancelamento de reserva canônica. As metas 3 e 4 validaram banco, comandos e, na recusa, o serviço local.
- Upload/download efetivo de bytes por URL assinada no Storage, envio real de documentos e aprovação KYC por conta de admin no ambiente hospedado. A checagem de segredos ficou nos formatos conhecidos dos arquivos rastreados; histórico Git e artefatos publicados ficaram fora.
- Recebimento e clique no aviso de novo chamado pela interface com dados reais, push, permissão real do sistema operacional e áudio físico. A Meta 13 exerceu a ponte de navegador com a API do sistema simulada.
- Cobertura integral dos botões com dados e papéis válidos, em especial nos quatro painéis administrativos, salas, conversas e orçamentos. As 118 observações de navegação medem troca de rota e carregamento; a cobertura de conteúdo protegido e a comparação com o baseline visual permanecem separadas.

## Lista visual para o Claude

| Item | Como reproduzir e o que conferir |
| --- | --- |
| **Laboratório de UI perde CSS na entrada interna** | No desktop, abrir `/labs/ui-system/index.html` a partir da Home pelo roteador e comparar com a URL direta. A entrada interna pediu `/padrao.css` e recebeu 404; a folha existe no diretório do laboratório. Conferir o estilo pelos dois caminhos. |
| **Overflow na entrada interna de Login e Perfil, inconclusivo** | Repetir em execução isolada e medir após a hidratação. A segunda rodada mediu 814 px no Login desktop e 814, 1360 e 1790 px no Perfil em 1366, 820 e 390 px. O Perfil ainda carregava e a rodada anterior mediu zero onde houve comparação. |
| **Motivo dos botões desativados em telas de toque** | Conferir como comunicar, no celular, a indisponibilidade de compartilhar anúncio, do seletor de emoji da sala e do atalho de voltar ao admin na tela de erro. Hoje o motivo está no tooltip nativo. O destino alternativo do último controle é Painel Admin no cabeçalho. |

## Entrega da Meta 15

Arquivo adicionado: este relatório. Arquivos removidos: nenhum. Impacto visual: nenhum. Validação: conferência dos commits, das referências locais e do diff. A consolidação não executou novamente os testes de produto listados acima. Para desfazer a entrega, reverter o commit do relatório.
