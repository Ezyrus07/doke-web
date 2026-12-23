# Atendimento oficial de contestações

A base local desta etapa é `bc974dd86521404ac0992cb902c1379430bae442`. O último SHA informado como publicado é `f8b77252173a94d3511046e94b0a12857dc31094`. A referência remota de desenvolvimento já apontava para a consolidação ao iniciar este lote.

## Comunicação privada

O Admin abre o chamado do cliente ou do profissional no cartão da contestação. A página Ajuda usa o mesmo diálogo e a mesma lista de chamados. As respostas e notificações continuam passando pelos RPCs autenticados de Suporte. A relação por contestação e papel é única. Cada participante vê o seu atendimento, inclusive quando a parte contrária trabalha no suporte. A equipe de suporte acompanha os atendimentos sem acesso à decisão financeira. A conversa original do pedido segue no seu canal.

Arquivos desta etapa

- `admin.html` e `assets/js/pages/admin.js` ligam o caso às ações de atendimento.
- `ajuda.html` e `assets/js/components/support-tickets.js` reutilizam o diálogo e identificam as mensagens da Equipe Kontrat.
- `supabase/migrations/20261222140000_dispute_support_threads.sql` define o vínculo e aplica a mesma autorização à fila, ao conteúdo, às mudanças e aos anexos.
- `supabase/tests/093_dispute_support_threads_validation.sql` cobre criação, reaproveitamento, leitura, resposta, avisos, isolamento, suporte e preservação dos estados do pedido e da contestação.

## Validação e continuidade

A migration foi aplicada ao banco descartável `kontrat_mediacao_local_20261222`. O teste SQL passou dentro de uma transação revertida, usando papéis reais da aplicação. Sintaxe JavaScript e integridade do diff foram conferidas. A revisão com navegador e autenticação real ainda está pendente.

Próximas etapas do mesmo lote incluem resumo de atendimentos e propostas no caso, estados próprios, pedidos de informação e anotações internas. O refinamento visual deve continuar no modal existente com os componentes do laboratório. A reversão operacional após uso é desativar as entradas de criação e manter os vínculos, controles de acesso e mensagens registrados. Nenhuma migration remota foi aplicada.
