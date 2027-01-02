# Relatório da noite de 25/12

Tudo está só no computador (branch `ATUAL`). Nada foi publicado e o banco de teste não foi alterado.

## O que mudou

| Área | O que você vai notar |
|---|---|
| Botões | Mesmo formato, altura e letra em todo o site. Alguns estavam com letra fina ou verdes. |
| Janelas | Confirmações e avisos usam a mesma janela; o botão diz o que vai fazer (Apagar, Arquivar). |
| Tela de erro | Cartão neutro, com "Tentar novamente" em destaque. |
| Telas vazias | Textos curtos. Sem pedido nenhum, Pedidos não fala mais em filtro. |
| Cartões | Os dois contornos coloridos encontrados saíram. |
| Letras maiores | Novo: Configurações > Tamanho das letras. |
| Pedido concluído | Novo botão "Contratar de novo". |
| Busca sem resultado | Diz o que tentar. |
| Menu da conta | Mostra o seu @ na frente e não inventa um a partir do nome. |
| Gravação de áudio | Barra igual em Mensagens e Comunidade. |
| Laboratório | Ganhou a janela de confirmação, a tela de erro e a regra dos botões. |

## Janelas do site

**Já no mesmo padrão** (cabeçalho, X e botões): confirmar, avisar e pedir um texto; recusar pedido; relatar problema; avaliar; endereço/CEP; pagamento de teste; chamados do suporte.

**Famílias que existem no código:** janela do sistema, superfície de modal (formulário, compacta, mídia, aviso, financeira, detalhe), cobrança, saque do admin, comprovante nas mensagens, entrada e boas-vindas de comunidade, painel lateral da comunidade, sucesso do orçamento e do pagamento, janelas de operação do admin, motivo.

Não abri uma por uma as janelas do admin, da comunidade e das mensagens com dados reais.

## Velocidade

No site publicado os estilos já são juntados: primeira visita a uma tela em 0,2 a 0,5 s, seguintes em menos de 0,1 s (medido com atraso simulado). No Live Server a primeira visita leva cerca de 3 s porque carrega de 70 a 145 arquivos.

## Segurança

Visitante só consegue chamar leituras públicas. Funções que gravam conferem quem é a pessoa. Falta ligar a proteção contra senha vazada no painel.

## Testes

462 testes, 50 falhas antigas, nenhuma nova. As antigas se dividem em três grupos: precisam de um ambiente que não existe no computador (mensagens, banco, staging), precisam de um relatório de telas que não foi gerado, ou conferem a estrutura antiga do site. Não apaguei nenhum.

## Não testado

- Celular, iPad e Safari de verdade.
- Telas com dados reais: as fotos usam dados falsos.
- "Contratar de novo" num pedido concluído de verdade.
- O menu da conta e a aba "Tamanho das letras" abertos no navegador com sua conta.
- Letras maiores: cabeçalho e barra de baixo quase não crescem.

## Uma sugestão sua para decidir

Os botões secundários (brancos com linha fraca) somem um pouco sobre cartão branco. Um fundo suave ajudaria quem enxerga mal. Não mudei porque o padrão do laboratório foi aprovado por você.

Próximos passos: `docs/PLANO-PROXIMOS-PASSOS.md` e o quadro no Notion.
