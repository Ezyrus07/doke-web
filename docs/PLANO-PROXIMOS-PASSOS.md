# Próximos passos da Kontrat (25/12/2026)

Plano para decidir. Nada daqui foi implementado além do que está em "Já feito".

## Já feito na noite de 25/12 (no computador, sem publicar)

- Botões iguais em todo o site, janelas de confirmação e telas de erro no padrão.
- Telas vazias com texto simples; pedidos sem pedido nenhum deixam de falar em filtro.
- "Contratar de novo" no pedido concluído.
- Letras maiores (Configurações > Tamanho das letras).

## Ordem sugerida

### 1. Aviso "esperando você" no Início
Uma linha no topo: "2 pedidos esperam você", que abre Pedidos já filtrado.
- Já existe: a regra de quem precisa agir, na tela de Pedidos.
- Falta: levar essa regra para um serviço comum e buscar só a contagem, para não deixar o Início mais pesado.
- Banco: nada novo se a contagem vier da lista de pedidos; uma função de contagem deixaria mais leve.
- Ideias ligadas: Home contextual (32), Solicitação com acompanhamento claro (15).

### 2. Agendamento de horário (quadro 21)
- Já existe no banco: regras de disponibilidade, horários livres e reserva ligada ao pedido.
- Falta: a tela. Profissional marca dias e horários; cliente escolhe um na proposta; os dois veem no pedido.
- Primeira entrega pequena: só combinar data e hora depois de pago, sem agenda completa.
- Decidir com você: o horário é obrigatório para pagar? O que acontece se o profissional não puder?

### 3. Portfólio com foto de serviço aprovado (quadro 22)
- Já existe: portfólio com fotos, vídeo, curtidas, comentários, denúncia e "Pedir orçamento".
- Falta: ligar a publicação a um pedido concluído e mostrar o selo "Serviço feito pela Kontrat".
- Banco: uma coluna com o pedido na publicação; o servidor confere que o pedido está concluído e é daquele profissional.
- Decidir com você: o cliente precisa autorizar a foto? Recomendo que sim, com um botão no pedido concluído.

### 4. Orçamentos comparáveis (ideia 10)
A proposta passa a ter campos curtos: o que inclui, o que não inclui, prazo e materiais.
Precisa de mudança no banco e na janela de proposta.

### 5. Para depois do MVP
Manutenção preventiva (30), publicação da comunidade virando pedido (22), preferências do profissional (38).

## O que depende de você

1. Endereço principal no painel do Supabase de teste e serviço de e-mail (cadastro).
2. Proteção contra senha vazada (painel do Supabase).
3. Termos de uso e Privacidade.
4. Escolher o provedor de pagamento real.
5. Teste com duas contas no celular, iPhone e iPad.
