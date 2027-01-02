# Tarefa para o Codex (02/01/2027)

## Como trabalhar

- Parta da branch `ATUAL` (worktree `p31-functional-worktrees/kontrat-integration-001-experimental`), em worktree e branch próprias: `codex/transicao-celular`.
- Não faça push, não publique, não aplique migration e não altere o Supabase remoto.
- Siga o `AGENTS.md`. Uma entrega por commit, cada uma com teste que falha antes. Testes rodam de 3 em 3.
- Não mude o desenho dos cartões, da busca, de Produtos, do Início nem da IA: essa parte está com o Claude.
- No fim, diga o que não foi testado.

## Entregas, nesta ordem

1. **Troca de página no celular sem tela em branco.** No iPhone (Safari), ao tocar no menu de baixo a tela fica vazia e só depois a página aparece; no computador não acontece. Meça antes de mudar e ache a causa. O esperado: cabeçalho e barra de baixo parados, a página antiga (ou um único esqueleto) na tela até a nova estar pronta com o estilo. Pistas: o roteador de casca estável mantém as folhas de estilo no `head` e acrescenta as novas no fim (a ordem muda conforme o caminho percorrido); o usuário já viu Resultados aparecer sem estilo nenhum; `instantShellNavigation` está desligado.
2. **Mensagens: buscar as conversas mais cedo.**
3. **Mensagens: usar `KontratErrorText`** nos erros, sem inglês nem código na tela.
4. **Comunidade em 760 px:** o esqueleto tem 72 px de altura e o cartão 77 px. Corrija na origem e devolva a largura 760 a `scripts/test-skeleton-card-sizes.js`.
5. **Testes antigos do banco** (091, 133, 135 e parecidos): informar um CPF fictício ao criar pedidos. Só em banco local.

6. **Verificações do banco que não rodam sozinhas:** `163_service_dispute_evidence_closure_validation.sql` exige uma disputa já aberta (faça o teste criar a própria, dentro do `rollback`), e `163_product_order_purchase_to_refund_validation.sql` apaga direto de `storage.objects`, o que o Supabase bloqueia. Não desligue essa proteção.
7. **Limpeza de anexos abandonados:** a função `transaction-attachment-cleanup` está publicada no banco de teste, mas nada a chama e falta o segredo `DOKE_ATTACHMENT_CLEANUP_SECRET`. Prepare a migration do agendamento (sem segredo no repositório) e escreva os passos que o dono precisa fazer. Não crie nem peça o segredo e não aplique.
8. **Revisão de segurança, só leitura:** confira, como um segundo par de olhos, as migrations `20261230340000` a `20261230380000` e `20261231030000` a `20261231080000` e as duas funções (`order-evidence-upload`, `transaction-attachment-cleanup`). Já estão no banco de teste. Relate em `docs/validation/`; correção só em migration nova, sem aplicar.

## Enquanto o dono testa o site

O dono está testando o fluxo de solicitação no celular e no tablet, no site de teste. Não escreva no banco de teste (nem para rodar verificações) e não publique nada.

## Contexto

Em 02/01 foram juntadas à `ATUAL` as branches `codex/provas-disputa-servico`, `codex/endereco-pos-decisao` e `codex/padronizacao-noite`. Da padronização ficaram de fora o ajuste do esqueleto da Comunidade no tablet e o título de Resultados ao lado da contagem no celular, que conflitavam com desenhos já aprovados. As migrations dessas branches não foram aplicadas no Supabase.
