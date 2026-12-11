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
    draft.value = selected ? buildDraft(selected) : '';
    feedback.textContent = '';
    copy.disabled = !selected;
    const detailsControl = selected?.card?.querySelector('[data-order-open="details"]');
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
        <span class="orders-assistant__brand" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3c0 5-2 7-7 9 5 1 7 3 7 9 1-6 3-8 8-9-5-2-7-4-8-9Z"/><path d="M19 3v4M17 5h4"/></svg></span>
        <div class="orders-assistant__heading"><h2 id="orders-assistant-dialog-title">Kontrat IA</h2><p>Assistente de pedidos</p></div>
        <button type="button" class="doke-close-button doke-icon-btn doke-icon-btn--flat" aria-label="Fechar assistente" data-close autofocus><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg></button>
      </header>
      <div class="orders-assistant__body" role="region" aria-label="Sugestões para o pedido" tabindex="0">
        <section class="orders-assistant__empty" data-assistant-state role="status">
          <span class="orders-assistant__empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="16" rx="3"/><path d="M9 9h6M9 13h6"/></svg></span>
          <strong data-state-title></strong><p data-state-copy></p>
        </section>
        <div class="orders-assistant__workspace" data-workspace hidden>
          <div class="orders-assistant__field"><label for="orders-assistant-context">Pedido</label><select id="orders-assistant-context" class="doke-select"></select></div>
          <div class="orders-assistant__field"><label for="orders-assistant-draft">Sugestão de mensagem</label><textarea id="orders-assistant-draft" class="doke-input" readonly></textarea></div>
          <p class="orders-assistant__note">Sugestão local baseada no pedido. Revise antes de enviar.</p>
          <div class="orders-assistant__actions">
            <button type="button" class="doke-btn doke-btn--primary" data-copy><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>Copiar sugestão</button>
            <button type="button" class="doke-btn doke-btn--soft" data-details hidden>Ver pedido</button>
            <span role="status" data-feedback></span>
          </div>
        </div>
      </div>`;
    context = dialog.querySelector('select');
    draft = dialog.querySelector('textarea');
    copy = dialog.querySelector('[data-copy]');
    feedback = dialog.querySelector('[data-feedback]');
    details = dialog.querySelector('[data-details]');
    details.addEventListener('click', () => {
      nextDetails = selected?.card?.querySelector('[data-order-open="details"]');
      if (nextDetails?.isConnected && !nextDetails.disabled) close();
    });
    context.addEventListener('change', () => {
      selected = orders.find(order => order.id === context.value) || null;
      renderDraft();
    });
    copy.addEventListener('click', async () => {
      if (!selected || copy.disabled || !draft.value) return;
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
    const state = dialog.querySelector('[data-assistant-state]');
    const workspace = dialog.querySelector('[data-workspace]');
    state.hidden = Boolean(selected);
    workspace.hidden = !selected;
    const messages = loadState === 'error' ? ['Não foi possível carregar os pedidos', 'Volte aos pedidos e tente novamente.'] : ready ? ['Nenhum pedido disponível', 'As sugestões aparecerão quando houver um pedido disponível.'] : ['Carregando pedidos', 'As sugestões dependem dos dados do pedido.'];
    state.querySelector('[data-state-title]').textContent = selected ? '' : messages[0];
    state.querySelector('[data-state-copy]').textContent = selected ? '' : messages[1];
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
