# Padronização visual noturna

Base local e68e4a31, com a padronização dos cartões de 3a4e4d8c. Início é a referência. As capturas locais bloqueiam tráfego externo e usam dados de exemplo.

## Desvios encontrados

- **Busca.** Ajuda e Comunidade já usam a pílula e o fundo azul do Início. No celular, o contêiner é mais arredondado que a busca compacta do Início. A lupa de confirmação faz parte de Ajuda e Comunidade. O componente compartilhado ainda tem tokens de sombra no botão.
- **Resultados.** O resumo tem estilos de cartão e múltiplas declarações de borda, fundo e sombra. Em 390 px uma regra já retira a caixa. Em tablet e computador a moldura reaparece.
- **Botões e campos.** Os editores de anúncio têm raio fixo em campos e um foco local com sombra e cor própria. O formulário de comunidade também repete estilos do seletor. Priorizar a anatomia do componente e preservar a indicação de foco.
- **Modais e menus.** Ajuda já usa a janela padrão. A Comunidade usa a janela padrão para formulários, mas o menu dos seletores repete borda e sombra. Controles da barra de navegação ficam fora desta rodada.
- **Vazio, erro e carregamento.** Em Ajuda, a caixa vazia usa duas classes de superfície. A Comunidade tem caixas para vazio e erro no catálogo e dentro da sala. O indicador de ocupado na tabela inclui regiões auxiliares. A captura de entrada sozinha não prova quantos esqueletos ficaram visíveis.
- **Títulos e espaçamento.** Ajuda tem escala e cor locais em seu título. Resultados alterna a densidade do título no celular. Em artefatos que redirecionam ou ficam na guarda de acesso, só a entrada pôde ser observada.

## Entrada direta por página

| Página | 390 × 844 | 768 × 1024 | 1366 × 768 |
| --- | --- | --- | --- |
| 404.html | captura concluída | captura concluída | captura concluída |
| admin-anuncio-revisao.html | abriu /pedidos.html | abriu /pedidos.html | abriu /pedidos.html |
| admin-pedidos-operacao.html | abriu /pedidos.html | abriu /pedidos.html | abriu /pedidos.html |
| admin-verificacao.html | abriu /pedidos.html | abriu /pedidos.html | abriu /pedidos.html |
| admin.html | abriu /pedidos.html | abriu /pedidos.html | abriu /pedidos.html |
| ajuda.html | captura concluída | captura concluída | captura concluída |
| anunciar-servico.html | captura concluída | captura concluída | captura concluída |
| auth/cadastro.html | captura concluída | captura concluída | captura concluída |
| auth/esqueci-senha.html | captura concluída | captura concluída | captura concluída |
| auth/login.html | captura concluída | captura concluída | captura concluída |
| carteira.html | captura concluída | captura concluída | captura concluída |
| comunidade-interna.html | captura concluída | captura concluída | captura concluída |
| comunidade.html | captura concluída | captura concluída | captura concluída |
| configuracoes.html | captura concluída | captura concluída | captura concluída |
| detalhe-anuncio.html | captura concluída | captura concluída | captura concluída |
| doke-ui-standard.html | captura concluída | captura concluída | captura concluída |
| index.html | abriu /inicio.html | abriu /inicio.html | abriu /inicio.html |
| inicio.html | captura concluída | captura concluída | captura concluída |
| mensagens.html | captura concluída | captura concluída | captura concluída |
| meu-perfil.html | abriu /perfil-profissional.html | abriu /perfil-profissional.html | abriu /perfil-profissional.html |
| notificacoes.html | captura concluída | captura concluída | captura concluída |
| novidades.html | captura concluída | captura concluída | captura concluída |
| orcamento.html | abriu /resultados.html | abriu /resultados.html | abriu /resultados.html |
| pagamento-profissional.html | captura concluída | captura concluída | captura concluída |
| pedidos.html | captura concluída | captura concluída | captura concluída |
| perfil-cliente.html | captura concluída | captura concluída | captura concluída |
| perfil-profissional.html | captura concluída | captura concluída | captura concluída |
| perfil.html | abriu /perfil-profissional.html | abriu /perfil-profissional.html | abriu /perfil-profissional.html |
| privacidade.html | captura concluída | captura concluída | captura concluída |
| produto.html | captura concluída | captura concluída | captura concluída |
| produtos.html | captura concluída | captura concluída | captura concluída |
| resultados.html | captura concluída | captura concluída | captura concluída |
| termos.html | captura concluída | captura concluída | captura concluída |
| tornar-profissional.html | indicador ocupado | indicador ocupado | indicador ocupado |
| vender-produto.html | captura concluída | captura concluída | captura concluída |
| verificacao-profissional.html | abriu /tornar-profissional.html, indicador ocupado | abriu /tornar-profissional.html, indicador ocupado | abriu /perfil-profissional.html, indicador ocupado |

