// Calendário do aluguel: um mês por vez, dias ocupados apagados. Datas como "2026-12-30", sem horário.
(function (root) {
  'use strict';
  if (root.KontratRentalCalendar) return;

  const CHEVRON = { previous: 'M15 6l-6 6 6 6', next: 'M9 6l6 6-6 6' };
  const format = (value, options) => new Date(value + 'T00:00:00Z').toLocaleDateString('pt-BR', { timeZone: 'UTC', ...options });
  const monthOf = (value) => value.slice(0, 7);
  const shiftMonth = (month, step) => {
    const date = new Date(month + '-01T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth() + step);
    return date.toISOString().slice(0, 7);
  };

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  // `state(dia)` devolve { disabled, note, className, pressed }; `onPick(dia)` recebe o toque.
  function create({ first, last, state, onPick }) {
    const box = node('div', 'rental-calendar');
    let month = monthOf(first);

    function arrow(kind, label, step, disabled) {
      const button = node('button', 'doke-icon-btn doke-icon-btn--flat');
      button.type = 'button';
      button.disabled = disabled;
      button.setAttribute('aria-label', label);
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + CHEVRON[kind] + '"></path></svg>';
      button.addEventListener('click', () => { month = shiftMonth(month, step); draw(); });
      return button;
    }

    function draw(focus) {
      const head = node('div', 'rental-calendar__head');
      const title = node('strong', '', format(month + '-01', { month: 'long', year: 'numeric' }));
      title.setAttribute('aria-live', 'polite');
      head.append(arrow('previous', 'Mês anterior', -1, month <= monthOf(first)), title,
        arrow('next', 'Próximo mês', 1, month >= monthOf(last)));
      const grid = node('div', 'rental-calendar__grid');
      ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].forEach((letter) => {
        const name = node('span', 'rental-calendar__weekday', letter);
        name.setAttribute('aria-hidden', 'true');
        grid.append(name);
      });
      const start = new Date(month + '-01T00:00:00Z').getUTCDay();
      for (let empty = 0; empty < start; empty += 1) grid.append(node('span'));
      for (let value = month + '-01'; monthOf(value) === month; value = new Date(Date.parse(value) + 86400000).toISOString().slice(0, 10)) {
        const day = value;
        const current = state(day);
        const button = node('button', 'rental-calendar__day' + (current.className ? ' ' + current.className : ''), String(Number(day.slice(8))));
        button.type = 'button';
        button.dataset.day = day;
        button.disabled = Boolean(current.disabled);
        button.setAttribute('aria-label', format(day, { day: 'numeric', month: 'long' }) + (current.note ? ', ' + current.note : ''));
        if (current.pressed) button.setAttribute('aria-pressed', 'true');
        button.addEventListener('click', () => { onPick(day); draw(day); });
        grid.append(button);
      }
      box.replaceChildren(head, grid);
      if (focus) box.querySelector('[data-day="' + focus + '"]')?.focus({ preventScroll: true });
    }

    draw();
    return { box, draw };
  }

  root.KontratRentalCalendar = Object.freeze({ create });
})(window);
