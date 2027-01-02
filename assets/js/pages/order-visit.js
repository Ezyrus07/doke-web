// Dia e hora num pedido pago: um sugere, o outro aceita ou sugere outro. Quem decide é o servidor.
(() => {
  if (window.KontratOrderVisit) return;

  const RETRY = 'Não foi possível salvar agora. Tente de novo.';
  const ERRORS = {
    DOKE_VISIT_TIME_INVALID: 'Escolha um dia e hora que ainda vão chegar.',
    DOKE_VISIT_CHANGED: 'Esse horário mudou. Recarregue a página para ver o atual.',
    DOKE_VISIT_ORDER_NOT_OPEN: 'Este pedido não está mais em andamento.'
  };
  const visits = new Map();
  const checked = new Map();
  const client = () => window.DokeSupabase?.getClient?.() || null;
  const changed = () => document.dispatchEvent(new CustomEvent('kontrat:order-visit-changed'));

  const format = (value) => new Date(value).toLocaleString('pt-BR', {
    weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
  }).replace('.,', ',');

  // Busca no servidor (de novo a cada 8s, junto com a lista) e avisa só quando mudar.
  const get = (orderId) => {
    const id = String(orderId);
    if (Date.now() - (checked.get(id) || 0) > 8000 && client() && /^[0-9a-f-]{36}$/i.test(id)) {
      checked.set(id, Date.now());
      client().from('order_visit_times').select('starts_at,proposed_by,accepted_at').eq('order_id', id).then(({ data, error }) => {
        if (error) return console.warn('[KontratOrderVisit]', error);
        const next = data?.[0] || null;
        if (JSON.stringify(next) === JSON.stringify(visits.get(id) || null)) return null;
        visits.set(id, next);
        return changed();
      });
    }
    return visits.get(id) || null;
  };
  const forget = (id) => checked.delete(id);

  // O que o cartão mostra para quem está olhando.
  const view = (visit, viewerId) => {
    const past = visit && new Date(visit.starts_at) <= new Date();
    if (!visit || (past && !visit.accepted_at)) return { label: '', waitingViewer: false, accept: false, button: 'Combinar horário' };
    const when = format(visit.starts_at);
    if (visit.accepted_at) return { label: `Combinado: ${when}`, waitingViewer: false, accept: false, button: 'Mudar horário' };
    if (visit.proposed_by === viewerId) return { label: `Você sugeriu ${when}`, waitingViewer: false, accept: false, button: 'Mudar horário' };
    return { label: `Sugerido: ${when}`, waitingViewer: true, accept: true, button: 'Sugerir outro' };
  };

  const button = (kind, data, text) => `<button class="order-card__button order-card__button--${kind} doke-btn doke-btn--${kind === 'primary' ? 'primary' : 'ghost'}" type="button" ${data}><span>${text}</span></button>`;

  const actions = (orderId, state) => (state.accept ? button('primary', `data-order-visit-accept="${orderId}"`, 'Aceitar horário') : '')
    + button('secondary', `data-order-visit="${orderId}"`, state.button);

  const rpc = async (name, params) => {
    const { error } = await client().rpc(name, params);
    if (error) throw new Error(ERRORS[error.message] || RETRY);
  };

  const ask = (orderId) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'doke-system-dialog';
    dialog.setAttribute('aria-label', 'Combinar horário');
    const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    dialog.innerHTML = `
      <form class="doke-system-dialog__surface" novalidate>
        <header class="doke-system-dialog__header">
          <h2 class="doke-system-dialog__title">Que dia e hora?</h2>
          <button class="doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-cancel aria-label="Fechar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg></button>
        </header>
        <label class="doke-system-dialog__field doke-field"><span>Dia</span><input class="doke-input" name="day" type="date" min="${today}"></label>
        <label class="doke-system-dialog__field doke-field"><span>Hora</span><input class="doke-input" name="time" type="time"></label>
        <p class="doke-system-dialog__message" role="alert" data-error hidden></p>
        <footer class="doke-system-dialog__actions">
          <button class="doke-btn doke-btn--tonal" type="button" data-cancel>Cancelar</button>
          <button class="doke-btn doke-btn--primary" type="submit">Sugerir</button>
        </footer>
      </form>`;
    document.body.appendChild(dialog);
    const form = dialog.querySelector('form');
    const submit = form.querySelector('[type="submit"]');
    const error = form.querySelector('[data-error]');
    const fail = (message) => { error.textContent = message; error.hidden = false; };
    form.addEventListener('input', () => { error.hidden = true; });
    dialog.querySelectorAll('[data-cancel]').forEach((node) => node.addEventListener('click', () => dialog.close()));
    dialog.addEventListener('close', () => dialog.remove());
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const when = new Date(`${form.day.value}T${form.time.value}`);
      if (Number.isNaN(when.getTime())) return fail('Preencha o dia e a hora.');
      if (when <= new Date()) return fail(ERRORS.DOKE_VISIT_TIME_INVALID);
      submit.disabled = true;
      try {
        await rpc('propose_order_visit', { p_order_id: orderId, p_starts_at: when.toISOString() });
        forget(orderId);
        get(orderId);
        dialog.close();
        changed();
      } catch (failure) {
        fail(failure.message);
        submit.disabled = false;
      }
      return null;
    });
    dialog.showModal();
  };

  const accept = async (orderId, node) => {
    node.disabled = true;
    try {
      await rpc('accept_order_visit', { p_order_id: orderId, p_starts_at: visits.get(orderId)?.starts_at });
    } catch (failure) {
      await window.DokeDialog?.alert(failure.message, { title: 'Não deu certo' });
    }
    forget(orderId);
    get(orderId);
  };

  // Antes do clique do cartão, que abriria os detalhes.
  document.addEventListener('click', (event) => {
    const node = event.target.closest?.('[data-order-visit], [data-order-visit-accept]');
    if (!node) return;
    event.preventDefault();
    event.stopPropagation();
    if (node.dataset.orderVisitAccept) accept(node.dataset.orderVisitAccept, node);
    else ask(node.dataset.orderVisit);
  }, true);

  window.KontratOrderVisit = Object.freeze({ get, view, actions });
})();
