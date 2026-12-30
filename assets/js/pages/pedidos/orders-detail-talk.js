/* A conversa do pedido dentro da janela dele: as últimas mensagens e um texto de volta.
   Usa o mesmo serviço de Mensagens; quem pode ler e escrever é decidido no servidor. */
(() => {
  const ns = (window.DokeOrders = window.DokeOrders || {});
  // Antes de aceito, e depois de cancelado, não há o que escrever aqui.
  const CLOSED = ['pending', 'requested', 'cancelled', 'declined', 'rejected'];
  const known = new Map();

  const userId = () => String(window.Doke?.session?.getCurrentUser?.()?.id || '');

  const line = (message, peer) => {
    const item = document.createElement('li');
    const mine = String(message.senderId || '') === userId();
    item.className = mine ? 'orders-detail-talk__message is-mine' : 'orders-detail-talk__message';
    // Como em Mensagens: a hora em cima; o nome fica só para quem usa leitor de tela.
    const time = document.createElement('time');
    const sent = new Date(message.createdAt || '');
    time.textContent = Number.isNaN(sent.getTime()) ? String(message.time || '')
      : sent.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const author = document.createElement('strong');
    author.className = 'sr-only';
    author.textContent = mine ? 'Você' : peer;
    const text = document.createElement('span');
    text.textContent = message.status === 'removed' ? 'Mensagem apagada'
      : String(message.body || message.text || '').trim()
        || (message.attachments?.length ? 'Foto ou arquivo' : 'Abra a conversa para ver');
    item.append(author, time, text);
    return item;
  };

  const show = (layer, conversation) => {
    const section = layer.querySelector('[data-detail-talk]');
    section.hidden = !conversation;
    section.dataset.conversationId = conversation?.id || '';
    const full = layer.querySelector('[data-detail-actions] [data-detail-chat] > span');
    if (full) full.textContent = conversation ? 'Ver a conversa inteira' : 'Abrir conversa';
    const peer = layer.querySelector('[data-detail-company]').textContent.trim();
    const recent = [...(conversation?.messages || [])]
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
      .slice(-3);
    section.querySelector('ol').replaceChildren(...recent.map((message) => line(message, peer)));
  };

  const load = (layer, orderId) => {
    const section = layer.querySelector('[data-detail-talk]');
    const key = `${userId()}:${orderId}`;
    // Sem o número do pedido a busca traria todas as conversas; por isso ele é exigido antes.
    return window.Doke.services.messages.listConversations({ orderId }).then((list) => {
      known.set(key, (list || []).find((item) => String(item.orderId) === orderId) || null);
      if (section.dataset.orderId === orderId && layer.isConnected) show(layer, known.get(key));
    });
  };

  const render = (layer, order) => {
    const section = layer.querySelector('[data-detail-talk]');
    if (!section) return;
    const orderId = String(order.card.dataset.remoteOrderId || '');
    const open = orderId && window.Doke?.services?.messages?.listConversations
      && !CLOSED.includes(order.card.dataset.status);
    // A lista se redesenha sozinha: o que a pessoa está escrevendo só se apaga ao trocar de pedido.
    if (section.dataset.orderId !== orderId) {
      section.querySelector('form').reset();
      section.querySelector('[role="alert"]').textContent = '';
    }
    section.dataset.orderId = open ? orderId : '';
    show(layer, open ? known.get(`${userId()}:${orderId}`) : null);
    if (open) load(layer, orderId).catch((error) => console.warn('[DokeOrdersTalk:load]', error));
  };

  const send = async (form) => {
    const section = form.closest('[data-detail-talk]');
    const layer = form.closest('[data-orders-detail-page], [data-orders-detail-layer]');
    const input = form.querySelector('input');
    const button = form.querySelector('button');
    const status = section.querySelector('[role="alert"]');
    const text = input.value.trim();
    const { conversationId, orderId } = section.dataset;
    if (!text || !conversationId || button.disabled) return;
    // O mesmo texto tentado de novo leva o mesmo número, para não chegar duas vezes.
    if (form.dataset.text !== text) {
      form.dataset.text = text;
      form.dataset.command = window.Doke.messageCommandReliability?.createCommandId?.() || '';
    }
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    status.textContent = '';
    try {
      await window.Doke.services.messages.sendMessage(conversationId,
        { body: text, text, type: 'text', clientMutationId: form.dataset.command || undefined });
      delete form.dataset.text;
      if (section.dataset.orderId === orderId) input.value = '';
      await load(layer, orderId).catch((error) => console.warn('[DokeOrdersTalk:load]', error));
    } catch (error) {
      console.warn('[DokeOrdersTalk:send]', error);
      status.textContent = error?.cause?.serverCode === 'DOKE_CONVERSATION_ORDER_NOT_ACCEPTED'
        ? 'A conversa abre quando o pedido for aceito.'
        : 'Não foi possível enviar. Tente de novo.';
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  };

  document.addEventListener('submit', (event) => {
    const form = event.target.closest?.('[data-detail-talk-form]');
    if (!form) return;
    event.preventDefault();
    send(form);
  });

  ns.talk = Object.freeze({ render });
})();
