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
  const STATUS = { requested: ['Esperando resposta', 'warning'], accepted: ['Aceito', 'success'] };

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

  function create(api, row, viewer) {
    const box = node('div', 'rental-box');
    box.id = 'aluguel';
    const owner = viewer === row.seller_id;
    const status = node('p', 'rental-box__note');
    status.setAttribute('role', 'status');
    let busy = [];
    let requests = [];
    let names = new Map();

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

    function card(request) {
      const item = node('article', 'rental-box__request');
      const state = node('small', 'profile-products__state', STATUS[request.status][0]);
      state.dataset.tone = STATUS[request.status][1];
      const days = daysBetween(request.starts_on, request.ends_on);
      const person = owner ? '@' + (names.get(request.renter_id) || 'usuário') + ' · ' : '';
      item.append(state,
        node('strong', '', person + short(request.starts_on) + ' a ' + short(request.ends_on)),
        node('small', '', count(days) + ' · ' + money(request.rent_cents) + ' · caução ' + money(request.deposit_cents)));
      const actions = node('div', 'rental-box__actions');
      const cancel = (label, question) => {
        const control = button('tonal doke-btn--sm', label, async () => {
          if (await root.DokeDialog.confirm(question, { title: label + '?', confirmText: label, danger: true })) run('cancel_rental', { p_id: request.id }, control);
        });
        actions.append(control);
      };
      if (request.status === 'requested' && owner) {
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

    function form() {
      const wrap = node('div', 'rental-box__form');
      const dates = node('div', 'rental-box__dates');
      const [from, to] = ['Retirar', 'Devolver'].map((label) => {
        const field = node('label', 'doke-field');
        const input = node('input', 'doke-input');
        input.type = 'date';
        field.append(node('span', '', label), input);
        dates.append(field);
        return input;
      });
      from.min = today();
      from.max = addDays(today(), 90);
      to.min = addDays(today(), 1);
      const total = node('dl', 'rental-box__total');
      const line = (label, value) => total.append(node('dt', '', label), node('dd', '', value));
      const chosen = () => from.value && to.value ? daysBetween(from.value, to.value) : 0;
      const problem = () => {
        if (!from.value || !to.value) return 'Escolha o dia de retirar e o de devolver.';
        if (chosen() < 1) return 'Devolva pelo menos um dia depois de retirar.';
        if (from.value < from.min || from.value > from.max || chosen() > 30) return MESSAGES.DOKE_RENTAL_DATES;
        // O dia da devolução ainda é de quem alugou.
        if (busy.some((range) => from.value <= range.ends_on && to.value >= range.starts_on)) return MESSAGES.DOKE_RENTAL_BUSY;
        return '';
      };
      const update = () => {
        if (from.value) to.min = addDays(from.value, 1);
        total.replaceChildren();
        status.textContent = '';
        const days = chosen();
        total.hidden = days < 1;
        if (total.hidden) return;
        const rent = rentalPrice(days, row.rental_day_cents, row.rental_week_cents, row.rental_month_cents);
        line(count(days), money(rent));
        line('Caução (volta para você)', money(row.rental_deposit_cents));
        line('Total', money(rent + row.rental_deposit_cents));
      };
      from.addEventListener('change', update);
      to.addEventListener('change', update);
      total.hidden = true;
      const ask = button('primary', 'Pedir para alugar', () => {
        if (!viewer) { root.location.assign('auth/login.html?next=' + encodeURIComponent(root.location.pathname + root.location.search)); return; }
        const wrong = problem();
        if (wrong) { status.textContent = wrong; return; }
        run('request_rental', { p_product_id: row.id, p_starts_on: from.value, p_ends_on: to.value }, ask);
      });
      wrap.append(dates);
      if (busy.length) wrap.append(node('p', 'rental-box__note', 'Já reservado: ' + busy.map((r) => short(r.starts_on) + ' a ' + short(r.ends_on)).join(', ')));
      wrap.append(total, ask, node('p', 'rental-box__note', 'O dono precisa aceitar. Nada é cobrado: o pagamento ainda não abriu.'));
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
      if (owner) content.unshift(node('h2', '', 'Pedidos de aluguel'), ...(requests.length ? [] : [node('p', 'rental-box__note', 'Nenhum pedido ainda.')]));
      // Com um pedido esperando, não há outro a fazer.
      else if (!requests.some((request) => request.status === 'requested')) content.push(form());
      box.replaceChildren(...content, status);
    }

    return { box, load };
  }

  root.KontratRentalBox = Object.freeze({ create });
})(window);
