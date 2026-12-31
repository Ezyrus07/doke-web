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
