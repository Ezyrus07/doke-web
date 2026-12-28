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

  function requestCard(request, { owner, name, title, run }) {
    const item = node('article', 'rental-box__request');
    const state = node('small', 'profile-products__state', STATUS[request.status][0]);
    state.dataset.tone = STATUS[request.status][1];
    item.append(state);
    // Na lista geral o nome do item leva à página dele.
    if (title) {
      const link = node('a', 'rental-box__item', title);
      link.href = 'produto.html?id=' + request.product_id + '#aluguel';
      item.append(link);
    }
    const days = daysBetween(request.starts_on, request.ends_on);
    const person = owner ? '@' + (name || 'usuário') + ' · ' : '';
    item.append(
      node('strong', '', person + short(request.starts_on) + ' a ' + short(request.ends_on)),
      node('small', '', count(days) + ' · ' + money(request.rent_cents) + ' · caução ' + money(request.deposit_cents)));
    const actions = node('div', 'rental-box__actions');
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
    if (actions.children.length) item.append(actions);
    return item;
  }

  // Tudo o que a pessoa pediu e o que pediram para os itens dela.
  async function renderList(body, api, viewer) {
    const list = node('div', 'rental-box rental-list');
    const status = node('p', 'rental-box__note');
    status.setAttribute('role', 'status');
    async function run(name, args, control) {
      status.textContent = '';
      control.disabled = true;
      try {
        const { error } = await api.rpc(name, args);
        if (error) throw error;
        await load();
      } catch (error) {
        console.warn('[KontratRental:list]', error);
        status.textContent = MESSAGES[error?.message] || 'Não foi possível concluir. Tente novamente.';
        control.disabled = false;
      }
    }
    async function load() {
      const fields = 'id,product_id,item_name,renter_id,owner_id,starts_on,ends_on,rent_cents,deposit_cents,status,created_at';
      const sides = await Promise.all(['renter_id', 'owner_id'].map((column) => api.from('rental_requests').select(fields)
        .eq(column, viewer).order('created_at', { ascending: false }).limit(30)));
      const failed = sides.find((side) => side.error);
      if (failed) throw failed.error;
      const [asked, received] = sides.map((side) => side.data || []);
      const people = received.length
        ? await api.from('user_profiles').select('user_id,username').in('user_id', received.map((r) => r.renter_id)) : { data: [] };
      const names = new Map((people.data || []).map((p) => [p.user_id, p.username]));
      const section = (title, requests, owner) => requests.length ? [node('h2', '', title), ...requests.map((request) =>
        requestCard(request, { owner, name: names.get(request.renter_id), title: request.item_name, run }))] : [];
      list.replaceChildren(...section('Pedidos para os meus itens', received, true), ...section('Aluguéis que pedi', asked, false), status);
    }
    await load();
    body.append(list);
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

  root.KontratRentalBox = Object.freeze({ create, renderList });
})(window);
