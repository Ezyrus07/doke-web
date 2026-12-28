// Pedido de aluguel na página do item: quem aluga escolhe as datas; o dono responde. Preço, datas e permissão quem confere é o banco.
(function (root) {
  'use strict';

  const products = root.KontratProfileProducts;
  if (!products || root.KontratRentalBox) return;
  const { money, rentalPrice } = products;
  const DAY = 86400000;

  const MESSAGES = {
    DOKE_RENTAL_BUSY: 'Essas datas já estão reservadas.',
    DOKE_RENTAL_DATES: 'Confira as datas: até 30 diárias, com retirada em até 90 dias.',
    DOKE_RENTAL_ALREADY_ASKED: 'Você já pediu este item. Espere a resposta.',
    DOKE_RENTAL_LIMIT: 'Você fez muitos pedidos. Espere as respostas.',
    DOKE_RENTAL_NOT_AVAILABLE: 'Este item não está disponível agora.',
    DOKE_RENTAL_CHANGED: 'Este pedido mudou. Atualize a página.'
  };
  const STATUS = { requested: ['Esperando resposta', 'warning'], accepted: ['Aceito', 'success'],
    declined: ['Recusado', 'neutral'], cancelled: ['Cancelado', 'neutral'] };

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function button(kind, text, action) {
    const element = node('button', 'doke-btn doke-btn--' + kind, text);
    element.type = 'button';
    if (action) element.addEventListener('click', action);
    return element;
  }

  // Datas como "2026-12-30", no fuso de quem usa o site; a conta de dias não passa por horário.
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const addDays = (value, days) => new Date(Date.parse(value) + days * DAY).toISOString().slice(0, 10);
  const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
  const short = (value) => value.slice(8, 10) + '/' + value.slice(5, 7);
  const count = (days) => days + (days === 1 ? ' diária' : ' diárias');

  // Os botões que cabem a quem está vendo, iguais na página do item e na lista.
  function requestActions(request, { api, owner, run }) {
    const actions = node('div', 'rental-box__actions');
    // Aceito, os dois combinam a retirada por mensagem.
    if (request.status === 'accepted') {
      const talk = button('tonal doke-btn--sm', 'Conversar', async () => {
        talk.disabled = true;
        const { data, error } = await api.rpc('open_rental_conversation', { p_id: request.id });
        if (error) {
          console.warn('[KontratRental:chat]', error);
          talk.disabled = false;
          actions.append(node('p', 'rental-box__note', 'Não foi possível abrir a conversa.'));
          return;
        }
        // Carregamento completo: a lista de Mensagens precisa vir já com a conversa nova.
        root.location.assign('mensagens.html?conversation=' + encodeURIComponent(data));
      });
      actions.append(talk);
    }
    const cancel = (label, question) => {
      const control = button('tonal doke-btn--sm', label, async () => {
        if (await root.DokeDialog.confirm(question, { title: label + '?', confirmText: label, danger: true })) run('cancel_rental', { p_id: request.id }, control);
      });
      actions.append(control);
    };
    if (request.ends_on < today() || !['requested', 'accepted'].includes(request.status)) {
      // Encerrado: só o registro.
    } else if (request.status === 'requested' && owner) {
      const accept = button('primary doke-btn--sm', 'Aceitar', () => run('decide_rental', { p_id: request.id, p_accept: true }, accept));
      const decline = button('tonal doke-btn--sm', 'Recusar', () => run('decide_rental', { p_id: request.id, p_accept: false }, decline));
      actions.append(accept, decline);
    } else if (request.status === 'requested') {
      cancel('Cancelar pedido', 'O dono é avisado.');
    } else if (request.starts_on > today()) {
      cancel('Cancelar aluguel', 'A outra pessoa é avisada e as datas ficam livres.');
    }
    return actions.children.length ? [actions] : [];
  }

  const period = (request) => short(request.starts_on) + ' a ' + short(request.ends_on);
  const days = (request) => count(daysBetween(request.starts_on, request.ends_on));

  // Na página do item, o nome e a foto já estão na tela.
  function requestCard(request, options) {
    const item = node('article', 'rental-box__request');
    const state = node('small', 'profile-products__state', STATUS[request.status][0]);
    state.dataset.tone = STATUS[request.status][1];
    const person = options.owner ? '@' + (options.name || 'usuário') + ' · ' : '';
    item.append(state, node('strong', '', person + period(request)),
      node('small', '', days(request) + ' · ' + money(request.rent_cents) + ' · caução ' + money(request.deposit_cents)),
      ...requestActions(request, options));
    return item;
  }

  // Na lista geral, o mesmo cartão dos pedidos de produto.
  function listCard(request, options) {
    const orders = root.KontratProductOrders;
    // As mesmas marcas dos pedidos de produto: os filtros de Pedidos e Vendas valem aqui.
    const open = request.ends_on >= today();
    const mark = ['cancelled', 'declined'].includes(request.status) ? ' orders-product__card--cancelled'
      : request.status === 'requested' && options.owner && open ? ' orders-product__card--action'
        : request.status === 'accepted' && !open ? ' orders-product__card--done' : '';
    const box = node('li', 'orders-product__card' + mark);
    const head = node('div', 'orders-product__head');
    head.append(node('span', 'orders-product__chip orders-product__chip--' + request.status, STATUS[request.status][0]),
      node('small', 'orders-product__muted', options.owner ? '@' + (options.name || 'usuário') : 'Aluguel'));
    const line = node('li');
    const copy = node('span');
    const link = node('a', 'rental-box__item', request.item_name);
    link.href = 'produto.html?id=' + request.product_id + '#aluguel';
    copy.append(link, node('small', 'orders-product__muted', period(request) + ' · ' + days(request)));
    line.append(orders.photo(options.photo), copy);
    const items = node('ul', 'orders-product__items');
    items.append(line);
    const total = node('p', 'orders-product__total');
    const label = node('span', '', 'Diárias');
    label.append(node('small', 'orders-product__muted', 'Caução de ' + money(request.deposit_cents) + ' à parte'));
    total.append(label, node('strong', '', money(request.rent_cents)));
    box.append(head, items, total, ...requestActions(request, options));
    return box;
  }

  // Quais conversas são de aluguel, para o filtro de Mensagens. O banco só entrega as de quem participa.
  async function conversationIds(api) {
    const { data, error } = await api.from('rental_requests').select('conversation_id').not('conversation_id', 'is', null);
    if (error) throw error;
    return (data || []).map((request) => request.conversation_id);
  }

  // O aluguel de uma conversa de Mensagens, no formato do cartão que Mensagens mostra.
  async function forConversation(api, conversationId) {
    const { data, error } = await api.from('rental_requests')
      .select('id,product_id,item_name,owner_id,starts_on,ends_on,rent_cents,deposit_cents,status').eq('conversation_id', conversationId).limit(1);
    if (error) throw error;
    const request = data?.[0];
    if (!request) return null;
    const covers = await root.KontratProductOrders.photos(api, [request]);
    const viewer = (await api.auth.getSession()).data?.session?.user?.id;
    return {
      // Os botões do aluguel ficam no pedido; a conversa mostra o que foi combinado.
      actions: () => {},
      name: request.item_name,
      status: STATUS[request.status][0],
      facts: [['Datas', period(request)], ['Diárias', money(request.rent_cents)], ['Caução', money(request.deposit_cents)]],
      cover: covers.get(request.product_id) || '',
      href: request.owner_id === viewer ? 'pedidos.html?aba=vendas&tipo=alugueis' : 'pedidos.html?tipo=alugueis'
    };
  }

  // Tudo o que a pessoa pediu e o que pediram para os itens dela.
  // sides: o que pedi ('asked') e o que pediram para os meus itens ('received').
  async function renderList(body, api, viewer, { sides = ['received', 'asked'], changed = () => {} } = {}) {
    const list = node('div', 'rental-box rental-list');
    const status = node('p', 'rental-box__note');
    status.setAttribute('role', 'status');
    async function run(name, args, control) {
      status.textContent = '';
      control.disabled = true;
      try {
        const { error } = await api.rpc(name, args);
        if (error) throw error;
        changed(await load());
      } catch (error) {
        console.warn('[KontratRental:list]', error);
        status.textContent = MESSAGES[error?.message] || 'Não foi possível concluir. Tente novamente.';
        control.disabled = false;
      }
    }
    async function load() {
      const fields = 'id,product_id,item_name,renter_id,owner_id,starts_on,ends_on,rent_cents,deposit_cents,status,created_at';
      const read = async (side) => {
        if (!sides.includes(side)) return [];
        const { data, error } = await api.from('rental_requests').select(fields)
          .eq(side === 'asked' ? 'renter_id' : 'owner_id', viewer).order('created_at', { ascending: false }).limit(30);
        if (error) throw error;
        return data || [];
      };
      const [asked, received] = await Promise.all([read('asked'), read('received')]);
      const people = received.length
        ? await api.from('user_profiles').select('user_id,username').in('user_id', received.map((r) => r.renter_id)) : { data: [] };
      const names = new Map((people.data || []).map((p) => [p.user_id, p.username]));
      const photos = await root.KontratProductOrders.photos(api, [...asked, ...received]);
      const section = (title, requests, owner) => {
        if (!requests.length) return [];
        const cards = node('ul', 'orders-product__list');
        cards.append(...requests.map((request) =>
          listCard(request, { api, owner, name: names.get(request.renter_id), photo: photos.get(request.product_id), run })));
        // Com um lado só, a aba já diz o que é.
        return sides.length > 1 ? [node('h2', 'orders-product__history', title), cards] : [cards];
      };
      list.replaceChildren(...section('Pedidos para os meus itens', received, true), ...section('Aluguéis que pedi', asked, false), status);
      return asked.length + received.length;
    }
    // Quem chama conta os cartões: avisa só depois de eles estarem na tela.
    const total = await load();
    body.replaceChildren(list);
    changed(total);
  }

  function create(api, row, viewer) {
    const box = node('div', 'rental-box');
    box.id = 'aluguel';
    const owner = viewer === row.seller_id;
    const status = node('p', 'rental-box__note');
    status.setAttribute('role', 'status');
    let busy = [];
    let requests = [];
    let names = new Map();
    let blocked = new Set();
    let days = null;

    // O dono fecha os dias em que o item não pode sair; um toque fecha, outro abre.
    function ownerDays() {
      const wrap = node('div', 'rental-box__days');
      const rented = (day) => requests.some((r) => r.status === 'accepted' && day >= r.starts_on && day <= r.ends_on);
      const first = today();
      const last = addDays(first, 120);
      let saving = false;
      const calendar = root.KontratRentalCalendar.create({
        first,
        last,
        state: (day) => {
          if (rented(day)) return { disabled: true, note: 'alugado', className: 'is-busy' };
          if (day < first || day > last) return { disabled: true };
          return blocked.has(day) ? { pressed: true, note: 'fechado por você', className: 'is-blocked' } : {};
        },
        onPick: async (day) => {
          if (saving) return;
          saving = true;
          status.textContent = '';
          const close = !blocked.has(day);
          try {
            const { error } = await api.rpc('set_rental_blocked', { p_product_id: row.id, p_day: day, p_blocked: close });
            if (error) throw error;
            if (close) blocked.add(day); else blocked.delete(day);
            calendar.draw(day);
          } catch (error) {
            console.warn('[KontratRental:days]', error);
            status.textContent = MESSAGES[error?.message] || 'Não foi possível salvar o dia. Tente novamente.';
          }
          saving = false;
        }
      });
      const panel = node('div', 'rental-box__form');
      panel.append(node('p', 'rental-box__note', 'Toque no dia para fechar ou abrir. Aluguel aceito já fica fechado.'), calendar.box);
      panel.hidden = true;
      const toggle = button('tonal doke-btn--sm', 'Marcar dias que não posso', () => {
        panel.hidden = !panel.hidden;
        toggle.setAttribute('aria-expanded', String(!panel.hidden));
      });
      toggle.setAttribute('aria-expanded', 'false');
      wrap.append(toggle, panel);
      return { box: wrap, draw: calendar.draw };
    }

    async function run(name, args, control) {
      status.textContent = '';
      control.disabled = true;
      try {
        const { error } = await api.rpc(name, args);
        if (error) throw error;
        await load();
      } catch (error) {
        console.warn('[KontratRental]', error);
        status.textContent = MESSAGES[error?.message] || 'Não foi possível concluir. Tente novamente.';
        control.disabled = false;
      }
    }

    const card = (request) => requestCard(request, {
      api,
      owner,
      name: names.get(request.renter_id),
      run
    });

    function form() {
      const wrap = node('div', 'rental-box__form');
      // Primeiro toque: retirar. Segundo, num dia depois: devolver.
      let from = '';
      let to = '';
      const first = today();
      const startLimit = addDays(first, 90);
      const taken = (day) => busy.some((range) => day >= range.starts_on && day <= range.ends_on);
      const hint = node('p', 'rental-box__chosen');
      const calendar = root.KontratRentalCalendar.create({
        first,
        last: addDays(startLimit, 30),
        state: (day) => {
          const choosingEnd = from && !to && day > from;
          if (taken(day)) return { disabled: true, note: 'ocupado', className: 'is-busy' };
          if (day < first || day > (choosingEnd ? addDays(from, 30) : startLimit)) return { disabled: true };
          if (day === from || day === to) return { pressed: true, className: 'is-chosen', note: day === from ? 'retirada' : 'devolução' };
          return { className: to && day > from && day < to ? 'is-between' : '' };
        },
        onPick: (day) => {
          if (!from || to || day <= from) { from = day; to = ''; update(); return; }
          // O dia da devolução ainda é de quem alugou: nada ocupado no meio.
          if (busy.some((range) => from <= range.ends_on && day >= range.starts_on)) {
            from = day; to = ''; update(); status.textContent = MESSAGES.DOKE_RENTAL_BUSY; return;
          }
          to = day;
          update();
        }
      });
      const total = node('dl', 'rental-box__total');
      const line = (label, value) => total.append(node('dt', '', label), node('dd', '', value));
      const chosen = () => from && to ? daysBetween(from, to) : 0;
      function update() {
        hint.textContent = !from ? 'Toque no dia de retirar.' : !to ? 'Retirar ' + short(from) + '. Agora toque no dia de devolver.'
          : 'Retirar ' + short(from) + ' e devolver ' + short(to) + '.';
        total.replaceChildren();
        status.textContent = '';
        const days = chosen();
        total.hidden = days < 1;
        if (total.hidden) return;
        const rent = rentalPrice(days, row.rental_day_cents, row.rental_week_cents, row.rental_month_cents);
        line(count(days), money(rent));
        line('Caução (volta para você)', money(row.rental_deposit_cents));
        line('Total', money(rent + row.rental_deposit_cents));
      }
      update();
      total.hidden = true;
      const ask = button('primary', 'Enviar pedido', () => {
        if (!viewer) { root.location.assign('auth/login.html?next=' + encodeURIComponent(root.location.pathname + root.location.search)); return; }
        if (!chosen()) { status.textContent = 'Escolha o dia de retirar e o de devolver.'; return; }
        run('request_rental', { p_product_id: row.id, p_starts_on: from, p_ends_on: to }, ask);
      });
      // O anúncio fica curto: o calendário só abre quando a pessoa quer alugar.
      const panel = node('div', 'rental-box__form');
      const show = (open) => {
        panel.hidden = !open;
        start.hidden = open;
        start.setAttribute('aria-expanded', String(open));
      };
      const start = button('primary', 'Pedir para alugar', () => show(true));
      panel.append(calendar.box, hint, total, ask, button('tonal', 'Fechar', () => { show(false); status.textContent = ''; start.focus(); }),
        node('p', 'rental-box__note', 'O dono precisa aceitar. Nada é cobrado: o pagamento ainda não abriu.'));
      show(false);
      wrap.append(start, panel);
      return wrap;
    }

    async function load() {
      const reserved = await api.rpc('rental_busy_dates', { p_product_id: row.id });
      busy = reserved.data || [];
      if (viewer) {
        const found = await api.from('rental_requests').select('id,renter_id,starts_on,ends_on,rent_cents,deposit_cents,status,created_at')
          .eq('product_id', row.id).in('status', ['requested', 'accepted']).order('starts_on', { ascending: true });
        if (found.error) throw found.error;
        // Aluguel que já terminou sai da lista.
        requests = (found.data || []).filter((request) => request.ends_on >= today());
      }
      if (owner && requests.length) {
        const people = await api.from('user_profiles').select('user_id,username').in('user_id', requests.map((r) => r.renter_id));
        names = new Map((people.data || []).map((p) => [p.user_id, p.username]));
      }
      const content = requests.map(card);
      if (owner) {
        const closed = await api.from('rental_blocked_days').select('day').eq('product_id', row.id);
        if (closed.error) throw closed.error;
        blocked = new Set((closed.data || []).map((entry) => entry.day));
        // O calendário é o mesmo entre atualizações: continua aberto e no mês escolhido.
        if (days) days.draw(); else days = ownerDays();
        content.unshift(node('h2', '', 'Pedidos de aluguel'), ...(requests.length ? [] : [node('p', 'rental-box__note', 'Nenhum pedido ainda.')]));
        content.push(days.box);
      }
      // Com um pedido esperando, não há outro a fazer.
      else if (!requests.some((request) => request.status === 'requested')) content.push(form());
      box.replaceChildren(...content, status);
    }

    return { box, load };
  }

  root.KontratRentalBox = Object.freeze({ create, renderList, conversationIds, forConversation });
})(window);
