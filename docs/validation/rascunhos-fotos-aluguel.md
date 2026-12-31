# Rascunhos de fotos de aluguel

Cada reserva aceita até três rascunhos por etapa: retirada, devolução e disputa. O painel reserva a vaga antes do envio. O banco valida a reserva, a pessoa e a etapa ao anexar a foto e registra o vínculo na mesma transação.

Depois de 24 horas, a rotina de limpeza pode separar rascunhos nunca anexados. Enquanto a limpeza estiver reservada, o banco recusa qualquer tentativa de anexação. O worker usa a API do Storage para remover o arquivo e só confirma a remoção após sucesso. Em caso de erro, a vaga fica reservada para nova tentativa após 15 minutos.

As fotos que antecedem o registro ficam preservadas. Para homologar, disponibilize a migration antes do painel e confirme que a rotina que chama a função de limpeza também processa o bucket de aluguéis. Valide um arquivo vencido, uma prova anexada e uma remoção que falha no Storage.
