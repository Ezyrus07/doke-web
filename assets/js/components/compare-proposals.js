// Comparar propostas lado a lado: aparece quando há duas ou mais esperando a decisão de quem contratou.
// Só lê; pagar e recusar continuam na conversa de cada pedido.
(function (root) {
  'use strict';
  if (root.KontratCompareProposals) return;

  const money = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  async function read(api) {
    const viewer = (await api.auth.getSession()).data?.session?.user?.id;
    if (!viewer) return [];
    const orders = (await api.from('orders').select('id,title,professional_id').eq('client_id', viewer).eq('status', 'quoted')).data || [];
    if (orders.length < 2) return [];
    const budgets = (await api.from('budgets').select('order_id,amount_cents,details,created_at,declined_at,status,valid_until')
      .in('order_id', orders.map((order) => order.id)).order('created_at', { ascending: false })).data || [];
    const people = (await api.from('user_profiles').select('user_id,username').in('user_id', orders.map((order) => order.professional_id))).data || [];
    // O pedido continua "quoted" depois da aprovação; quem sabe é o registro da decisão.
    const decided = await Promise.all(orders.map(async (order) => {
      const { data, error } = await api.rpc('read_order_proposal_decision', { p_order_id: order.id });
      if (error) throw error;
      return Boolean(data);
    }));
    // Só a versão mais nova de cada pedido; recusada, vencida ou já aprovada não entra.
    return orders.filter((order, index) => !decided[index]).map((order) => ({
      order,
      budget: budgets.find((budget) => budget.order_id === order.id),
      username: people.find((person) => person.user_id === order.professional_id)?.username
    })).filter((item) => item.budget && !item.budget.declined_at && item.budget.status === 'sent'
      && !(item.budget.valid_until && new Date(item.budget.valid_until) <= new Date()))
      .sort((a, b) => a.budget.amount_cents - b.budget.amount_cents);
  }

  function column(item) {
    const { order, budget, username } = item;
    const details = budget.details || {};
    const box = node('article', 'compare__item');
    box.append(node('h3', '', username ? '@' + username : 'Profissional'), node('p', 'compare__service', order.title),
      node('strong', 'compare__price', money(budget.amount_cents)));
    const list = node('dl', 'compare__list');
    [['Inclui', details.included],
      ['Material', details.material && (details.material === 'incluso' ? 'Incluso' : 'Por sua conta')],
      ['Prazo', details.days && details.days + (details.days === 1 ? ' dia' : ' dias')],
      ['Não inclui', details.excluded]].forEach(([label, value]) => {
      list.append(node('dt', '', label), node('dd', '', value || 'Não informado'));
    });
    const open = node('button', 'doke-btn doke-btn--primary', 'Abrir conversa');
    open.type = 'button';
    open.addEventListener('click', () => {
      box.closest('dialog').close();
      const address = 'mensagens.html?order=' + encodeURIComponent(order.id);
      if (root.DokeNavigate) root.DokeNavigate(address); else root.location.assign(address);
    });
    box.append(list, open);
    return box;
  }

  function show(items) {
    const dialog = node('dialog', 'doke-native-overlay compare');
    dialog.setAttribute('aria-labelledby', 'compare-title');
    const surface = node('section', 'doke-modal-surface compare__surface');
    const header = node('header', 'doke-modal-header');
    const title = node('h2', 'doke-modal-title', 'Comparar propostas');
    title.id = 'compare-title';
    const close = node('button', 'doke-close-button doke-icon-btn doke-icon-btn--flat');
    close.type = 'button';
    close.setAttribute('aria-label', 'Fechar');
    close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>';
    close.addEventListener('click', () => dialog.close());
    header.append(title, close);
    const body = node('div', 'doke-modal-body compare__grid');
    body.append(...items.map(column));
    surface.append(header, body);
    dialog.append(surface);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  }

  async function render() {
    const slot = document.querySelector('[data-compare-proposals]');
    const api = root.DokeSupabase?.getClient();
    if (!slot || !api) return;
    try {
      const items = await read(api);
      slot.hidden = items.length < 2;
      if (items.length < 2) { slot.replaceChildren(); return; }
      const button = node('button', 'doke-btn doke-btn--tonal', 'Comparar ' + items.length + ' propostas');
      button.type = 'button';
      button.addEventListener('click', () => show(items));
      slot.replaceChildren(button);
    } catch (error) {
      slot.hidden = true;
      console.warn('[KontratCompare]', error);
    }
  }

  root.KontratCompareProposals = Object.freeze({ render });
  document.addEventListener('doke:route-ready', render);
  render();
})(window);
