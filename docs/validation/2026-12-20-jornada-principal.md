# Meta 1 — Jornada principal

**Concluída no ambiente local descartável.** Dois perfis autenticados, em sessões separadas no navegador, executaram a jornada inteira da interface. O cliente criou o pedido, o profissional aceitou e enviou a proposta, o cliente pagou via PIX de teste, o profissional solicitou a conclusão e o cliente aprovou e avaliou.

O banco confirmou, no mesmo pedido, PIX sandbox de R$ 125,00 retido, conclusão aprovada, pagamento liberado, saldo pendente zerado e crédito de R$ 118,75 na Carteira após taxa de R$ 6,25. A avaliação de cinco estrelas ficou publicada.

Apliquei apenas as migrations 156, 157, 20260729201000, 20260731123000 e 20261215233000 na cópia descartável. A 157 resolveu o erro de criação do pedido observado na rodada anterior. O navegador usou autenticação, API e banco locais e um transporte local que encaminhou o pagamento às funções do sandbox. A interface testada aceitou a proposta no ato do pagamento. A aprovação de versão em ação separada e a função Edge hospedada ficam fora desta certificação.

O ambiente reduzido registrou erros em chamadas auxiliares de perfil, notificações e telemetria. A jornada principal terminou apesar desses erros. Serviços e banco temporários foram descartados. Nenhum arquivo removido ou mudança visual. Somente este relatório foi alterado, com `git diff --check` aprovado. Para rollback do registro, reverta o commit do relatório.
