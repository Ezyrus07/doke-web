# JPEG, WEBP e limite dos anexos da contestação

O serviço financeiro já limitava o arquivo a 5 MB, mas usava a mesma mensagem para formato incompatível, tamanho excessivo e serviço indisponível. A mensagem de tamanho agora orienta a ação diretamente. “A foto ultrapassa o limite de 5 MB. Escolha uma foto menor.”

No Edge local, preparei um pedido com PIX simulado e três sessões. O profissional solicitou a conclusão. O cliente tentou enviar um JPEG de 5.242.881 bytes ao contestar e viu a nova mensagem. Nenhuma requisição de upload saiu do navegador e a solicitação de conclusão continuou pendente. Um JPEG menor foi aceito. Na resposta, o profissional tentou um WEBP de 5.242.881 bytes e recebeu a mesma mensagem, sem upload ou resposta gravada. Um WEBP menor foi aceito. No Admin, abri as duas imagens do mesmo caso e confirmei as dimensões e os tipos JPEG e WEBP no navegador.

O teste automatizado confirmou a aceitação no limite exato de 5.242.880 bytes e a recusa de um byte a mais antes de chamar o Storage. Passaram também as regressões da contestação, a sintaxe JS, a verificação do diff e as auditorias de assets. A auditoria de governança parou na matriz de domínios desatualizada.

Alterado o repositório financeiro. Adicionados o teste do limite e este relatório. Nenhum arquivo removido, ajuste visual ou migration nova. Usei arquivos sintéticos. O limite exato foi verificado no teste automatizado e o excesso foi verificado pela interface. Staging e a rejeição de uma chamada direta ao Storage ficaram fora deste teste. Para reverter, reverter apenas o commit desta entrega.
