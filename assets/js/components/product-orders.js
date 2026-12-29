// Meus pedidos de produto: o que comprei e o que vendi. Frete e cancelamento passam pelo banco.
(function (root) {
  'use strict';
  const products = root.KontratProfileProducts;
  if (!products || root.KontratProductOrders) return;
  const { money, cents, columns, coverOf, pathOf, signedUrls } = products;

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

  // Foto de capa de cada produto pedido; sem acesso ao produto, fica o quadro vazio.
  async function photos(api, items) {
    try {
      const ids = [...new Set(items.map((item) => item.product_id).filter(Boolean))];
      if (!ids.length) return new Map();
      const found = rows(await api.from('products').select(columns).in('id', ids));
      const urls = found.length ? await signedUrls(api, found) : new Map();
      return new Map(found.map((row) => {
        const cover = coverOf(row);
        return [row.id, cover && urls.get(pathOf(row.seller_id, cover.id))];
      }));
    } catch (error) {
      console.warn('[KontratOrders:photos]', error);
      return new Map();
    }
  }
  function photo(url) {
    const box = node(url ? 'img' : 'span', 'orders-product__photo');
    if (url) { box.src = url; box.alt = ''; }
    return box;
  }
  const chip = (order) => node('span', 'orders-product__chip orders-product__chip--' + order.status,
    (order.received_at && order.status === 'paid' ? ['Recebido', 'Entregue'] : STATUS[order.status])?.[order.bought ? 0 : 1] || order.status);
  // O caminho do pedido: o que já foi e o que falta.
  function steps(order) {
    // A etapa do frete só existe nos pedidos antigos, que nasceram sem o valor.
    const names = order.status === 'awaiting_shipping' ? ['Pedido', 'Frete', 'Pagamento']
      : ['Pedido', 'Pagamento', order.method === 'pickup' ? 'Retirada' : 'Entrega'];
    const now = order.status === 'paid' ? 2 : 1;
    const list = node('ol', 'orders-product__steps');
    names.forEach((name, index) => {
      const step = node('li', index < now ? 'is-done' : index === now ? 'is-current' : '', name);
      if (index === now) step.setAttribute('aria-current', 'step');
      list.append(step);
    });
    return list;
  }

  const PROBLEM_BUCKET = 'product-problem-media';
  // O CEP fica de fora: ele vem junto do endereço, que quem vende só lê enquanto precisa entregar.
  const COLUMNS = 'id,buyer_id,seller_id,method,status,items_cents,shipping_cents,district,city,state,cancelled_by,created_at,updated_at,'
    + 'paid_at,payment_method,received_at,refund_requested_at,refund_reason,refund_declined_at,refund_declined_reason,refunded_at,'
    + 'team_requested_at,team_decided_at,team_decision_reason,problem_photo,conversation_id,cancel_reason';

  async function read(api, viewer) {
    const orders = rows(await api.from('product_orders').select(COLUMNS).order('created_at', { ascending: false }).limit(60));
    if (!orders.length) return [];
    const items = rows(await api.from('product_order_items').select('*').in('order_id', orders.map((order) => order.id)).order('line'));
    const others = [...new Set(orders.map((order) => order.buyer_id === viewer ? order.seller_id : order.buyer_id))];
    const people = rows(await api.from('user_profiles').select('user_id,username').in('user_id', others));
    const covers = await photos(api, items);
    // Quem vende só recebe o endereço completo do pedido pago.
    const toDeliver = orders.filter((order) => order.seller_id === viewer && order.status === 'paid' && order.method === 'delivery').map((order) => order.id);
    const addresses = toDeliver.length ? rows(await api.from('product_order_addresses').select('*').in('order_id', toDeliver)) : [];
    const received = orders.filter((order) => order.buyer_id === viewer && order.received_at).map((order) => order.id);
    const reviews = received.length ? rows(await api.rpc('list_my_product_order_reviews', { p_order_ids: received })) : [];
    for (const order of orders.filter((row) => row.problem_photo)) {
      const signed = await api.storage.from(PROBLEM_BUCKET).createSignedUrl(order.buyer_id + '/' + order.problem_photo, 3600);
      order.photoUrl = signed.data?.signedUrl;
    }
    return orders.map((order) => {
      const other = order.buyer_id === viewer ? order.seller_id : order.buyer_id;
      return { ...order, bought: order.buyer_id === viewer,
        address: addresses.find((row) => row.order_id === order.id),
        reviews: reviews.filter((row) => row.order_id === order.id),
        items: items.filter((item) => item.order_id === order.id).map((item) => ({ ...item, photo: covers.get(item.product_id) })),
        username: people.find((person) => person.user_id === other)?.username };
    });
  }

  const STATUS = {
    awaiting_shipping: ['Aguardando o frete', 'Informe o frete'],
    awaiting_payment: ['Aguardando pagamento', 'Aguardando o comprador pagar'],
    paid: ['Pago', 'Pago · separe o pedido'],
    refunded: ['Reembolsado', 'Reembolsado'],
    cancelled: ['Cancelado', 'Cancelado']
  };

  // Um por produto, mesmo que o pedido traga o mesmo item duas vezes.
  const reviewable = (order) => order.items.filter((item, index) => item.product_id
    && order.items.findIndex((other) => other.product_id === item.product_id) === index);

  // Logo depois de receber é quando a pessoa mais avalia; quem fecha a janela não vê a do item seguinte.
  async function askAll(api, order, changed) {
    let sent = false;
    for (const item of reviewable(order)) {
      if (order.reviews.some((review) => review.product_id === item.product_id)) continue;
      if (!await root.DokeReview.askProduct(api, order.id, item)) break;
      sent = true;
    }
    if (sent) await changed();
  }

  // Um pedido pago: quem comprou confirma que recebeu e depois avalia cada produto.
  function afterPayment(api, order, box, changed) {
    if (!order.received_at) {
      if (!order.bought) return;
      const confirm = button('primary', 'Recebi o produto', async () => {
        if (!await root.DokeDialog.confirm('Confirme só quando o produto estiver com você.', { title: 'Recebeu o produto?', confirmText: 'Recebi', cancelText: 'Ainda não' })) return;
        confirm.disabled = true;
        const result = await api.rpc('confirm_product_received', { p_order_id: order.id });
        if (!result.error) { await changed(); await askAll(api, order, changed); return; }
        console.warn('[KontratOrders:received]', result.error);
        confirm.disabled = false;
        box.append(node('p', 'orders-product__error', 'Não foi possível. Atualize a página e confira.'));
      });
      box.append(confirm);
      return;
    }
    if (!order.bought) return;
    const products = reviewable(order);
    products.forEach((item) => {
      const done = order.reviews.find((review) => review.product_id === item.product_id);
      const name = products.length > 1 ? ' ' + item.name : '';
      box.append(done ? node('p', 'orders-product__muted', 'Sua avaliação' + (name && ' de' + name) + ': ' + root.DokeReview.starsText(done.rating))
        : button('primary', 'Avaliar' + name, async () => {
          if (await root.DokeReview.askProduct(api, order.id, item)) await changed();
        }));
      // A página do produto mostra o preço e o estoque de hoje.
      const again = node('a', 'doke-btn doke-btn--tonal doke-btn--sm', 'Comprar novamente' + name);
      again.href = 'produto.html?id=' + item.product_id;
      box.append(again);
    });
  }

  // Janela com um motivo escrito; se o banco recusar, o texto continua lá.
  const PROBLEMS = ['Não recebi o produto', 'Chegou quebrado ou estragado', 'Veio diferente do anunciado', 'Faltou item do pedido', 'Me arrependi da compra', 'Outro motivo'];
  // Envio com a janela que gira e termina no visto; em caso de erro ela sai e o que foi escrito continua.
  async function deliver(request, [title, message]) {
    const status = root.KontratSubmitDialog?.create(document.body, { href: '#', action: 'Entendi', onAction: () => {} });
    status?.pending('Enviando…', 'Não feche a página.');
    // A chamada do Supabase só tem then: .catch quebraria antes de enviar.
    let result;
    try { result = await request(); } catch (error) { result = { error }; }
    if (result.error) status?.hide();
    else status?.success(title, message);
    return result;
  }
  const PHOTO_FIELD = '<label class="doke-upload-card doke-chat-dialog__upload" data-upload-idle="Toque para escolher"><input type="file" accept="image/jpeg,image/png,image/webp"><span>Foto do problema (opcional)</span><small data-upload-status aria-live="polite">Toque para escolher</small></label>';
  const askReason = (title, confirmText, send, done, min = 3, photoField = '') => root.DokeChatDialog.open({
    title,
    confirmText,
    bodyHtml: '<textarea class="doke-chat-dialog__text" rows="3" maxlength="500" aria-label="Motivo" placeholder="Escreva o motivo"></textarea>' + photoField,
    collect: (dialog) => ({ reason: dialog.querySelector('textarea').value.trim(), files: Array.from(dialog.querySelector('input[type="file"]')?.files || []) }),
    errorText: (failure) => String(failure?.message).includes('REASON') ? `Escreva pelo menos ${min} letras.` : 'Não foi possível. O pedido pode ter mudado.',
    submit: async ({ reason, files }) => {
      if (reason.length < min) throw new Error('DOKE_REASON_REQUIRED');
      const result = await deliver(() => send(reason, files), done);
      if (result.error) throw result.error;
      return true;
    }
  });
  const refundOpen = (order) => order.status === 'paid' && Boolean(order.refund_requested_at) && !order.refund_declined_at && !order.team_decided_at;
  const teamPending = (order) => order.status === 'paid' && Boolean(order.team_requested_at) && !order.team_decided_at;
  // A equipe entra depois da recusa, ou se quem vende não responder em 3 dias.
  const canAskTeam = (order) => !order.team_requested_at
    && Boolean(order.refund_declined_at || Date.now() - new Date(order.refund_requested_at) >= 3 * 86400000);

  // Foto e conversa do problema, para os dois lados.
  function evidence(api, order, box, inChat) {
    if (order.photoUrl) {
      const link = node('a', 'doke-btn doke-btn--tonal doke-btn--sm', 'Ver foto');
      Object.assign(link, { href: order.photoUrl, target: '_blank', rel: 'noopener' });
      box.append(link);
    }
    if (inChat) return;
    const talk = button('tonal doke-btn--sm', 'Conversar', async () => {
      const { data, error } = await api.rpc('open_product_order_conversation', { p_order_id: order.id });
      if (error) { console.warn('[KontratOrders:chat]', error); box.append(node('p', 'orders-product__error', 'Não foi possível abrir a conversa.')); return; }
      // Carregamento completo: a lista de Mensagens precisa vir já com a conversa nova.
      root.location.assign('mensagens.html?conversation=' + encodeURIComponent(data));
    });
    box.append(talk);
  }

  // Problema em um pedido pago: quem comprou informa, quem vende reembolsa ou recusa.
  function refund(api, order, box, changed, inChat) {
    if (order.refund_requested_at) evidence(api, order, box, inChat);
    const answer = (accept, reason) => api.rpc('answer_product_refund', { p_order_id: order.id, p_accept: accept, p_reason: reason });
    if (order.bought) {
      if (order.refund_requested_at) {
        box.append(node('p', 'orders-product__muted', order.team_decided_at ? 'A equipe manteve a recusa: ' + order.team_decision_reason
          : teamPending(order) ? 'A equipe vai analisar.'
            : order.refund_declined_at ? 'Reembolso recusado: ' + order.refund_declined_reason : 'Problema informado. Aguardando quem vende.'));
        if (canAskTeam(order)) {
          const help = button('tonal doke-btn--sm', 'Pedir ajuda da equipe', async () => {
            if (!await root.DokeDialog.confirm('A equipe vê o seu relato e a resposta de quem vende.', { title: 'Pedir ajuda da equipe?', confirmText: 'Pedir ajuda', cancelText: 'Voltar' })) return;
            help.disabled = true;
            const result = await deliver(() => api.rpc('request_product_refund_help', { p_order_id: order.id }), ['Ajuda pedida', 'A equipe vai analisar.']);
            if (!result.error) { await changed(); return; }
            console.warn('[KontratOrders:help]', result.error);
            help.disabled = false;
            box.append(node('p', 'orders-product__error', 'Não foi possível. Atualize a página e confira.'));
          });
          box.append(help);
        }
      } else if (!order.received_at || Date.now() - new Date(order.received_at) < 7 * 86400000) {
        box.append(button('tonal doke-btn--sm', 'Tive um problema', async () => {
          // Quem já confirmou o recebimento não escolhe "Não recebi".
          const options = PROBLEMS.slice(order.received_at ? 1 : 0).map((label) => ({ id: label, label }));
          const picked = await root.DokeChatDialog.chooseOne({ title: 'O que aconteceu?', options });
          if (!picked) return;
          const send = (details, files) => root.DokeReview.withPhotos(api, PROBLEM_BUCKET, files, ([photo]) => api.rpc('request_product_refund',
            { p_order_id: order.id, p_reason: picked === 'Outro motivo' ? details : (picked + '. ' + details).slice(0, 500), p_photo: photo || null }));
          if (await askReason(picked, 'Enviar', send, ['Problema enviado', 'Quem vende já foi avisado.'], 10, PHOTO_FIELD)) await changed();
        }));
      }
      return;
    }
    if (teamPending(order)) box.append(node('p', 'orders-product__muted', 'O cliente pediu ajuda da equipe.'));
    else if (order.team_decided_at) box.append(node('p', 'orders-product__muted', 'A equipe manteve a recusa.'));
    if (refundOpen(order)) {
      box.append(...(inChat ? [] : [node('p', '', 'Informou um problema: ' + order.refund_reason)]), button('tonal doke-btn--sm', 'Não aceitar', async () => {
        if (await askReason('Por que não aceita?', 'Não aceitar', (reason) => answer(false, reason), ['Resposta enviada', 'O cliente já foi avisado.'])) await changed();
      }));
    }
    const give = button(refundOpen(order) ? 'primary' : 'tonal doke-btn--sm', refundOpen(order) ? 'Aceitar' : 'Reembolsar', async () => {
      if (!await root.DokeDialog.confirm('O pedido é desfeito. É um teste: nenhum valor é movimentado.', { title: 'Reembolsar o pedido?', confirmText: refundOpen(order) ? 'Aceitar' : 'Reembolsar', cancelText: 'Voltar' })) return;
      give.disabled = true;
      const result = await answer(true, '');
      if (!result.error) { await changed(); return; }
      console.warn('[KontratOrders:refund]', result.error);
      give.disabled = false;
      box.append(node('p', 'orders-product__error', 'Não foi possível. Atualize a página e confira.'));
    });
    box.append(give);
  }

  function card(api, order, changed) {
    const box = node('li', 'orders-product__card' + (order.status === 'cancelled' ? ' orders-product__card--cancelled' : '')
      + (rank(order) === 0 ? ' orders-product__card--action' : '') + (order.received_at || order.status === 'refunded' ? ' orders-product__card--done' : ''));
    const head = node('div', 'orders-product__head');
    const when = order.created_at ? new Date(order.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) : '';
    const who = order.username ? '@' + order.username : order.bought ? 'Vendedor' : 'Comprador';
    head.append(chip(order), node('small', 'orders-product__muted', [who, when].filter(Boolean).join(' · ')));
    const list = node('ul', 'orders-product__items');
    order.items.forEach((item) => {
      const line = node('li');
      const copy = node('span');
      copy.append(node('strong', '', item.name), node('small', 'orders-product__muted',
        item.quantity + (item.quantity > 1 ? ' unidades' : ' unidade') + (item.variant_label === 'Único' ? '' : ' · ' + item.variant_label)));
      line.append(photo(item.photo), copy);
      list.append(line);
    });
    const shipping = order.method === 'pickup' ? 'Retirada'
      : order.shipping_cents === null ? 'Frete a informar' : order.shipping_cents ? 'Entrega ' + money(order.shipping_cents) : 'Entrega grátis';
    const total = node('p', 'orders-product__total');
    const label = node('span', '', 'Total');
    label.append(node('small', 'orders-product__muted', shipping));
    total.append(label, node('strong', '', money(order.items_cents + (order.shipping_cents || 0))));
    box.append(head, ...(['cancelled', 'refunded'].includes(order.status) || order.received_at ? [] : [steps(order)]), list, total);
    if (order.status === 'cancelled' && order.cancel_reason) box.append(node('p', 'orders-product__muted', 'Motivo: ' + order.cancel_reason));
    if (!order.bought && order.method === 'delivery' && order.status !== 'cancelled') {
      const street = order.address ? [order.address.recipient, order.address.street + ', ' + order.address.number, order.address.complement]
        .filter(Boolean).join(' · ') + ' · ' : '';
      box.append(node('p', 'orders-product__muted', (order.received_at ? 'Entregue em ' : 'Entregar em ') + street + order.district + ', ' + order.city + '/' + order.state
        + (order.address ? ' · CEP ' + String(order.address.postal_code).replace(/^(\d{5})/, '$1-') : '')));
    }
    if (order.status === 'paid') afterPayment(api, order, box, changed);
    if (order.status === 'paid') refund(api, order, box, changed);
    if (['cancelled', 'paid', 'refunded'].includes(order.status)) return box;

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
    // Só pedido antigo chega sem o valor da entrega.
    if (!order.bought && order.method === 'delivery' && order.status === 'awaiting_shipping') {
      const form = node('form', 'orders-product__shipping');
      form.noValidate = true;
      const label = node('label', 'doke-field');
      const input = node('input', 'doke-input');
      input.inputMode = 'decimal';
      input.placeholder = 'Ex.: 12,00';
      label.append(node('span', '', 'Valor do frete'), input);
      const send = button('primary', 'Informar frete');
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
      box.append(button('primary', 'Pagar', () => root.DokeTestPayment.open({
        kind: 'product', cents: order.items_cents + (order.shipping_cents || 0), provider: order.username ? '@' + order.username : '',
        service: order.items.map((item) => item.name).join(', '), onPaid: changed,
        pay: async (method, cents) => {
          const result = await api.rpc('pay_product_order_test', { p_order_id: order.id, p_expected_cents: cents, p_method: method });
          if (result.error) throw result.error;
        }
      })));
    }
    const cancel = button('tonal doke-btn--sm', 'Cancelar pedido', async () => {
      const dialog = root.DokeDeclineReasonDialog;
      const reason = await dialog.request({ kind: order.bought ? 'productCancelBuyer' : 'productCancelSeller' });
      if (reason === null) return;
      await run(cancel, 'cancel_product_order', { p_order_id: order.id, p_reason: reason === dialog.SKIP ? null : reason });
    });
    box.append(error, cancel);
    return box;
  }

  // Enquanto o banco responde, o desenho de dois pedidos já ocupa o lugar.
  function skeleton() {
    const bar = (name) => node('span', 'doke-skeleton-line orders-skeleton__' + name);
    const box = node('div', 'orders-skeleton');
    box.setAttribute('aria-busy', 'true');
    const list = node('ul', 'orders-product__list');
    for (let index = 0; index < 2; index += 1) {
      const card = node('li', 'orders-product__card');
      const item = node('div', 'orders-skeleton__item');
      const copy = node('span');
      copy.append(bar('name'), bar('text'));
      item.append(bar('photo'), copy);
      card.append(bar('chip'), bar('steps'), item, bar('total'), bar('button'));
      list.append(card);
    }
    list.setAttribute('aria-hidden', 'true');
    box.append(node('span', 'sr-only', 'Carregando os pedidos…'), list);
    return box;
  }

  // Primeiro o que espera por quem está vendo, cancelados por último.
  const rank = (order) => order.status === 'cancelled' ? 2
    : order.status === (order.bought ? 'awaiting_payment' : 'awaiting_shipping') || (!order.bought && refundOpen(order)) ? 0 : 1;

  // `sales` escolhe o lado: o que vendi ou o que comprei. `changed` recebe quantos há nele.
  async function render(container, api, { sales = false, changed = () => {} } = {}) {
    container.replaceChildren(skeleton());
    const viewer = (await api.auth.getSession()).data?.session?.user?.id;
    if (!viewer) { container.replaceChildren(); changed(0); return; }
    async function refresh() {
      const orders = (await read(api, viewer)).filter((order) => order.bought !== sales)
        .sort((first, second) => rank(first) - rank(second));
      // O que já foi recebido desce para o histórico; em cima fica o que ainda está andando.
      const listOf = (items) => {
        const list = node('ul', 'orders-product__list');
        list.append(...items.map((order) => card(api, order, refresh)));
        return list;
      };
      const done = (order) => order.status === 'refunded' || (Boolean(order.received_at) && !refundOpen(order) && !teamPending(order));
      const past = orders.filter(done);
      container.replaceChildren(listOf(orders.filter((order) => !done(order))),
        ...(past.length ? [node('h2', 'orders-product__history', 'Histórico de pedidos'), listOf(past)] : []));
      changed(orders.length);
      root.KontratLiveReload?.watch(container.firstElementChild, /^product_order/, refresh);
    }
    await refresh();
  }

  // Atalho para a compra mais recente ainda aberta, embaixo da busca. Sem nenhuma, não há atalho.
  async function latest(api) {
    const viewer = (await api.auth.getSession()).data?.session?.user?.id;
    if (!viewer) return null;
    const order = rows(await api.from('product_orders').select(COLUMNS).eq('buyer_id', viewer)
      .order('created_at', { ascending: false }).limit(5)).find((row) => row.buyer_id === viewer && !['cancelled', 'refunded'].includes(row.status) && !row.received_at);
    if (!order) return null;
    const items = rows(await api.from('product_order_items').select('*').in('order_id', [order.id]).order('line'));
    if (!items.length) return null;
    const covers = await photos(api, items.slice(0, 1));
    const link = node('a', 'orders-product__latest');
    link.href = 'produtos.html?ver=pedidos';
    const copy = node('span');
    copy.append(node('small', 'orders-product__muted', 'Seu último pedido'),
      node('strong', '', items[0].name + (items.length > 1 ? ' e mais ' + (items.length - 1) : '')));
    link.append(photo(covers.get(items[0].product_id)), copy, chip({ ...order, bought: true }));
    return link;
  }

  const problemStatus = (order) => order.status === 'paid' ? 'Problema informado' : 'Pedido encerrado';

  // As conversas de pedido de produto, com o item e a situação, para a lista de Mensagens. Só vêm as de quem participa.
  async function conversations(api) {
    const list = rows(await api.from('product_orders').select('id,conversation_id,status').not('conversation_id', 'is', null));
    if (!list.length) return [];
    const items = rows(await api.from('product_order_items').select('order_id,name').in('order_id', list.map((order) => order.id)));
    return list.map((order) => ({
      id: order.conversation_id,
      name: items.filter((item) => item.order_id === order.id).map((item) => item.name).join(', '),
      status: problemStatus(order)
    }));
  }

  // O pedido de produto de uma conversa de Mensagens; só quem participa dele recebe algo.
  async function forConversation(api, conversationId) {
    const [order] = rows(await api.from('product_orders').select(COLUMNS).eq('conversation_id', conversationId).limit(1));
    if (!order) return null;
    const items = rows(await api.from('product_order_items').select('*').eq('order_id', order.id).order('line'));
    const covers = await photos(api, items);
    const viewer = (await api.auth.getSession()).data?.session?.user?.id;
    const bought = order.buyer_id === viewer;
    if (order.problem_photo) {
      const signed = await api.storage.from(PROBLEM_BUCKET).createSignedUrl(order.buyer_id + '/' + order.problem_photo, 3600);
      order.photoUrl = signed.data?.signedUrl;
    }
    return {
      // Os mesmos botões do pedido (reembolsar, recusar, pedir ajuda), dentro da conversa.
      actions: (box, changed) => { if (order.status === 'paid') refund(api, { ...order, bought }, box, changed, true); },
      name: items.map((item) => item.name).join(', '),
      // [rótulo, valor, linha inteira]
      facts: [['Total', money(order.items_cents + (order.shipping_cents || 0))],
        ['Quantidade', items.reduce((total, item) => total + item.quantity, 0)], ['Problema', order.refund_reason || '', true]],
      status: problemStatus(order),
      cover: covers.get(items[0]?.product_id) || '',
      href: bought ? 'produtos.html?ver=pedidos' : 'pedidos.html?aba=vendas&tipo=produtos'
    };
  }

  root.KontratProductOrders = Object.freeze({ render, latest, skeleton, forConversation, conversations, photos, photo });
})(window);
