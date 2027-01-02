/* Aviso da página inicial: o que está esperando por quem entrou (serviços, produtos e aluguéis).
   Quem pode ler cada linha é decidido no banco; de quem é a vez, pelas regras de order-turn.js. */
(() => {
  if (window.KontratHomePending) return;

  const SERVICE_STATUS = { requested: 'pending', accepted: 'accepted', quoted: 'quoted', in_progress: 'in_progress' };
  const RENTAL_FIELDS = 'id,item_name,renter_id,owner_id,starts_on,ends_on,rent_cents,deposit_cents,status,pay_by,paid_at,new_starts_on,received_at,returned_at,deposit_returned_at,problem_by,problem_at,team_requested_at';
  let run = 0;

  const rows = async (query) => {
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  };
  const money = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
  const href = (items, sales, extra) => {
    const query = [extra, items ? 'tipo=itens' : '', sales ? 'aba=vendas' : ''].filter(Boolean).join('&');
    return 'pedidos.html' + (query ? '?' + query : '');
  };
  const entry = (kind, id, title, text, button, items, sales, link) =>
    ({ key: `${kind}:${id}:${text}`, title, text, button, items, sales, href: link || href(items, sales) });

  async function services(api, me) {
    const orders = await rows(api.from('orders').select('id,title,status,client_id,professional_id')
      .or(`client_id.eq.${me},professional_id.eq.${me}`).in('status', Object.keys(SERVICE_STATUS))
      .order('updated_at', { ascending: false }).limit(60));
    const ids = (status) => orders.filter((order) => order.status === status).map((order) => order.id);
    const running = ids('in_progress');
    const quoted = ids('quoted');
    const [completions, charges, visits, budgets] = await Promise.all([
      running.length ? rows(api.from('order_completions').select('order_id,status').in('order_id', running)) : [],
      running.length ? rows(api.from('order_charges').select('order_id').eq('status', 'sent').in('order_id', running)) : [],
      running.length ? rows(api.from('order_visit_times').select('order_id,starts_at,proposed_by,accepted_at').in('order_id', running)) : [],
      quoted.length ? rows(api.from('budgets').select('order_id,amount_cents,status,declined_at').in('order_id', quoted).in('status', ['sent', 'accepted'])) : [],
    ]);
    return orders.flatMap((order) => {
      const sales = order.professional_id === me;
      const completion = completions.find((row) => row.order_id === order.id);
      const charge = charges.some((row) => row.order_id === order.id);
      const visit = visits.find((row) => row.order_id === order.id);
      const suggested = !completion && visit && !visit.accepted_at && visit.proposed_by !== me && Date.parse(visit.starts_at) > Date.now();
      const turn = window.KontratOrderTurn(SERVICE_STATUS[order.status], sales,
        { completion: completion?.status || '', openCharge: charge }, '');
      if (!turn && !suggested) return [];
      const budget = budgets.find((row) => row.order_id === order.id && !row.declined_at);
      const [text, button] = suggested ? ['Responda o horário sugerido', 'Ver']
        : order.status === 'requested' ? ['Falta você responder', 'Responder']
          : order.status === 'accepted' ? ['Falta enviar a proposta', 'Abrir']
            : order.status === 'quoted' ? [budget ? `Falta pagar ${money(budget.amount_cents)}` : 'Falta pagar a proposta', 'Pagar']
              : sales ? ['Falta concluir o serviço', 'Abrir']
                : completion ? ['Falta confirmar a conclusão', 'Confirmar'] : ['Falta pagar uma cobrança', 'Ver'];
      return [entry('service', order.id, order.title || 'Pedido', text, button, false, sales,
        `pedidos.html?order=${order.id}${sales ? '&aba=vendas' : ''}`)];
    });
  }

  async function products(api, me) {
    const orders = (await rows(api.from('product_orders')
      .select('id,buyer_id,seller_id,status,items_cents,shipping_cents,refund_requested_at,refund_declined_at,team_decided_at')
      .or(`buyer_id.eq.${me},seller_id.eq.${me}`).in('status', ['awaiting_shipping', 'awaiting_payment', 'paid'])
      .order('created_at', { ascending: false }).limit(60)))
      .filter((order) => window.KontratProductTurn(order, order.buyer_id === me));
    if (!orders.length) return [];
    const items = await rows(api.from('product_order_items').select('order_id,name').in('order_id', orders.map((order) => order.id)));
    return orders.map((order) => {
      const sales = order.seller_id === me;
      const [text, button] = order.status === 'awaiting_payment' ? [`Falta pagar ${money(order.items_cents + (order.shipping_cents || 0))}`, 'Pagar']
        : order.status === 'awaiting_shipping' ? ['Falta informar o frete', 'Informar']
          : ['O cliente informou um problema', 'Responder'];
      return entry('product', order.id, items.find((item) => item.order_id === order.id)?.name || 'Produto', text, button, true, sales);
    });
  }

  async function rentals(api, me) {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const requests = await rows(api.from('rental_requests').select(RENTAL_FIELDS)
      .or(`renter_id.eq.${me},owner_id.eq.${me}`).in('status', ['requested', 'accepted'])
      .order('created_at', { ascending: false }).limit(60));
    return requests.filter((request) => window.KontratRentalTurn(request, request.owner_id === me, today)).map((request) => {
      const owner = request.owner_id === me;
      const current = window.KontratRentalState(request);
      const [text, button] = current === 'problem' ? ['Responda o problema informado', 'Responder']
        : owner ? (current === 'returned' ? ['Falta conferir o item', 'Conferir']
          : request.new_starts_on ? ['Pediram outra data', 'Responder'] : ['Pediram para alugar', 'Responder'])
          : current === 'awaiting_payment' ? [`Falta pagar ${money(request.rent_cents + request.deposit_cents)}`, 'Pagar']
            : current === 'paid' ? ['Falta retirar o item', 'Abrir'] : ['Falta devolver o item', 'Abrir'];
      return entry('rental', request.id, request.item_name, text, button, true, owner);
    });
  }

  const storageKey = (me) => `kontrat.home-pending.closed.${me}`;
  const closed = (me) => {
    try { return JSON.parse(localStorage.getItem(storageKey(me))) || []; } catch { return []; }
  };

  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };
  const copy = (title, text) => {
    const box = node('div', 'home-pending__copy');
    box.append(node('strong', '', title));
    if (text) box.append(node('span', '', text));
    return box;
  };
  const link = (item, label) => {
    const element = node('a', 'doke-btn doke-btn--primary home-pending__action', label);
    element.href = item.href;
    return element;
  };

  function show(section, me, pending) {
    const seen = closed(me);
    section.replaceChildren();
    section.hidden = !pending.some((item) => !seen.includes(item.key));
    if (section.hidden) return;
    const bar = node('div', 'home-pending__bar');
    const close = node('button', 'home-pending__close');
    close.type = 'button';
    close.setAttribute('aria-label', 'Fechar aviso');
    close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"></path></svg>';
    close.addEventListener('click', () => {
      try { localStorage.setItem(storageKey(me), JSON.stringify(pending.map((item) => item.key))); } catch { /* sem armazenamento, o aviso volta */ }
      section.hidden = true;
    });
    let list = null;
    if (pending.length === 1) {
      bar.append(copy(pending[0].title, pending[0].text), link(pending[0], pending[0].button));
    } else {
      bar.append(copy(`${pending.length} esperam você`));
      // Todas na mesma aba de Pedidos: vai até ela. Espalhadas: abre aqui, cada uma com o seu botão.
      const [first] = pending;
      if (pending.every((item) => item.items === first.items && item.sales === first.sales)) {
        bar.append(link({ href: href(first.items, first.sales, 'filtro=action') }, 'Ver'));
      } else {
        list = node('ul', 'home-pending__list');
        list.hidden = true;
        pending.forEach((item) => {
          const row = node('li');
          row.append(copy(item.title, item.text), link(item, item.button));
          list.append(row);
        });
        const toggle = node('button', 'doke-btn doke-btn--primary home-pending__action', 'Ver');
        toggle.type = 'button';
        toggle.setAttribute('aria-expanded', 'false');
        toggle.addEventListener('click', () => {
          list.hidden = !list.hidden;
          toggle.setAttribute('aria-expanded', String(!list.hidden));
        });
        bar.append(toggle);
      }
    }
    bar.append(close);
    section.append(bar, ...(list ? [list] : []));
  }

  async function render() {
    const section = document.querySelector('[data-home-pending]');
    if (!section) return;
    const turn = ++run;
    const api = window.DokeSupabase?.getClient();
    const me = api && (await api.auth.getSession()).data?.session?.user?.id;
    if (!me) { section.hidden = true; section.replaceChildren(); return; }
    // Uma busca que falhe não esconde as outras.
    const found = await Promise.allSettled([services(api, me), products(api, me), rentals(api, me)]);
    if (turn !== run) return;
    found.filter((result) => result.status === 'rejected').forEach((result) => console.warn('[KontratHomePending]', result.reason));
    show(section, me, found.flatMap((result) => result.value || []));
  }

  const start = () => render().catch((error) => console.warn('[KontratHomePending]', error));
  window.KontratHomePending = Object.freeze({ render: start });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  document.addEventListener('doke:route-ready', start);
  document.addEventListener('doke:auth-session-change', start);
})();
