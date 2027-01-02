// Fila de chamados do suporte.
(function (root) {
  'use strict';
  if (root.KontratAdminSupportTickets) return;

  const node = (tag, className, text) => {
    const el = document.createElement(tag);
    el.className = className;
    if (text) el.textContent = text;
    return el;
  };
  const empty = (list, text) => {
    const box = node('div', 'doke-empty-state doke-empty-state--compact');
    box.append(node('p', '', text));
    list.replaceChildren(box);
  };

  const count = (total) => {
    const badge = document.querySelector('[data-admin-stat="support"]');
    if (!badge) return;
    badge.textContent = total;
    badge.hidden = !total;
  };

  async function render() {
    const list = document.querySelector('[data-admin-support]');
    const tickets = root.KontratSupportTickets;
    if (!list || !tickets) return;
    try {
      const queue = await root.Doke.services.support.listQueue();
      // Conta só o que espera resposta.
      count(queue.filter((ticket) => ticket.status === 'open').length);
      if (!queue.length) return empty(list, 'Nenhum chamado em aberto.');
      list.replaceChildren(...queue.map((ticket) => {
        const card = node('article', 'admin-list-item');
        card.append(
          node('h3', 'admin-list-item__title', ticket.subject),
          node('p', 'admin-list-item__copy', (ticket.status === 'open' ? 'Esperando resposta' : 'Respondido') +
            (ticket.author_username ? ' · @' + ticket.author_username : ''))
        );
        const actions = node('div', 'admin-list-item__actions');
        const open = node('button', 'doke-btn doke-btn--sm doke-btn--tonal', 'Abrir chamado');
        open.type = 'button';
        open.addEventListener('click', () => tickets.open(ticket.id, { staff: true, onChange: render }).catch(tickets.showError));
        actions.append(open);
        card.append(actions);
        return card;
      }));
    } catch {
      empty(list, 'Não foi possível carregar os chamados.');
    }
  }

  root.KontratAdminSupportTickets = Object.freeze({ render });
  document.addEventListener('doke:route-ready', render);
  render();
})(window);
