// Chamados de suporte: serviço e janela, usados pela Ajuda e pelo admin. Quem pode ver e fazer o quê é o banco que decide.
(function (root) {
  'use strict';
  if (root.KontratSupportTickets) return;

  const STATUS = { open: 'Aberto', answered: 'Respondido', closed: 'Encerrado' };
  const MEDIATION_STATUS = {
    review: 'Em análise pela Kontrat',
    waiting_client: 'Aguardando resposta do cliente',
    waiting_professional: 'Aguardando resposta do profissional',
    closed: 'Atendimento encerrado'
  };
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
    const root_ = node('dialog', 'doke-system-dialog doke-system-dialog--side');
    root_.dataset.supportDialog = '';
    root_.setAttribute('aria-label', title);
    const surface = node('section', 'doke-system-dialog__surface');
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
    body.append(...tickets.map((ticket) => {
      const item = node('button', 'support-tickets__item');
      item.type = 'button';
      item.append(node('strong', '', ticket.subject),
        node('span', '', `${STATUS[ticket.status]} · ${protocol(ticket.id)} · ${when(ticket.updated_at)}`));
      item.addEventListener('click', () => open(ticket.id).catch(alert_));
      return item;
    }));
  }

  const alert_ = (error) => root.DokeDialog?.alert ? root.DokeDialog.alert(window.KontratErrorText(error), { title: 'Chamados' }) : root.alert(window.KontratErrorText(error));

  const BUCKET = 'support-attachments';
  const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  const POLL_MS = 15000;

  // O arquivo fica na pasta do chamado e de quem envia; o banco confere as duas coisas.
  async function upload(ticketId, file) {
    const supabase = await client();
    const { data } = await supabase.auth.getUser();
    const path = `${ticketId}/${data?.user?.id}/${crypto.randomUUID()}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw new Error('Não foi possível enviar a imagem. Tente novamente.');
    return path;
  }

  async function signedUrls(messages) {
    const paths = messages.map((message) => message.image_path).filter(Boolean);
    if (!paths.length) return {};
    const { data } = await (await client()).storage.from(BUCKET).createSignedUrls(paths, 3600);
    return Object.fromEntries((data || []).map((entry) => [entry.path, entry.signedUrl]));
  }

  async function bubbles(ticket) {
    const urls = await signedUrls(ticket.messages);
    return ticket.messages.map((message) => {
      // À direita ficam as mensagens do lado de quem está lendo.
      const own = ticket.mine !== message.from_staff;
      const entry = node('article', 'support-tickets__message' + (own ? ' is-own' : ''));
      const author = own && ticket.mine ? 'Você' : message.from_staff
        ? (ticket.official_dispute ? 'Equipe Kontrat' : 'Suporte') : 'Participante';
      entry.append(node('span', '', `${author} · ${when(message.created_at)}`));
      if (urls[message.image_path]) {
        const link = node('a', 'support-tickets__image');
        link.href = urls[message.image_path];
        link.target = '_blank';
        link.rel = 'noopener';
        const picture = node('img');
        picture.src = link.href;
        picture.alt = 'Imagem anexada';
        link.append(picture);
        entry.append(link);
      }
      if (message.body) entry.append(node('p', '', message.body));
      return entry;
    });
  }

  // Resposta não lida do suporte: bolinha no botão de ajuda do topo, que passa a levar ao chamado.
  const BUTTON = '.app-header .home-side-meta__alert[data-header-nav^="ajuda.html"]';
  async function ownReplies() {
    const supabase = await client();
    const { data } = await supabase.auth.getSession();
    const user = data?.session?.user?.id;
    return user ? { supabase, user } : null;
  }
  function paintBadge(url) {
    document.querySelectorAll(BUTTON).forEach((control) => {
      control.toggleAttribute('data-support-unread', Boolean(url));
      control.setAttribute('data-header-nav', url || 'ajuda.html');
      control.title = url ? 'O suporte respondeu' : '';
    });
  }
  async function refreshBadge() {
    if (!document.querySelector(BUTTON) || document.hidden) return;
    try {
      const own = await ownReplies();
      if (!own) return paintBadge('');
      const { data } = await own.supabase.from('notifications').select('target_url')
        .eq('user_id', own.user).eq('type', 'support_reply').is('read_at', null)
        .order('created_at', { ascending: false }).limit(1);
      paintBadge(data?.[0]?.target_url || '');
    } catch {}
  }
  async function markRead(id) {
    try {
      const own = await ownReplies();
      if (!own) return;
      const now = new Date().toISOString();
      await own.supabase.from('notifications').update({ read_at: now, updated_at: now })
        .eq('user_id', own.user).eq('type', 'support_reply').eq('target_url', 'ajuda.html?chamado=' + id).is('read_at', null);
      await refreshBadge();
    } catch {}
  }

  // staff: aberto pela fila do admin, com o botão de encerrar. onChange recarrega a fila.
  async function open(id, { staff = false, onChange } = {}) {
    const api = await client();
    const { data: auth } = await api.auth.getSession();
    const actor = auth?.session?.user?.id;
    if (!actor) throw new Error(ERRORS.DOKE_SUPPORT_NOT_ALLOWED);
    const load = () => call('get_support_ticket', { p_ticket_id: id });
    let ticket = await load();
    const body = dialog(ticket.subject);
    const modal = body.closest('dialog');
    const { data: authListener } = api.auth.onAuthStateChange((_event, session) => {
      if (session?.user?.id !== actor && modal.open) modal.close();
    });
    const unsubscribe = () => authListener.subscription.unsubscribe();
    modal.addEventListener('close', unsubscribe, { once: true });
    document.addEventListener('doke:route-leaving', unsubscribe, { once: true });
    const status = node('p', 'doke-system-dialog__message');
    const thread = node('div', 'support-tickets__thread');
    let shown = 0;
    let replyForm;
    const paint = async () => {
      // O texto diz o que se espera de quem está lendo.
      const waiting = ticket.mine && ticket.status === 'open';
      const label = MEDIATION_STATUS[ticket.mediation_status] || STATUS[ticket.status];
      status.textContent = `${label} · protocolo ${protocol(ticket.id)}` +
        (waiting && !ticket.official_dispute ? '\nAguardando o suporte. Você recebe uma notificação.' : '');
      if (replyForm) replyForm.hidden = ticket.status === 'closed';
      if (ticket.messages.length === shown) return;
      shown = ticket.messages.length;
      thread.replaceChildren(...await bubbles(ticket));
      if (ticket.mine) markRead(id);
      thread.scrollTop = thread.scrollHeight;
      thread.querySelectorAll('img').forEach((picture) => picture.addEventListener('load', () => { thread.scrollTop = thread.scrollHeight; }));
    };
    body.append(status, thread);
    await paint();

    // Com o painel aberto, a resposta aparece sozinha.
    const timer = root.setInterval(async () => {
      if (!body.isConnected) return root.clearInterval(timer);
      if (document.hidden) return;
      try { ticket = await load(); await paint(); } catch {}
    }, POLL_MS);
    if (ticket.status === 'closed') return;

    const form = node('form', 'support-tickets__reply');
    replyForm = form;
    const input = node('textarea', 'doke-system-dialog__input doke-textarea');
    input.rows = 3;
    input.maxLength = 2000;
    input.placeholder = !ticket.mine ? 'Escreva a resposta' : ticket.status === 'open' ? 'Acrescentar informação (opcional)' : 'Responder ao suporte';
    input.setAttribute('aria-label', input.placeholder);
    const feedback = node('p', 'doke-system-dialog__message');
    feedback.setAttribute('role', 'status');

    const file = node('input');
    file.type = 'file';
    file.accept = IMAGE_TYPES.join(',');
    file.hidden = true;
    const attach = button('Anexar imagem', 'tonal', () => file.click());
    const showFile = () => { attach.textContent = file.files[0] ? 'Remover imagem' : 'Anexar imagem'; feedback.textContent = file.files[0]?.name || ''; };
    attach.addEventListener('click', (event) => {
      if (!file.files[0]) return;
      event.stopImmediatePropagation();
      file.value = '';
      showFile();
    }, { capture: true });
    file.addEventListener('change', () => {
      const picked = file.files[0];
      if (picked && (!IMAGE_TYPES.includes(picked.type) || picked.size > 5 * 1024 * 1024)) {
        file.value = '';
        showFile();
        feedback.textContent = 'Envie uma imagem JPG, PNG ou WebP de até 5 MB.';
        return;
      }
      showFile();
    });

    const actions = node('footer', 'doke-system-dialog__actions');
    let pending = false;
    const run = async (control, action) => {
      if (pending) return;
      pending = true;
      control.disabled = true;
      try {
        await action();
        onChange?.();
        if (!body.isConnected) return;
        ticket = await load();
        await paint();
      } catch (error) {
        feedback.textContent = window.KontratErrorText(error);
      }
      control.disabled = false;
      pending = false;
    };
    const send = node('button', 'doke-btn doke-btn--primary', 'Enviar');
    send.type = 'submit';
    const request = node('button', 'doke-btn doke-btn--secondary', 'Solicitar informações');
    request.type = 'submit';
    // Sem image_path na resposta, o banco ainda não aceita anexo: o botão não aparece.
    if (ticket.messages.some((message) => 'image_path' in message)) actions.append(attach);
    actions.append(send);
    if (staff && !ticket.mine && ticket.official_dispute) actions.append(request);
    form.append(input, file, feedback, actions);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const picked = file.files[0];
      if (!input.value.trim() && !picked) return input.focus();
      const requesting = event.submitter === request;
      if (requesting && (!input.value.trim() || picked)) {
        feedback.textContent = 'Escreva o que precisa saber. Envie imagens em uma mensagem separada.';
        return input.focus();
      }
      run(requesting ? request : send, async () => {
        const args = { p_ticket_id: id, p_message: input.value };
        if (picked) args.p_image_path = await upload(id, picked);
        await call(requesting ? 'request_dispute_support_information' : 'reply_support_ticket', args);
        input.value = '';
        file.value = '';
        showFile();
      });
    });
    body.append(form);
    if (staff) form.append(button('Encerrar chamado', 'outline', async (event) => {
      const control = event.currentTarget;
      if (!await root.DokeDialog.confirm('Ninguém mais poderá responder.', { title: 'Encerrar chamado?', confirmText: 'Encerrar' })) return;
      run(control, async () => {
        await call('close_support_ticket', { p_ticket_id: id });
        body.closest('dialog').close();
      });
    }));
  }

  const Doke = root.Doke || (root.Doke = {});
  Doke.services = Doke.services || {};
  Doke.services.support = Object.freeze({
    openDisputeTicket: (disputeId, party) => call('open_dispute_support_ticket', {
      p_dispute_id: disputeId, p_party: party
    }),
    listDisputeTickets: (disputeId) => call('list_dispute_support_tickets', { p_dispute_id: disputeId }),
    listDisputeNotes: (disputeId) => call('list_dispute_support_notes', { p_dispute_id: disputeId }),
    addDisputeNote: (disputeId, body) => call('add_dispute_support_note', { p_dispute_id: disputeId, p_body: body }),
    createTicket: async ({ category, subject, message }) => {
      const id = await call('open_support_ticket', { p_category: category, p_subject: subject, p_message: message });
      return { id, protocol: protocol(id) };
    },
    listTickets: () => call('list_my_support_tickets'),
    listQueue: () => call('list_support_ticket_queue')
  });
  root.KontratSupportTickets = Object.freeze({ showList, open, showError: alert_, mediationStatus: (status) => MEDIATION_STATUS[status] });
  document.addEventListener('doke:route-ready', refreshBadge);
  document.addEventListener('visibilitychange', refreshBadge);
  root.setInterval(refreshBadge, 60000);
  root.setTimeout(refreshBadge, 1500);
})(window);
