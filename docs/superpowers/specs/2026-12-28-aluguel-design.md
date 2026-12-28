# Aluguel de máquinas e itens

## Para quê
Alugar ferramentas, máquinas e outros itens dentro de Produtos. Desenho de três telas aprovado em 28/12.

## Decidido
- Qualquer pessoa pode anunciar um item para alugar. Vender continua sendo só para perfil profissional.
- Preço por dia e caução. A caução volta quando o item é devolvido inteiro.
- Foto na retirada e na devolução; com problema, a equipe analisa as duas.
- Pagamento só em modo de teste.
- Começa só com retirada no local.

## Caminhos considerados
- **Dentro de Produtos, como tipo de anúncio (escolhido):** reaproveita fotos, revisão, perguntas e loja.
- **Área separada no menu:** duplicaria telas e revisão, e não foi o pedido.

## Entregas, uma por vez
1. Anunciar: banco (`20261230110000_rental_item_listing.sql`) e escolha "Vender ou Alugar" no formulário.
2. Ver na loja e na página do item, com preço por dia.
3. Pedir para alugar: datas, sem conflito entre pedidos, aceite do dono.
4. Pagamento de teste, retirada, devolução e caução. Pede /security-review antes.

## Em aberto
Verificação de identidade dos dois lados: hoje só existe para profissionais, então não é exigida na entrega 1.
