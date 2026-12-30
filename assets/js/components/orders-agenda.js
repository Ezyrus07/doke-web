// Agenda em Pedidos: as visitas combinadas e as retiradas e devoluções de aluguel, por dia. Só lê; o banco decide o que cada pessoa vê.
(function (root) {
  'use strict';
  if (root.KontratOrdersAgenda) return;

  const ZONE = 'America/Sao_Paulo';
  const day = (value) => new Date(value).toLocaleDateString('en-CA', { timeZone: ZONE });
  const short = (value) => value.slice(8, 10) + '/' + value.slice(5, 7);
  const closed = ['completed', 'cancelled', 'disputed'];

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function title(value, today) {
    const ahead = Math.round((Date.parse(value) - Date.parse(today)) / 86400000);
    if (ahead === 0) return 'Hoje, ' + short(value);
    if (ahead === 1) return 'Amanhã, ' + short(value);
    const week = new Date(value + 'T12:00:00Z').toLocaleDateString('pt-BR', { timeZone: 'UTC', weekday: 'long' }).split('-')[0];
    return week[0].toUpperCase() + week.slice(1) + ', ' + short(value);
  }

  function rows(result) {
    if (result.error) throw result.error;
    return result.data || [];
  }

  // Cada compromisso: dia, hora (ou o que é), título, com quem e para onde o botão leva.
  async function load(api, viewer) {
    const today = day(Date.now());
    const [visits, owned, rented] = await Promise.all([
      api.from('order_visit_times').select('order_id,starts_at,accepted_at').gte('starts_at', today + 'T00:00:00-03:00').not('accepted_at', 'is', null).then(rows),
      ...['owner_id', 'renter_id'].map((side) => api.from('rental_requests')
        .select('id,owner_id,renter_id,item_name,starts_on,ends_on,paid_at,received_at,returned_at')
        .eq(side, viewer).eq('status', 'accepted').then(rows))
    ]);
    const orders = visits.length
      ? await api.from('orders').select('id,client_id,professional_id,title,status').in('id', visits.map((visit) => visit.order_id)).then(rows) : [];
    const events = [];
    for (const visit of visits) {
      const order = orders.find((entry) => entry.id === visit.order_id);
      if (!order || closed.includes(order.status) || ![order.client_id, order.professional_id].includes(viewer)) continue;
      const serving = order.professional_id === viewer;
      const time = new Date(visit.starts_at).toLocaleTimeString('pt-BR', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' });
      events.push({ id: 'visita-' + order.id, at: visit.starts_at, day: day(visit.starts_at), sort: time, when: time, name: order.title, person: serving ? order.client_id : order.professional_id,
        text: serving ? 'Atender ' : 'Com ', action: 'Conversar', href: 'mensagens.html?order=' + order.id });
    }
    // Aluguel sem pagamento ainda não é compromisso.
    for (const rental of [...owned, ...rented].filter((entry) => entry.paid_at && !entry.returned_at)) {
      const mine = rental.owner_id === viewer;
      const base = { sort: 'z', name: rental.item_name, person: mine ? rental.renter_id : rental.owner_id, action: 'Ver pedido',
        href: 'pedidos.html?' + (mine ? 'aba=vendas&' : '') + 'tipo=alugueis' };
      if (!rental.received_at && rental.starts_on >= today) {
        events.push({ ...base, id: 'retirada-' + rental.id, day: rental.starts_on, when: 'Retirada', text: mine ? 'Entregar para ' : 'Retirar com ' });
      }
      const late = rental.ends_on < today;
      if (late && !rental.received_at) continue;
      events.push({ ...base, id: 'devolucao-' + rental.id, day: late ? today : rental.ends_on, when: late ? 'Devolução atrasada' : 'Devolução', text: mine ? 'Receber de ' : 'Devolver para ' });
    }
    const ids = [...new Set(events.map((event) => event.person).filter(Boolean))];
    const people = ids.length ? await api.from('user_profiles').select('user_id,username').in('user_id', ids).then(rows) : [];
    const names = new Map(people.map((person) => [person.user_id, '@' + person.username]));
    events.forEach((event) => { event.text += names.get(event.person) || 'a outra pessoa'; });
    return { today, events: events.sort((a, b) => a.day.localeCompare(b.day) || a.sort.localeCompare(b.sort)) };
  }

  function card(event) {
    const item = node('article', 'orders-agenda__item');
    const info = node('div', 'orders-agenda__info');
    info.append(node('span', 'orders-agenda__when', event.when), node('strong', '', event.name), node('span', 'orders-agenda__who', event.text));
    const link = node('a', 'doke-btn doke-btn--tonal doke-btn--sm', event.action);
    link.href = event.href;
    item.append(info, link);
    return item;
  }

  // O formato que todo calendário lê (iPhone, Google, Outlook). O mesmo código de cada item evita repetir ao baixar de novo.
  function calendarFile(events) {
    const compact = (value) => value.replace(/[-:]|\.\d+/g, '');
    const clean = (value) => String(value).replace(/([\\;,])/g, '\\$1').replace(/\s+/g, ' ');
    const stamp = compact(new Date().toISOString());
    const lines = events.flatMap((event) => ['BEGIN:VEVENT', 'UID:' + event.id + '@kontrat', 'DTSTAMP:' + stamp,
      ...(event.at ? ['DTSTART:' + compact(new Date(event.at).toISOString()), 'DURATION:PT1H'] : ['DTSTART;VALUE=DATE:' + compact(event.day)]),
      'SUMMARY:' + clean(event.at ? event.name : event.when + ': ' + event.name), 'DESCRIPTION:' + clean(event.text),
      'URL:' + new URL(event.href, root.location.href).href, 'END:VEVENT']);
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kontrat//Agenda//PT', ...lines, 'END:VCALENDAR', ''].join('\r\n');
  }

  // Calendário do mês ao lado da lista: os dias com compromisso vêm marcados e tocar num dia mostra só ele.
  function draw(box, today, events) {
    let chosen = '';
    const list = node('div', 'orders-agenda__list');
    const busy = new Set(events.map((event) => event.day));
    const soon = new Date(Date.parse(today) + 90 * 86400000).toISOString().slice(0, 10);
    const calendar = root.KontratRentalCalendar.create({
      first: today,
      last: events[events.length - 1].day > soon ? events[events.length - 1].day : soon,
      state: (value) => ({ disabled: value < today, className: busy.has(value) ? 'has-event' : '',
        note: busy.has(value) ? 'com compromisso' : '', pressed: value === chosen }),
      onPick: (value) => { chosen = value === chosen ? '' : value; fill(); }
    });
    function fill() {
      let current = '';
      const content = [];
      for (const event of chosen ? events.filter((entry) => entry.day === chosen) : events) {
        if (event.day !== current) { current = event.day; content.push(node('h2', 'orders-agenda__day', title(current, today))); }
        content.push(card(event));
      }
      if (chosen) {
        if (!content.length) content.push(node('h2', 'orders-agenda__day', title(chosen, today)), node('p', 'doke-empty-state', 'Nada marcado neste dia.'));
        const all = node('button', 'doke-btn doke-btn--tonal orders-agenda__all', 'Ver todos os dias');
        all.type = 'button';
        all.addEventListener('click', () => { chosen = ''; calendar.draw(); fill(); });
        content.push(all);
      }
      list.replaceChildren(...content);
    }
    // O calendário se redesenha a cada toque; o botão fica ao lado dele, não dentro.
    const side = node('div', 'orders-agenda__calendar');
    const keep = node('button', 'doke-btn doke-btn--tonal orders-agenda__keep', 'Pôr no meu calendário');
    keep.type = 'button';
    keep.addEventListener('click', () => root.KontratDeviceShare.save('agenda-kontrat.ics', 'text/calendar', calendarFile(events)));
    side.append(calendar.box, keep);
    fill();
    box.replaceChildren(side, list);
  }

  function waiting() {
    const bar = (kind) => node('span', 'doke-skeleton-line orders-agenda__skeleton' + (kind ? ' orders-agenda__skeleton--' + kind : ''));
    const calendar = node('div', 'orders-agenda__calendar');
    const list = node('div', 'orders-agenda__list');
    calendar.append(bar('calendar'));
    list.append(bar('day'), bar(), bar());
    return [calendar, list];
  }

  async function render(box, api) {
    if (!box.childElementCount) box.replaceChildren(...waiting());
    try {
      const viewer = (await api.auth.getSession()).data?.session?.user?.id;
      if (!viewer) { box.replaceChildren(); return; }
      const { today, events } = await load(api, viewer);
      if (!events.length) { box.replaceChildren(node('p', 'doke-empty-state', 'Nada marcado por enquanto.')); return; }
      draw(box, today, events);
    } catch (error) {
      console.warn('[KontratOrdersAgenda]', error);
      box.replaceChildren(node('p', 'doke-error-state', 'Não foi possível carregar a agenda. Atualize a página.'));
    }
  }

  root.KontratOrdersAgenda = Object.freeze({ render });
})(window);
