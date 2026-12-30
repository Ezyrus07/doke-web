// Perguntas ao profissional (perfil e anúncio) e a quem vende um produto. Quem pode perguntar, responder e apagar é o banco que decide.
(function (root) {
  'use strict';
  if (root.KontratProfileQuestions) return;

  const ERRORS = {
    DOKE_QUESTION_NOT_ALLOWED: 'Você não pode fazer isso.',
    DOKE_QUESTION_LIMIT: 'Espere a resposta das suas 3 perguntas antes de enviar outra.'
  };
  const mounted = new WeakMap();

  // O que muda entre perguntar ao profissional e perguntar sobre um produto.
  const PROFILE = {
    list: 'list_profile_questions', ask: 'ask_profile_question', answer: 'answer_profile_question', remove: 'remove_profile_question',
    target: 'p_professional_id', placeholder: 'Escreva sua pergunta', removeText: 'Essa pergunta sai do perfil.',
    empty: 'As perguntas respondidas por este profissional aparecem aqui.'
  };
  const PRODUCT = {
    list: 'list_product_questions', ask: 'ask_product_question', answer: 'answer_product_question', remove: 'remove_product_question',
    target: 'p_product_id', placeholder: 'Escreva sua pergunta', removeText: 'Essa pergunta sai do produto.',
    empty: 'As perguntas respondidas por quem vende aparecem aqui.'
  };

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  // `productId` troca o assunto: a pergunta é sobre o produto e quem responde é `ownerId`.
  async function mount(ownerId, productId) {
    const box = document.querySelector('[data-profile-questions]');
    const subject = productId || ownerId;
    if (!box || !ownerId || mounted.get(box) === subject) return;
    mounted.set(box, subject);
    const kind = productId ? PRODUCT : PROFILE;

    const list = node('div', 'profile-questions__list');
    const status = node('p', 'profile-questions__status');
    status.setAttribute('role', 'status');
    const empty = node('div', 'profile-surface-card doke-empty-state');
    empty.dataset.profileEmptyState = 'profile-questions';
    empty.hidden = true;
    box.replaceChildren(status, list, empty);

    const client = root.DokeSupabase?.getClient();
    if (!client) { status.textContent = 'Perguntas indisponíveis agora.'; return; }
    const viewer = (await client.auth.getSession()).data?.session?.user?.id || '';
    const owner = viewer === ownerId;

    async function call(name, args) {
      const { data, error } = await client.rpc(name, args);
      if (!error) return data;
      const code = Object.keys(ERRORS).find((key) => String(error.message).includes(key));
      throw new Error(code ? ERRORS[code] : 'Não foi possível falar com o servidor. Tente novamente.');
    }

    // Um campo com o botão que envia; o texto só some quando o servidor aceita.
    function composer(label, action, maxLength, value, send) {
      const form = node('form', 'profile-questions__form');
      const input = node('textarea', 'doke-textarea');
      input.required = true;
      input.minLength = action === 'Perguntar' ? 3 : 1;
      input.maxLength = maxLength;
      input.rows = 1;
      input.value = value || '';
      input.placeholder = label;
      input.setAttribute('aria-label', label);
      const button = node('button', 'doke-btn doke-btn--primary doke-btn--sm', action);
      button.type = 'submit';
      form.append(input, button);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        button.disabled = true;
        try { await send(input.value.trim()); await load(); }
        catch (error) { status.textContent = window.KontratErrorText(error); button.disabled = false; }
      });
      return form;
    }

    function textButton(label, onClick) {
      const button = node('button', 'doke-btn doke-btn--ghost doke-btn--sm', label);
      button.type = 'button';
      button.addEventListener('click', onClick);
      return button;
    }

    async function remove(row) {
      if (!await root.DokeDialog.confirm(kind.removeText, { title: 'Apagar pergunta?', confirmText: 'Apagar', danger: true })) return;
      try { await call(kind.remove, { p_id: row.id }); await load(); }
      catch (error) { status.textContent = window.KontratErrorText(error); }
    }

    // Foto de quem perguntou, do perfil público; sem foto ficam as iniciais.
    async function photosOf(rows) {
      const names = [...new Set(rows.map((row) => row.asker).filter(Boolean))];
      if (!names.length) return new Map();
      const { data } = await client.from('user_profiles').select('username, avatar_url').in('username', names);
      return new Map((data || []).map((person) => [person.username, person.avatar_url]));
    }

    function card(row, photos) {
      const item = node('article', 'profile-surface-card profile-questions__item');
      const body = node('div', 'profile-questions__body');
      const head = node('div');
      head.append(node('small', '', (row.mine ? 'Você' : row.asker ? '@' + row.asker : 'Usuário') + ' · '
        + new Date(row.created_at).toLocaleDateString('pt-BR')
        + (!row.answer && !owner ? ' · Aguardando resposta' : '')));
      body.append(head, node('strong', '', row.question));
      if (row.answer) body.append(node('p', '', row.answer));

      const actions = node('div', 'profile-questions__actions');
      const answerForm = () => composer('Sua resposta', 'Responder', 1000, row.answer,
        (text) => call(kind.answer, { p_id: row.id, p_answer: text }));
      if (owner && !row.answer) body.append(answerForm());
      if (owner && row.answer) {
        const edit = textButton('Editar', () => { edit.remove(); actions.before(answerForm()); });
        actions.append(edit);
      }
      if (owner || (row.mine && !row.answer)) actions.append(textButton('Apagar', () => remove(row)));
      if (actions.childElementCount) body.append(actions);
      item.append(root.DokeCommentPanel.avatar({ name: row.asker || 'Usuário', avatar: photos.get(row.asker) }), body);
      return item;
    }

    async function load() {
      try {
        const rows = await call(kind.list, { [kind.target]: subject }) || [];
        status.textContent = '';
        const photos = await photosOf(rows);
        list.replaceChildren(...rows.map((row) => card(row, photos)));
        empty.hidden = rows.length > 0;
        empty.replaceChildren(node('h3', '', owner ? 'Nenhuma pergunta recebida' : 'Nenhuma pergunta ainda'),
          node('p', '', owner ? 'Perguntas feitas por clientes aparecem aqui para você responder.'
            : kind.empty));
        if (!owner) box.querySelector('.profile-questions__ask')?.replaceWith(askArea());
      } catch (error) { status.textContent = window.KontratErrorText(error); }
    }

    function askArea() {
      if (viewer) {
        const form = composer(kind.placeholder, 'Perguntar', 500, '',
          (text) => call(kind.ask, { [kind.target]: subject, p_question: text }));
        form.classList.add('profile-questions__ask', 'profile-surface-card');
        return form;
      }
      const link = node('a', 'profile-questions__ask doke-btn doke-btn--tonal doke-btn--sm', 'Entre para perguntar');
      link.href = 'auth/login.html?next=' + encodeURIComponent(root.location.pathname + root.location.search);
      return link;
    }

    if (!owner) box.prepend(askArea());
    await load();
  }

  root.KontratProfileQuestions = Object.freeze({ mount });
})(window);
