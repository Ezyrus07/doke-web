# Rascunhos de provas de serviço

A função `order-evidence-upload` reserva até três rascunhos por pedido e etapa. A etapa anterior à decisão do comprador cobre conclusão ou contestação. A resposta do profissional tem vagas separadas. Reenviar o mesmo arquivo na mesma etapa reutiliza a reserva enquanto ela estiver válida.

O banco marca a foto como anexada na mesma transação que a vincula. Depois de 24 horas, a rotina de limpeza pode reservar para remoção os rascunhos que nunca foram vinculados. A reserva impede que a foto seja anexada enquanto o Storage a remove. Uma falha no Storage deixa a vaga reservada para nova tentativa após 15 minutos.

Para homologar, disponibilize a migration antes das duas funções atualizadas. Confirme que a rotina que chama `transaction-attachment-cleanup` também processa os rascunhos de serviço. Confira uma execução com prova anexada, rascunho vencido e erro simulado no Storage. O SQL testa a seleção com papéis distintos. O teste JavaScript verifica a chamada de remoção e a confirmação do resultado.

Arquivos anteriores à migration ficam fora da limpeza automática. A falta de um vínculo atual não comprova que uma foto antiga nunca tenha sido usada como prova.
