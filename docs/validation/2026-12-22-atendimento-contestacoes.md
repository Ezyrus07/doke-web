# Atendimento oficial de contestações

A base local é `bc974dd86521404ac0992cb902c1379430bae442`. O último SHA informado como publicado em staging é `f8b77252173a94d3511046e94b0a12857dc31094`. A referência remota de desenvolvimento já apontava para a consolidação quando este lote começou.

## Entregas

| Commit funcional | Escopo |
| --- | --- |
| `eca9369a` | Comunicação privada. O Admin pode abrir um chamado por participante e contestação. Cada destinatário pode responder em Ajuda, com persistência e notificações pelo Suporte existente. |
| `3446b451` | Centralização. O painel mostra os atendimentos vinculados, nomes, avatares disponíveis e o histórico de propostas na janela do pedido. Os contextos de conversa original, comprovantes, relatos, evidências e decisões foram mantidos. |
| `5ec4d968` | Ciclo de mediação. A equipe pode solicitar informações, acompanhar a resposta, encerrar o chamado e registrar anotações internas na contestação. |

## Autoridades e contratos

- `admin.html`, `ajuda.html`, `assets/js/pages/admin.js` e `assets/js/components/support-tickets.js` reutilizam os diálogos, botões, campos, lista de chamados e avisos existentes. Ações e campos novos são a mudança visual esperada. Nenhum stylesheet novo foi adicionado.
- `backend/modules/orders/orders-service.js` e `backend/modules/wallet/wallet-service.js` projetam os dados de proposta e perfil no contexto de leitura que já exige administrador ativo. A escolha da proposta vigente reaproveita a regra de Pedidos e o motivo da recusa fica no histórico.
- O banco deriva o destinatário do caso. Somente administradores ativos que não sejam partes podem abrir atendimentos oficiais. O suporte ativo pode acompanhar e mediar. A regra do chamado exclui a contraparte inclusive se ela tiver cargo de equipe. Moderação continua com o acesso preexistente a chamados gerais.
- Cada pedido de informação reaproveita a gravação e o aviso normais. O estado da mediação é calculado por chamado. Uma resposta devolve a conversa para análise, e o encerramento vale apenas para o atendimento. A anotação interna usa uma tabela fechada, sem acesso direto para papéis autenticados. Somente a equipe autorizada no caso pode consultá-la.
- A decisão de reembolso ou liberação permanece sob o comando financeiro preexistente, reservado à administração ativa. Backend e banco mantêm as mesmas regras de retenção, decisão, evidências e idempotência. O lote não adiciona credenciais nem habilita acesso global de serviço.

## Validação local

- `supabase/tests/097_dispute_support_threads_validation.sql` executado em transação revertida no Supabase descartável `kontrat_mediacao_local_20261222`. Cobriu vínculo único, destinatários, leitura, respostas, estados, anotações, notificação, encerramento e isolamento.
- Chromium com Auth, PostgREST, runtime e gateway locais. Admin, cliente e profissional foram autenticados. Os atendimentos foram abertos pelo painel, perguntas chegaram aos dois participantes, as respostas permaneceram após recarregar e foram abertas de novo no caso. As anotações internas não aparecem no atendimento do participante.
- Reembolso e liberação com PIX simulado, antes e depois da solicitação de conclusão. As duas decisões passaram pelo botão do Admin e registraram saldo, histórico e avisos. O comando financeiro recusou cliente e suporte. A avaliação após reembolso permaneceu disponível uma vez, para o participante previsto.
- Os contratos anteriores de abertura de chamado, encerramento e notificações do Suporte também passaram no mesmo banco. A matriz de domínios foi recalculada e validada.
- A janela de atendimentos e anotações ficou dentro da área visível e manteve a ação de registrar nos tamanhos 1366×768, 820×1180 e 390×844. Esse teste verificou o layout da janela no Chromium.
- A projeção da proposta vigente passou com versões mais novas recusadas ou canceladas. Também passaram sintaxe e integridade do diff.
- O ambiente local não oferece algumas funções antigas de moderação e autoatendimento. Os 404 correspondentes estão nos logs e não bloquearam os testes de mediação.

## Migrations e reversão

Aplicar estritamente nesta ordem, após reconciliar presença e definições no destino e receber autorização

1. `20261222140000_dispute_support_threads.sql` depende das tabelas de contestações, chamados, notificações, RPCs de Suporte e autorização de anexos já existentes. Cria o vínculo e preserva a ACL dos chamados gerais. É o passo que precisa de maior atenção em regressão de permissões.
2. `20261222143000_dispute_support_context.sql` depende da primeira e expõe os chamados vinculados à equipe autorizada. Seu risco principal é uma interface nova apontar para o RPC antes da aplicação.
3. `20261222150000_dispute_support_lifecycle.sql` depende da segunda e acrescenta estados, pedidos de informação e armazenamento de anotações. Publicar a interface depois das três migrations.

Se a interface precisar ser revertida, restaurar primeiro o deployment anterior e desabilitar a criação de novos atendimentos oficiais. Havendo dados criados, preservar tabelas, relações e funções de autorização. Restaurar as permissões antigas dos chamados sobre os dados já criados excluiria a proteção específica contra a contraparte. Nenhuma publicação ou migration remota foi executada para este lote.

## Continuidade para o Claude

O refinamento visual cabe ao painel de contestação, ao diálogo de atendimento e ao formulário de anotações existentes. Use os componentes e tokens do laboratório. Valide espaçamento, avatares, cabeçalhos, estados vazios, foco ao abrir/fechar e legibilidade em desktop, tablet e celular. O Safari em iPad físico e a homologação hospedada permanecem pendentes.