Mensagens, Configurações, carrinho e endereço de entrega ficam fora das alterações visuais. Login, pagamento e administração usam os dados simulados disponíveis. Guardas, carregamento pendente e ausência de dados são marcados como limites da observação.

## Evidência

Os PNGs e o inventário JSON ficam na pasta de saída da tarefa, em `noite-antes` e `noite-interno-antes`. Os nomes dos arquivos identificam página e largura. A rodada posterior repete o mesmo roteiro.

## Validação visual

- Entrada direta. Foram obtidas 108 capturas antes e 108 depois, cobrindo 36 páginas nas três larguras.
- Navegação pelo site. Foram obtidas 107 de 108 capturas em cada rodada. Em 48 combinações, a troca ficou no mesmo documento. As demais incluíram recargas, guardas e redirecionamentos. A captura que faltou antes foi Perfil profissional em 1366 px. Depois, faltou Tornar-se profissional em 390 px. Nos dois casos o navegador trocou o documento durante a leitura.
- Na amostra de entrada, as capturas concluídas não mostraram rolagem horizontal do documento nem exceções JavaScript. Isso não cobre interações que as capturas não abriram.
- Resultados com um anúncio e resposta controlada. O resumo pronto mediu 41, 106 e 109 px de altura. O esqueleto mediu 40, 106 e 109 px. As larguras foram 390, 768 e 1366 px. O início horizontal coincidiu nos três casos. A busca simulada também abriu na navegação interna.

## Limites e sugestões

- Em Mensagens e Configurações, a cadeia de cache atualizou apenas referências de versão a arquivos compartilhados. O desenho e a lógica dessas telas ficaram fora da rodada.
- A validação de campos do editor alcançou Vender produto. O ambiente simulado desviou Anunciar serviço para a página de entrada profissional em parte das tentativas. Convém rever as etapas autorizadas do editor com dados de teste completos.
- Para revisar todos os modais e estados internos de administração e perfil, faltam dados de exemplo que abram cada etapa. As imagens de janelas registram só os controles acessíveis no roteiro.
- A geometria do esqueleto foi medida para o resumo de Resultados. Os outros esqueletos, as variantes de cartões fora desse cenário e a troca geral de espaçamentos ficam para uma rodada com dados que preencham cada página.
- A matriz de domínios desatualizada interrompeu a auditoria de governança. Busca, controles, botões, ações e modais passaram nas auditorias direcionadas.
`npm run test:suite` executou 544 testes com os testes pesados em série. Houve 5 falhas já listadas e nenhuma nova. Os contratos afetados pelo último ajuste no esqueleto foram reexecutados depois dele.

## Retomada

- As duas rotas que faltavam foram capturadas novamente na branch, com dados de exemplo. Na rodada de retomada, Perfil profissional, Tornar-se profissional e Anunciar serviço abriram nas três larguras, com 18 capturas de entrada direta e navegação interna. Anunciar serviço mostrou o formulário pela navegação interna e a guarda na entrada direta. A mesma diferença foi reproduzida em 390 px na base e68e4a31, com os mesmos dados simulados.
- O editor de perfil profissional e os dois seletores de anúncios abriram no celular. A categoria de Anunciar serviço respondeu ao clique, mas o roteiro não confirmou o menu aberto.
- Em Comunidade, o cartão de continuidade media 97 px a 768 px e seu esqueleto media 81 px. A linha de membros quebra nessa largura. O cartão e o esqueleto agora reservam duas linhas na faixa compacta do tablet. Ambos mediram 97 px. O teste ganhou verificações em 768 e 1366 px, além das larguras que já cobria.
- Os testes dos esqueletos de Início, Perfil, Comunidade e Notificações passaram nas larguras cobertas. Uma sondagem extra em 760 px, fora dessa grade, mostrou diferenças nos esqueletos de descoberta da Comunidade e de Notificações, além do cartão de continuidade. Essa faixa merece uma revisão própria.

## Esqueletos em 760 px

O cartão de continuidade da Comunidade passou de 83 para 119 px para acompanhar a quebra do título e da informação de membros. O de descoberta passou de 346 para 327 px, pois a descrição cabe em uma linha. Em Notificações, o espaço da ação abaixo do texto levou o esqueleto de 89 para 129 px. Nas três medições em 760 px, a altura ficou igual à do cartão pronto. O teste mantém a tolerância de 4 px e também cobre 390, 768 e 1366 px.
