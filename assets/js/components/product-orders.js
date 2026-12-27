// Meus pedidos de produto: o que comprei e o que vendi. Frete e cancelamento passam pelo banco.
(function (root) {
  'use strict';
  const products = root.KontratProfileProducts;
  if (!products || root.KontratProductOrders) return;
  const { money, cents } = products;

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }
  function button(style, text, action) {
    const element = node('button', 'doke-btn doke-btn--' + style, text);
    element.type = 'button';
    if (action) element.addEventListener('click', action);
    return element;
  }
  const rows = (result) => { if (result.error) throw result.error; return result.data || []; };

  async function read(api, viewer) {
    const orders = rows(await api.from('product_orders').select('*').order('created_at', { ascending: false }).limit(60));
    if (!orders.length) return [];
    const items = rows(await api.from('product_order_items').select('*').in('order_id', orders.map((order) => order.id)).order('line'));
    const others = [...new Set(orders.map((order) => order.buyer_id === viewer ? order.seller_id : order.buyer_id))];
    const people = rows(await api.from('user_profiles').select('user_id,username').in('user_id', others));
    return orders.map((order) => {
      const other = order.buyer_id === viewer ? order.seller_id : order.buyer_id;
      return { ...order, bought: order.buyer_id === viewer, items: items.filter((item) => item.order_id === order.id),
        username: people.find((person) => person.user_id === other)?.username };
    });
  }

  const STATUS = {
    awaiting_shipping: ['Aguardando o frete', 'Informe o frete'],
    awaiting_payment: ['Aguardando pagamento', 'Aguardando o comprador pagar'],
    cancelled: ['Cancelado', 'Cancelado']
  };

  function card(api, order, changed) {
    const box = node('li', 'orders-product__card');
    const head = node('div', 'orders-product__head');
    head.append(node('strong', '', order.username ? '@' + order.username : order.bought ? 'Vendedor' : 'Comprador'),
      node('span', 'orders-product__status', STATUS[order.status]?.[order.bought ? 0 : 1] || order.status));
    const list = node('ul', 'orders-product__items');
    order.items.forEach((item) => list.append(node('li', '', item.quantity + '× ' + item.name
      + (item.variant_label === 'Único' ? '' : ' · ' + item.variant_label))));
    const shipping = order.method === 'pickup' ? 'Retirada'
      : order.shipping_cents === null ? 'Frete a informar' : 'Frete ' + money(order.shipping_cents);
    const total = node('p', 'orders-product__total');
    total.append(node('span', '', shipping), node('strong', '', money(order.items_cents + (order.shipping_cents || 0))));
    box.append(head, list, total);
    if (!order.bought && order.method === 'delivery' && order.status !== 'cancelled') {
      box.append(node('p', 'orders-product__muted', 'Entregar em ' + order.district + ', ' + order.city + '/' + order.state
        + ' · CEP ' + String(order.postal_code).replace(/^(\d{5})/, '$1-')));
    }
    if (order.status === 'cancelled') return box;

    const error = node('p', 'orders-product__error');
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const say = (text) => { error.textContent = text; error.hidden = false; };
    const run = async (control, name, args) => {
      control.disabled = true;
      error.hidden = true;
      const result = await api.rpc(name, args);
      if (!result.error) { await changed(); return; }
      console.warn('[KontratOrders:' + name + ']', result.error);
      control.disabled = false;
      say('Não foi possível. O pedido pode ter mudado; atualize a página.');
    };
    if (!order.bought && order.method === 'delivery') {
      const form = node('form', 'orders-product__shipping');
      form.noValidate = true;
      const label = node('label', 'doke-field');
      const input = node('input', 'doke-input');
      input.inputMode = 'decimal';
      input.placeholder = 'Ex.: 12,00';
      input.value = order.shipping_cents === null ? '' : (order.shipping_cents / 100).toFixed(2).replace('.', ',');
      label.append(node('span', '', 'Valor do frete'), input);
      const send = button(order.shipping_cents === null ? 'primary' : 'tonal', order.shipping_cents === null ? 'Informar frete' : 'Mudar frete');
      send.type = 'submit';
      form.append(label, send);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        // Zero é frete grátis.
        const value = /^0([.,]0{1,2})?$/.test(input.value.trim()) ? 0 : cents(input.value);
        if (!Number.isInteger(value) || value < 0 || value > 100000) { say('Escreva o frete entre 0 e 1.000,00.'); input.focus(); return; }
        run(send, 'set_product_order_shipping', { p_order_id: order.id, p_cents: value });
      });
      box.append(form);
    }
    if (order.bought && order.status === 'awaiting_payment') {
      box.append(node('p', 'orders-product__muted', 'O pagamento pelo site ainda está sendo preparado.'));
    }
    const cancel = button('ghost doke-btn--sm', 'Cancelar pedido', async () => {
      if (!await root.DokeDialog.confirm('A outra pessoa verá o pedido como cancelado.', { title: 'Cancelar pedido?', confirmText: 'Cancelar pedido', cancelText: 'Voltar', danger: true })) return;
      await run(cancel, 'cancel_product_order', { p_order_id: order.id });
    });
    box.append(error, cancel);
    return box;
  }

  async function render(container, api) {
    const viewer = (await api.auth.getSession()).data?.session?.user?.id;
    if (!viewer) {
      const gate = node('div', 'doke-empty-state');
      const link = node('a', 'doke-btn doke-btn--primary', 'Entrar');
      link.href = 'auth/login.html?next=' + encodeURIComponent(root.location.pathname + root.location.search);
      gate.append(node('h3', '', 'Entre para ver os seus pedidos'), link);
      container.replaceChildren(gate);
      return;
    }
    // O aviso de pedido novo já abre em "Vendi".
    let tab = new URLSearchParams(root.location.search).get('aba') === 'vendas' ? 'sold' : '';
    async function refresh() {
      const orders = await read(api, viewer);
      // Quem só vende já cai em "Vendi".
      if (!tab) tab = orders.length && orders.every((order) => !order.bought) ? 'sold' : 'bought';
      const tabs = node('div', 'orders-product__tabs');
      tabs.setAttribute('role', 'group');
      tabs.setAttribute('aria-label', 'Tipo de pedido');
      [['bought', 'Comprei'], ['sold', 'Vendi']].forEach(([key, label]) => {
        const choice = button(tab === key ? 'primary' : 'tonal', label, () => { tab = key; refresh(); });
        choice.setAttribute('aria-pressed', String(tab === key));
        tabs.append(choice);
      });
      const shown = orders.filter((order) => order.bought === (tab === 'bought'));
      let body;
      if (shown.length) {
        body = node('ul', 'orders-product__list');
        body.append(...shown.map((order) => card(api, order, refresh)));
      } else {
        body = node('div', 'doke-empty-state');
        const link = node('a', 'doke-btn doke-btn--primary', tab === 'bought' ? 'Ver produtos' : 'Vender produto');
        link.href = tab === 'bought' ? 'produtos.html' : 'vender-produto.html';
        body.append(node('h3', '', tab === 'bought' ? 'Você ainda não pediu nada' : 'Ninguém pediu ainda'), link);
      }
      container.replaceChildren(tabs, body);
    }
    await refresh();
  }

  root.KontratProductOrders = Object.freeze({ render });
})(window);
