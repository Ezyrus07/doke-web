# Meta 14 — Complemento de botões com dados locais

Cliques no Edge a 1366×768, com contas sintéticas autenticadas como admin, cliente e profissional. Orçamentos, conversas e suporte usaram API e PostgreSQL locais. A operação de pedidos e a revisão usaram os handlers reais das funções Edge em um adaptador HTTP local. A sala usou o repositório local que a própria interface consulta, com vínculos de dono e membro, canais e permissões gravados no navegador de teste.

| Área | Ações verificadas |
| --- | --- |
| **Admin** | Abriu a fila de chamados, enviou uma resposta e confirmou o encerramento. PostgreSQL registrou `answered` e depois `closed`. A conta cliente sem papel administrativo foi redirecionada. Em Operação de pedidos, o admin abriu a página, atualizou e selecionou o filtro **Prontos**. Iniciou uma verificação sintética (passou para `under_review`) e abriu o detalhe. Em Anúncios, abriu a comparação entre a versão publicada e a versão pendente. |
| **Salas** | Entrou na sala privada como dono e como membro. O dono criou e abriu um canal, alternou canais, silenciou um canal, enviou uma mensagem que reapareceu após recarregar e abriu os painéis de membros, eventos e cargos. O membro enviou no Geral, ficou sem as ações administrativas e teve o envio bloqueado em Avisos. A conta sem vínculo voltou para a listagem. |
| **Conversas** | O profissional aceitou o pedido e enviou a proposta. O cliente enviou uma mensagem, pesquisou, limpou a busca e recusou a proposta antes de aprová-la. O banco confirmou a mensagem, a proposta e o pedido cancelado, com zero pagamentos. O envio por clique passou depois de dispensar o convite de notificações. |
| **Orçamentos** | Abriu o formulário de um anúncio publicado, acionou Continuar com campos incompletos, avançou e voltou preservando a descrição, enviou e abriu o pedido a partir da confirmação. O banco registrou o novo pedido em `requested`. |

Os resultados foram conferidos por visibilidade e navegação, estados persistidos, retorno após recarregar e verificações de permissão em sessões separadas. Esta execução complementa a [varredura original](2026-12-20-meta-14-botoes.md).

## Achados e limites

- **Para o Claude — Mensagens.** Com uma conta nova e o convite de notificações ativo, em 1366×768, o aviso ocupou aproximadamente x=918–1338 e y=602–748. O compositor ocupou x=670–1310 e y=636–712. O botão “Agora não” interceptou o clique em “Enviar mensagem”, segundo o Playwright. Ao dispensar o convite, a mesma ação passou e persistiu. Conferir a posição do convite sem cobrir o compositor ou suas ações.
- **Funcional.** O console registrou `currentIsOwner is not defined` na montagem da lista de candidatos de membros da sala e `Cannot read properties of undefined (reading 'decide')` no resumo operacional do profissional. Também houve 403 em uma solicitação auxiliar de notificação após o envio de mensagem, embora a mensagem tenha persistido. Esses achados ficam pendentes.
- **Fora desta rodada.** Decisões financeiras no painel do admin, decisão final de moderação e de verificação, aprovação de documentos reais, upload e download pelo Storage, ações de worker, dados de sala compartilhados pelo servidor, mobile e ambientes hospedados. A cobertura se refere aos controles e estados acima. Dependências auxiliares de perfil público, denúncias de portfólio, notícias e certificados retornaram 404 na cópia.
- **Entrega.** Só este relatório foi adicionado. Nenhum arquivo removido ou alteração visual. Contas, serviços e banco descartáveis, removidos após os testes. Auditoria de documentação e validação do diff executadas. Para reverter o registro, reverter o commit do relatório.
