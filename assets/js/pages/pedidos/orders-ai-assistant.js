/* Contextual suggestions derived locally from the hydrated order list. */
(() => {
  const ns = (window.DokeOrders = window.DokeOrders || {});
  const { clean } = ns.data;
  let blockedUntilHydrated = true;
  const getOrders = () => {
    if (!ns.data || !ns.intelligence) return [];
    const orders = ns.data.readOrders().map((order) => ns.intelligence.classifyOrder(order));
    const query = new URLSearchParams(window.location.search);
    if (query.get('view') !== 'details') return orders;
    const ids = query.getAll('order');
    const id = ids.length === 1 ? ids[0].trim() : '';
    const matches = orders.filter((order) => id && order.id === id);
    return matches.length === 1 ? matches : [];
  };

  const activeDraftStatuses = new Set(['pending', 'quoted', 'accepted', 'conversation', 'in_progress', 'responded']);

  const buildDraft = (order) => {
    const neutral = 'Olá! Estou à disposição caso queira conversar sobre este pedido.';
    if (!order || !['client', 'professional'].includes(order.viewerRole) || !clean(order.title)) {
      return neutral;
    }

    const professional = order.viewerRole === 'professional';
    if (order.status === 'cancelled') {
      return professional
        ? 'Olá! Vi que o pedido foi cancelado. Fico à disposição para esclarecer algo sobre o encerramento.'
        : 'Olá! Vi que o pedido foi cancelado. Obrigado pelo retorno.';
    }

    if (order.status === 'completed') {
      return professional
        ? 'Olá! O serviço foi concluído. Se tiver alguma dúvida sobre o que foi feito, posso esclarecer.'
        : 'Olá! O serviço foi concluído. Obrigado pelo atendimento.';
    }

    if (!activeDraftStatuses.has(order.status)) return neutral;
    if (professional) return 'Olá! Posso esclarecer o que está incluído e confirmar os próximos passos deste pedido.';
    return 'Olá! Pode confirmar os próximos passos e o prazo deste pedido?';
  };

  let launcher;
  let dialog;
  let context;
  let draft;
  let feedback;
  let copy;
  let details;
  let nextDetails;
  let orders = [];
  let selected = null;

  function renderDraft() {
    draft.value = buildDraft(selected);
    feedback.textContent = '';
    copy.disabled = !selected;
    const detailsControl = selected?.card.querySelector('[data-order-open="details"]');
    details.hidden = !detailsControl || detailsControl.disabled || detailsControl.hidden;
  }

  function mount() {
    if (dialog) return;
    launcher = document.createElement('button');
    launcher.type = 'button';
    launcher.className = 'orders-assistant-launcher doke-btn doke-btn--primary';
    launcher.textContent = 'Kontrat IA';
    launcher.setAttribute('aria-haspopup', 'dialog');
    launcher.setAttribute('aria-controls', 'orders-assistant-dialog');
    launcher.setAttribute('aria-expanded', 'false');

    dialog = document.createElement('dialog');
    dialog.className = 'orders-assistant';
    dialog.id = 'orders-assistant-dialog';
    dialog.setAttribute('aria-labelledby', 'orders-assistant-dialog-title');
    dialog.innerHTML = `
      <header class="orders-assistant__header">
        <h2 id="orders-assistant-dialog-title">Kontrat IA</h2>
        <button type="button" class="doke-close-button doke-icon-btn doke-icon-btn--flat" aria-label="Fechar assistente" data-close autofocus><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg></button>
      </header>
      <div class="orders-assistant__body" role="region" aria-label="Sugestões para o pedido" tabindex="0">
        <label for="orders-assistant-context">Pedido</label>
        <select id="orders-assistant-context" class="doke-select"></select>
        <p class="orders-assistant__bubble">Sugestão local baseada no seu papel e no estado do pedido.</p>
        <label for="orders-assistant-draft">Rascunho da sugestão</label>
        <textarea id="orders-assistant-draft" class="doke-input" readonly></textarea>
        <div class="orders-assistant__actions">
          <button type="button" class="doke-btn doke-btn--primary" data-copy>Copiar sugestão</button>
          <button type="button" class="doke-btn doke-btn--soft" data-details hidden>Ver pedido</button>
          <span role="status" data-feedback></span>
        </div>
      </div>`;
    context = dialog.querySelector('select');
    draft = dialog.querySelector('textarea');
    copy = dialog.querySelector('[data-copy]');
    feedback = dialog.querySelector('[data-feedback]');
    details = dialog.querySelector('[data-details]');
    details.addEventListener('click', () => {
      nextDetails = selected?.card.querySelector('[data-order-open="details"]');
      if (nextDetails?.isConnected && !nextDetails.disabled) close();
    });
    context.addEventListener('change', () => {
      selected = orders.find(order => order.id === context.value) || null;
      renderDraft();
    });
    copy.addEventListener('click', async () => {
      const value = draft.value;
      const order = selected;
      let message = 'Copiado';
      try {
        await navigator.clipboard.writeText(value);
      } catch {
        message = 'Selecione e copie o rascunho.';
      }
      if (dialog.open && selected === order && draft.value === value) feedback.textContent = message;
    });
    launcher.addEventListener('click', open);
    dialog.querySelector('[data-close]').addEventListener('click', close);
    dialog.addEventListener('close', event => {
      if (event.currentTarget !== dialog) return;
      launcher.setAttribute('aria-expanded', 'false');
      const target = nextDetails;
      nextDetails = null;
      if (target?.isConnected && !target.disabled) {
        target.focus();
        target.click();
      } else {
        launcher.focus({ preventScroll: true });
      }
      orders = [];
      selected = null;
      context.replaceChildren();
      draft.value = '';
    });
    document.body.append(launcher, dialog);
  }

  function render() {
    if (document.body?.dataset.page !== 'pedidos') return;
    mount();
    if (!dialog.open) return;
    const previousId = selected?.id;
    const root = document.querySelector('.orders-page');
    const loadState = root?.dataset.viewState;
    const ready = !blockedUntilHydrated && ['ready', 'empty'].includes(loadState);
    orders = ready ? getOrders() : [];
    dialog.setAttribute('aria-busy', String(!ready && loadState !== 'error'));
    selected = orders.find(order => order.id === previousId) || orders[0] || null;
    const options = orders.map(order => new Option(`${order.title} · ${order.statusLabel}`, order.id));
    context.replaceChildren(...(options.length ? options : [new Option(loadState === 'error' ? 'Não foi possível carregar os pedidos' : ready ? 'Nenhum pedido disponível' : 'Aguardando os pedidos', '')]));
    context.disabled = !selected;
    context.value = selected?.id || '';
    renderDraft();
  }

  function open() {
    if (document.body?.dataset.page !== 'pedidos') return;
    mount();
    if (!dialog.open) dialog.showModal();
    launcher.setAttribute('aria-expanded', 'true');
    render();
  }

  function close() {
    if (dialog?.open) dialog.close();
  }

  function bind() {
    blockedUntilHydrated = !(document.querySelector('.orders-list')?.dataset.localOrdersRendered === 'true' && document.body.dataset.ordersAudience);
    render();
    const invalidate = () => {
      blockedUntilHydrated = true;
      nextDetails = null;
      orders = [];
      selected = null;
      if (dialog) {
        context.replaceChildren();
        draft.value = '';
        close();
      }
    };
    document.addEventListener('doke:route-leaving', event => {
      if (event.detail?.from !== '/pedidos.html') return;
      invalidate();
      launcher?.remove();
      dialog?.remove();
      launcher = dialog = null;
    });
    document.addEventListener('doke:auth-session-change', invalidate);
    document.addEventListener('doke:orders-list-hydrated', () => {
      blockedUntilHydrated = false;
      render();
    });
    document.addEventListener('doke:orders-list-error', render);
    document.addEventListener('doke:orders-command-center-ready', render);
    document.addEventListener('doke:navigation-lifecycle-route', render);
  }

  ns.aiAssistant = Object.freeze({ open, close, render });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once: true });
  else bind();
})();
