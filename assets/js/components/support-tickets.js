// Chamados de suporte: serviço e janela, usados pela Ajuda e pelo admin. Quem pode ver e fazer o quê é o banco que decide.
(function (root) {
  'use strict';
  if (root.KontratSupportTickets) return;

  const STATUS = { open: 'Aberto', answered: 'Respondido', closed: 'Encerrado' };
  const ERRORS = {
    DOKE_SUPPORT_TOO_MANY: 'Você já tem chamados demais em aberto. Aguarde uma resposta do suporte.',
    DOKE_SUPPORT_CLOSED: 'Este chamado já foi encerrado.',
    DOKE_SUPPORT_NOT_ALLOWED: 'Você não tem acesso a este chamado.'
  };
  const protocol = (id) => String(id).slice(0, 8).toUpperCase();

  const loadScript = (src) => new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.addEventListener('load', resolve, { once: true });
    script.addEventListener('error', () => { script.remove(); reject(new Error('Suporte indisponível. Tente novamente.')); }, { once: true });
    document.head.appendChild(script);
  });
  // A Ajuda não carrega o SDK sozinha.
  async function client() {
    if (!root.supabase) await loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2');
    if (!root.DokeSupabase) await loadScript('assets/js/core/supabase-config.js');
    const instance = root.DokeSupabase?.getClient();
    if (!instance) throw new Error('Suporte indisponível. Tente novamente.');
    return instance;
  }
  async function call(name, args) {
    const { data, error } = await (await client()).rpc(name, args);
    if (!error) return data;
    const code = Object.keys(ERRORS).find((key) => String(error.message).includes(key));
    throw new Error(code ? ERRORS[code] : 'Não foi possível falar com o suporte. Tente novamente.');
  }

  const node = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  };
  const button = (label, style, onClick) => {
    const el = node('button', 'doke-btn doke-btn--' + style, label);
    el.type = 'button';
    el.addEventListener('click', onClick);
    return el;
  };
  const when = (value) => new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

  function dialog(title) {
    document.querySelector('[data-support-dialog]')?.remove();
    const root_ = node('dialog', 'doke-system-dialog');
    root_.dataset.supportDialog = '';
    root_.setAttribute('aria-label', title);
    const surface = node('section', 'doke-system-dialog__surface doke-system-dialog__surface--wide');
    const header = node('header', 'doke-system-dialog__header');
    const close = node('button', 'doke-close-button doke-icon-btn doke-icon-btn--flat');
    close.type = 'button';
    close.setAttribute('aria-label', 'Fechar');
    close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg>';
    close.addEventListener('click', () => root_.close());
    header.append(node('h2', 'doke-system-dialog__title', title), close);
    const body = node('div', 'support-tickets__body');
    surface.append(header, body);
    root_.append(surface);
    root_.addEventListener('close', () => root_.remove());
    document.addEventListener('doke:route-leaving', () => root_.remove(), { once: true });
    document.body.appendChild(root_);
    root_.showModal();
    return body;
  }

  function showList(tickets) {
    const body = dialog('Meus chamados');
    if (!tickets.length) return body.append(node('p', 'doke-system-dialog__message', 'Você ainda não abriu nenhum chamado.'));
    body.append(...tickets.map(ticketItem));
  }

  function ticketItem(ticket) {
    const item = node('button', 'support-tickets__item');
    item.type = 'button';
    item.append(node('strong', '', ticket.subject),
      node('span', '', `${STATUS[ticket.status]} · ${protocol(ticket.id)} · ${when(ticket.updated_at)}`));
    item.addEventListener('click', () => open(ticket.id).catch(alert_));
    return item;
  }

  // Os chamados em aberto ficam à vista na Ajuda, sem precisar abrir a lista.
  async function renderOpen() {
    const box = document.querySelector('[data-help-open-tickets]');
    if (!box) return;
    let tickets = [];
    // Sem conta ou sem conexão não há o que mostrar; o botão "Meus chamados" explica o erro.
    try { tickets = await call('list_my_support_tickets'); } catch {}
    box.replaceChildren(...tickets.filter((ticket) => ticket.status !== 'closed').map(ticketItem));
  }

  const alert_ = (error) => root.DokeDialog?.alert ? root.DokeDialog.alert(error.message, { title: 'Chamados' }) : root.alert(error.message);

  // staff: aberto pela fila do admin, com o botão de encerrar. onChange recarrega a fila.
  async function open(id, { staff = false, onChange } = {}) {
    const ticket = await call('get_support_ticket', { p_ticket_id: id });
    const body = dialog(ticket.subject);
    const thread = node('div', 'support-tickets__thread');
    thread.append(...ticket.messages.map((message) => {
      const entry = node('article', 'support-tickets__message' + (message.from_staff ? ' is-staff' : ''));
      const author = message.from_staff ? 'Suporte' : ticket.mine ? 'Você' : 'Quem abriu';
      entry.append(node('span', '', `${author} · ${when(message.created_at)}`), node('p', '', message.body));
      return entry;
    }));
    body.append(node('p', 'doke-system-dialog__message', `${STATUS[ticket.status]} · protocolo ${protocol(ticket.id)}`), thread);
    thread.scrollTop = thread.scrollHeight;
    if (ticket.status === 'closed') return;

    const form = node('form', 'support-tickets__reply');
    const input = node('textarea', 'doke-system-dialog__input doke-textarea');
    input.rows = 3;
    input.maxLength = 2000;
    input.required = true;
    input.placeholder = 'Escreva sua resposta';
    input.setAttribute('aria-label', 'Resposta');
    const feedback = node('p', 'doke-system-dialog__message');
    feedback.setAttribute('role', 'status');
    const actions = node('footer', 'doke-system-dialog__actions');
    const run = async (control, action, done) => {
      control.disabled = true;
      feedback.textContent = '';
      try {
        await action();
        onChange?.();
        renderOpen();
        await done();
      } catch (error) {
        feedback.textContent = error.message;
        control.disabled = false;
      }
    };
    if (staff) actions.append(button('Encerrar chamado', 'outline', async (event) => {
      const control = event.currentTarget;
      if (!await root.DokeDialog.confirm('Ninguém mais poderá responder.', { title: 'Encerrar chamado?', confirmText: 'Encerrar' })) return;
      run(control, () => call('close_support_ticket', { p_ticket_id: id }), () => body.closest('dialog').close());
    }));
    const send = node('button', 'doke-btn doke-btn--primary', 'Responder');
    send.type = 'submit';
    actions.append(send);
    form.append(input, feedback, actions);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!input.value.trim()) return input.focus();
      run(send, () => call('reply_support_ticket', { p_ticket_id: id, p_message: input.value }), () => open(id, { staff, onChange }));
    });
    body.append(form);
  }

  const Doke = root.Doke || (root.Doke = {});
  Doke.services = Doke.services || {};
  Doke.services.support = Object.freeze({
    createTicket: async ({ category, subject, message }) => {
      const id = await call('open_support_ticket', { p_category: category, p_subject: subject, p_message: message });
      renderOpen();
      return { id, protocol: protocol(id) };
    },
    listTickets: () => call('list_my_support_tickets'),
    listQueue: () => call('list_support_ticket_queue')
  });
  root.KontratSupportTickets = Object.freeze({ showList, renderOpen, open, showError: alert_ });
})(window);
