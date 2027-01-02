# Produtos: o prestador vende na Kontrat

Data: 26/12/2026. Situação: **aprovado começar, com compra completa** (26/12). Em construção, uma etapa por vez.

## Para que serve

O prestador vende os próprios produtos, além dos serviços. O objetivo é a recorrência: o cliente volta ao mesmo profissional com mais frequência.

## Compra completa, como nas lojas grandes

Pedido do dono do produto (26/12): o processo de compra e o sistema por trás parecidos com Amazon e SHEIN.

| Parte | Como fica |
|---|---|
| Catálogo | Categorias, fotos, variações (tamanho, cor), preço e estoque por variação |
| Vitrine | Busca, filtros, página do produto, perguntas do cliente |
| Carrinho | Junta vários vendedores; a compra vira um pedido por vendedor |
| Fechamento | Endereço, entrega ou retirada, resumo, pagamento |
| Estoque | Reservado no fechamento; volta se o pagamento não for concluído |
| Pagamento | **Só em modo de teste**, sem dinheiro real |
| Envio | Retirada ou envio. O frete depende do destino: o vendedor informa o valor em cada pedido, o comprador aprova antes de pagar, e depois vem o código de rastreio. A coluna `delivery_fee_cents` não é usada |
| Acompanhamento | Pago, em preparo, enviado, entregue, concluído |
| Depois da compra | Cancelar, devolver (7 dias), contestar, avaliar |
| Vendedor | Meus produtos, vendas, repasse depois da entrega confirmada |

Fica de fora por depender de outro serviço: frete calculado e rastreio automático (Correios ou transportadora) e pagamento com dinheiro real.

Valores, estoque, estado e permissão vêm sempre do banco. Pedido de produto tem tabelas próprias: não entra nas etapas de serviço (proposta, execução, contestação).

## Telas

```text
Produtos                 Produto                  Carrinho              Fechar compra
[ Buscar           ]     [ fotos ]                Loja @ana             Endereço
[Categorias]             Nome         R$ 35,00      item  - 2 +         Entrega ou retirada
[foto] [foto] [foto]     Tamanho: P M G           Loja @rui             Resumo e total
nome   nome   nome       @vendedor                  item  - 1 +         [Pagar (teste)]
preço  preço  preço      [Adicionar ao carrinho]  [Fechar compra]
```

Menu: "Produtos" e, dentro dele, carrinho e minhas compras. A barra de baixo do celular não muda.

## Etapas, uma entrega por vez

1. **Catálogo no banco**: categorias, produtos, variações, fotos, revisão do admin.
2. Publicar e "Meus produtos".
3. Vitrine, página do produto e aba no perfil; revisão no admin.
4. Carrinho e endereço.
5. Fechamento, reserva de estoque e pagamento de teste.
6. Pedidos de compra e de venda, envio e entrega.
7. Cancelamento, devolução, contestação e avaliação.
8. Perguntas no produto, denúncia e item no menu (por último).

## Abordagens

| Opção | Vantagem | Custo |
|---|---|---|
| **A. Tabelas próprias de produto (recomendada)** | Serviços, pedidos e ranking não mudam | Mais banco e telas novas |
| B. Produto como um tipo de anúncio (`services.kind`) | Aproveita envio de fotos, revisão e busca | Toda consulta de serviço precisa filtrar; um esquecimento mistura produto com orçamento e pedido |
| C. Só uma galeria no perfil | Muito rápida | Sem busca nem área própria: não atende o que foi pedido |

## Banco (opção A)

- `products`: vendedor, nome, descrição, preço em centavos, categoria, bairro, cidade, UF, retirada, entrega, estado (`em_revisao`, `publicado`, `esgotado`, `pausado`, `removido`).
- `product_categories`: lista própria.
- `product_media`: fotos, com o mesmo envio conferido pelo servidor que os anúncios usam.
- `conversations.product_id`: coluna nova.

Permissões (RLS):

- Qualquer pessoa lê produto publicado ou esgotado.
- Só o dono cria e edita os seus; o vendedor precisa ter perfil profissional ativo.
- Estado de revisão e remoção só o admin muda.
- Preço e dono vêm sempre do banco, nunca da tela nem do texto da mensagem.

## Segurança

- Todo produto passa por revisão antes de aparecer; mudar nome, descrição, fotos ou variações volta para revisão.
- Vende quem tem perfil profissional ativo.
- Teto de 100 produtos por vendedor, 8 fotos e 30 variações por produto.
- Revisão de segurança antes de cada etapa que mexe em pagamento ou acesso a dados.
- O banco de teste só é alterado com aprovação.

## Para decidir depois

- A lista do que não pode ser vendido (sugestão: armas, remédios, bebidas, cigarros, animais, falsificados).
- Taxa da Kontrat por venda.
