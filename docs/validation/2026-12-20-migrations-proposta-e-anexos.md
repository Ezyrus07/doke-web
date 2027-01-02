# Meta 10 — Migrations de aprovação de proposta e anexos

**Revisão somente leitura.** Comparei os arquivos versionados com os catálogos dos bancos de teste locais `kontrat-reconstrucao-local` e `kontrat-supabase-isolado`. As consultas rodaram em transações somente leitura. Nenhum dos dois tem `supabase_migrations.schema_migrations`; por isso a conclusão descreve o esquema efetivo. O estado do histórico hospedado ficou fora da revisão.

| Migration | Efeito | Estado e recomendação |
| --- | --- | --- |
| `20261215233000_order_proposal_approval.sql` | Registra a aprovação do cliente vinculada à versão da proposta, congela seu valor, grava o evento e impede novas versões após a aprovação. O pedido continua cotado até o pagamento. | **Aplicar depois, com autorização e pré-requisitos.** Os dois bancos estão sem a tabela de decisões, as RPCs, o gatilho de orçamento e o tipo de evento. Também faltam os comandos de criação e envio de proposta e três colunas lidas pela API de Pedidos. Alinhar primeiro o esquema base que foi validado na Meta 1 e depois verificar a ativação da aprovação por versão no ambiente. |
| `20261215235000_transaction_attachment_signed_authority.sql` | Reserva um upload, confirma dono e metadados do objeto, vincula o anexo confirmado ao inserir a mensagem, controla remoção e reserva a limpeza de arquivos expirados. Retira as políticas antigas de escrita direta. | **Não reaplicar nessas cópias.** Os cinco corpos das funções coincidem com o arquivo, o gatilho está ativo, as RPCs públicas estão restritas ao serviço e as políticas antigas previstas para remoção já estão ausentes. A execução integral colidiria com os objetos existentes. Reconciliar a origem do esquema com o histórico antes de qualquer operação de migração. |

No código atual, `attachmentLifecycleEnabled` está desativado. Registrar a presença da migration não ativa o upload assinado. A ativação precisa ser testada com a função Edge e o fluxo de Storage antes de servir de evidência operacional.

**Entrega e limites.** Somente este relatório foi alterado. Nenhuma migration aplicada, nenhum histórico reparado, nenhum arquivo removido e impacto visual zero. A validação foi de catálogo e comparação dos cinco corpos de função, junto com `git diff --check`. Sem testes de escrita ou execução hospedada. Para desfazer o registro, reverta o commit do relatório.

Referência. [Histórico e implantação de migrations no Supabase](https://supabase.com/docs/guides/deployment/database-migrations).
