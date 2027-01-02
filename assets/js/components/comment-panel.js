// Painel de comentários. Não sabe o que está sendo comentado: publicações hoje, workers depois.
(function (root) {
  'use strict';

  const emojis = ['😀', '👏', '❤️', '🔥', '👍', '🙌', '😍', '🤔'];
  const icon = paths => '<svg viewBox="0 0 24 24" aria-hidden="true">' + paths + '</svg>';

  const markup = '<header class="doke-comment-panel__head">' +
    '<h2 class="doke-comment-panel__title" data-comment-title>Comentários</h2>' +
    '<button type="button" class="doke-icon-btn doke-close-button" data-comment-close aria-label="Fechar">' +
    icon('<path d="M6 6l12 12"></path><path d="M18 6 6 18"></path>') + '</button></header>' +
    '<div class="doke-comment-panel__list" data-comment-list></div>' +
    '<p class="doke-comment-panel__status" role="status" data-comment-status></p>' +
    '<p class="doke-comment-panel__replying" data-comment-replying hidden><span></span>' +
    '<button type="button" class="doke-comment-panel__action">Cancelar</button></p>' +
    '<form class="doke-chat-composer doke-chat-composer--comment doke-comment-panel__composer" autocomplete="off">' +
    '<div class="doke-comment-panel__emojis" role="group" aria-label="Emojis" hidden>' +
    emojis.map(emoji => '<button type="button" class="doke-icon-btn doke-icon-btn--flat" data-emoji aria-label="Inserir ' + emoji + '">' + emoji + '</button>').join('') +
    '</div><div class="doke-chat-composer__field">' +
    '<textarea class="doke-chat-composer__input doke-textarea" rows="1" maxlength="500" placeholder="Adicionar comentário..." aria-label="Adicionar comentário" disabled></textarea>' +
    '<button type="button" class="doke-chat-composer__emoji doke-icon-btn doke-icon-btn--flat" data-emoji-toggle aria-label="Inserir emoji" aria-expanded="false" disabled>' +
    icon('<circle cx="12" cy="12" r="8.5"></circle><path d="M9 10h.01"></path><path d="M15 10h.01"></path><path d="M8.5 14.2c1 1.2 2.3 1.8 3.5 1.8s2.5-.6 3.5-1.8"></path>') +
    '</button></div>' +
    '<button type="submit" class="doke-chat-composer__send doke-icon-btn" aria-label="Publicar comentário" disabled>' +
    icon('<path d="M4 12 20 4 14 20 11 13 4 12z"></path>') + '</button></form>';

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function avatar(person) {
    const node = element('span', 'doke-comment-panel__avatar');
    node.setAttribute('aria-hidden', 'true');
    if (/^(https?:|data:image)/.test(person.avatar || '')) {
      const image = element('img');
      image.src = person.avatar;
      image.alt = '';
      node.append(image);
    } else {
      node.textContent = String(person.name || '?').replace('@', '').split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase();
    }
    return node;
  }

  function skeletonItem() {
    const node = element('div', 'doke-comment-panel__item');
    node.setAttribute('aria-hidden', 'true');
    const body = element('div', 'doke-comment-panel__body');
    body.append(element('span', 'doke-skeleton-line doke-comment-panel__skeleton-name'), element('span', 'doke-skeleton-line'));
    node.append(element('span', 'doke-skeleton-line doke-comment-panel__avatar'), body);
    return node;
  }

  function ago(value) {
    const minutes = Math.floor((Date.now() - new Date(value).getTime()) / 60000);
    if (minutes < 1) return 'agora';
    if (minutes < 60) return minutes + ' min';
    if (minutes < 1440) return Math.floor(minutes / 60) + ' h';
    return new Date(value).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });
  }

  // source: { load() -> { total, comments }, add(text), remove(id), viewerId, ownerId }
  function mount(panel, source, { onClose } = {}) {
    panel.classList.add('doke-comment-panel');
    panel.innerHTML = markup;
    const list = panel.querySelector('[data-comment-list]');
    const title = panel.querySelector('[data-comment-title]');
    const status = panel.querySelector('[data-comment-status]');
    const form = panel.querySelector('form');
    const field = form.querySelector('textarea');
    const send = form.querySelector('[type="submit"]');
    const toggle = form.querySelector('[data-emoji-toggle]');
    const picker = form.querySelector('.doke-comment-panel__emojis');
    let busy = false;
    const replying = panel.querySelector('[data-comment-replying]');
    let replyTo = null;

    // Responder uma resposta continua no comentário de cima.
    function answer(comment) {
      replyTo = comment;
      replying.hidden = !comment;
      replying.firstChild.textContent = comment ? 'Respondendo a ' + (comment.author?.name || 'Usuário') : '';
      if (comment) field.focus();
    }

    function action(className, text, onClick) {
      const button = element('button', 'doke-comment-panel__action ' + className, text);
      button.type = 'button';
      button.addEventListener('click', onClick);
      return button;
    }

    function likeButton(comment) {
      let { liked, likes } = comment;
      const button = action('doke-comment-panel__like', '', async () => {
        if (!source.viewerId) { status.textContent = 'Entre na sua conta para curtir.'; return; }
        button.disabled = true;
        try {
          await source.like(comment.id, !liked);
          likes += liked ? -1 : 1;
          liked = !liked;
          paint();
        } catch {
          status.textContent = 'Não foi possível curtir.';
        }
        button.disabled = false;
      });
      const total = element('span');
      button.innerHTML = icon('<path d="M20.8 8.6c0 5.4-8.8 10.2-8.8 10.2S3.2 14 3.2 8.6A4.7 4.7 0 0 1 12 6.2a4.7 4.7 0 0 1 8.8 2.4Z"></path>');
      button.append(total);
      function paint() {
        total.textContent = likes || '';
        button.setAttribute('aria-pressed', String(liked));
        button.setAttribute('aria-label', (liked ? 'Descurtir' : 'Curtir') + ', ' + likes + ' no total');
      }
      paint();
      return button;
    }

    const sync = () => { send.disabled = busy || field.disabled || !field.value.trim(); };
    const closeEmojis = () => { picker.hidden = true; toggle.setAttribute('aria-expanded', 'false'); };

    function item(comment) {
      const person = comment.author || {};
      const node = element('article', 'doke-comment-panel__item');
      const body = element('div', 'doke-comment-panel__body');
      const head = element('div', 'doke-comment-panel__meta');
      const time = element('time', 'doke-comment-panel__time', ago(comment.created_at));
      time.dateTime = comment.created_at;
      head.append(element('strong', '', person.name || 'Usuário'), time);
      body.append(head, element('p', 'doke-comment-panel__text', comment.body));
      const actions = element('div', 'doke-comment-panel__actions');
      if (comment.likes !== undefined && source.like) actions.append(likeButton(comment));
      // parent_id só vem quando o banco já sabe guardar respostas.
      if (comment.parent_id !== undefined && source.viewerId) actions.append(action('', 'Responder', () => answer(comment)));
      if (source.viewerId && (source.viewerId === comment.author_id || source.viewerId === source.ownerId)) {
        actions.append(action('', 'Apagar', () => confirmRemove(comment.id)));
      }
      body.append(actions);
      node.append(avatar({ name: person.name, avatar: person.avatar }), body);
      return node;
    }

    function threads(comments) {
      const ids = new Set(comments.map(comment => comment.id));
      return comments.filter(comment => !ids.has(comment.parent_id)).map(comment => {
        const thread = element('div', 'doke-comment-panel__thread');
        const replies = comments.filter(reply => reply.parent_id === comment.id);
        thread.append(item(comment));
        if (replies.length) {
          const list = element('div', 'doke-comment-panel__replies');
          list.append(...replies.map(item));
          thread.append(list);
        }
        return thread;
      });
    }

    async function confirmRemove(id) {
      const confirmed = await root.DokeDialog.confirm('As respostas também somem. Não dá para desfazer.', {
        title: 'Apagar comentário?', confirmText: 'Apagar', danger: true
      });
      if (!confirmed) return;
      try {
        await source.remove(id);
        await refresh();
      } catch {
        status.textContent = 'Não foi possível apagar o comentário.';
      }
    }

    async function refresh() {
      list.setAttribute('aria-busy', 'true');
      if (!list.childElementCount) list.replaceChildren(...Array.from({ length: 3 }, skeletonItem));
      try {
        const { total, comments } = await source.load();
        title.textContent = total === 1 ? '1 comentário' : total + ' comentários';
        list.replaceChildren(...threads(comments));
        if (!comments.length) list.append(element('p', 'doke-comment-panel__empty', 'Ainda não há comentários.'));
        field.disabled = toggle.disabled = !source.viewerId;
        status.textContent = source.viewerId ? '' : 'Entre na sua conta para comentar.';
      } catch {
        status.textContent = '';
        root.KontratLoadFailed.show(list, 'Não foi possível carregar os comentários.', refresh);
      }
      list.removeAttribute('aria-busy');
      sync();
    }

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const text = field.value.trim();
      if (busy || field.disabled || !text) return;
      busy = true;
      sync();
      closeEmojis();
      try {
        const parent = replyTo && (replyTo.parent_id || replyTo.id);
        await source.add(text, parent);
        field.value = '';
        answer(null);
        await refresh();
        // Comentário novo aparece no fim; resposta fica onde a pessoa estava.
        if (!parent) list.scrollTop = list.scrollHeight;
      } catch {
        status.textContent = 'Não foi possível comentar. Tente novamente.';
      }
      busy = false;
      sync();
    });
    field.addEventListener('input', sync);
    field.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      form.requestSubmit();
    });
    replying.querySelector('button').addEventListener('click', () => answer(null));
    toggle.addEventListener('click', () => {
      picker.hidden = !picker.hidden;
      toggle.setAttribute('aria-expanded', String(!picker.hidden));
    });
    picker.addEventListener('click', event => {
      const choice = event.target.closest('[data-emoji]');
      if (!choice || field.value.length + choice.textContent.length > field.maxLength) return;
      field.setRangeText(choice.textContent, field.selectionStart, field.selectionEnd, 'end');
      closeEmojis();
      sync();
      field.focus({ preventScroll: true });
    });
    panel.querySelector('[data-comment-close]').addEventListener('click', () => onClose?.());
    return refresh();
  }

  root.DokeCommentPanel = Object.freeze({ mount, avatar });
})(window);
