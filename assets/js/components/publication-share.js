(function (root) {
  'use strict';
  const localUser = () => root.Doke?.session?.getCurrentUser?.()?.id || '';
  const activeUser = async () => {
    const { data, error } = await root.DokeSupabase.getClient().auth.getSession();
    if (error) throw error;
    return data?.session?.user?.id || '';
  };
  const icon = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
  const ICONS = {
    copy: icon('<path d="M9 17H7a5 5 0 0 1 0-10h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8"></path>'),
    whatsapp: icon('<path d="M4 20l1.3-4.2A8 8 0 1 1 8.4 18.8z"></path><path d="M9 9c0 3 3 6 6 6l1-1.5-2-1-1 1c-1.2-.4-2.1-1.3-2.5-2.5l1-1-1-2z"></path>'),
    email: icon('<path d="M4 6h16v12H4z"></path><path d="M4 7l8 6 8-6"></path>'),
    more: icon('<path d="M6 12h.01M12 12h.01M18 12h.01"></path>')
  };
  let active;

  function open(url, trigger) {
    if (active?.open) return;
    const dialog = active = document.createElement('dialog');
    dialog.className = 'doke-system-dialog doke-share';
    dialog.setAttribute('aria-labelledby', 'publication-share-title');
    dialog.innerHTML = `
      <form class="doke-system-dialog__surface">
        <header class="doke-system-dialog__header">
          <h2 class="doke-system-dialog__title" id="publication-share-title">Compartilhar</h2>
          <button type="button" class="doke-close-button doke-icon-btn doke-icon-btn--flat" data-share-close aria-label="Fechar">
            ${icon('<path d="M6 6l12 12M18 6 6 18"></path>')}
          </button>
        </header>
        <input class="doke-input doke-share__search" type="search" placeholder="Pesquisar" aria-label="Pesquisar" hidden>
        <div class="doke-share__people" data-share-people></div>
        <p class="doke-system-dialog__message" role="status" aria-live="polite"></p>
        <a class="doke-btn doke-btn--primary" data-share-login hidden>Entrar</a>
        <button class="doke-btn doke-btn--primary" type="submit" hidden>Enviar</button>
        <div class="doke-share__outside">
          <button type="button" data-share-copy>${ICONS.copy}<span>Copiar link</span></button>
          <a data-share-whatsapp target="_blank" rel="noopener noreferrer">${ICONS.whatsapp}<span>WhatsApp</span></a>
          <a data-share-email>${ICONS.email}<span>E-mail</span></a>
          <button type="button" data-share-more>${ICONS.more}<span>Mais</span></button>
        </div>
      </form>`;

    const form = dialog.querySelector('form');
    const search = dialog.querySelector('input');
    const people = dialog.querySelector('[data-share-people]');
    const feedback = dialog.querySelector('[role="status"]');
    const submit = dialog.querySelector('[type="submit"]');
    const login = dialog.querySelector('[data-share-login]');
    const outside = dialog.querySelector('.doke-share__outside');
    const more = dialog.querySelector('[data-share-more]');
    const lifecycle = new AbortController();
    const { signal } = lifecycle;
    const selected = new Set();
    const retries = new Map();
    let destinations = [], owner = '', pending = false, closing = 0;
    const tell = (text) => { feedback.textContent = text; };
    const sameAccount = async () => {
      const id = await activeUser();
      return Boolean(id && id === owner);
    };

    dialog.querySelector('[data-share-whatsapp]').href = 'https://wa.me/?text=' + encodeURIComponent(url);
    dialog.querySelector('[data-share-email]').href = 'mailto:?subject=' + encodeURIComponent('Publicação na Kontrat')
      + '&body=' + encodeURIComponent(url);
    more.hidden = !root.navigator.share;

    // Como no Instagram: com alguém marcado, o botão Enviar toma o lugar dos atalhos.
    const refresh = () => {
      submit.hidden = !selected.size;
      submit.disabled = pending;
      outside.hidden = selected.size > 0;
      for (const button of people.querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(selected.has(button.dataset.key)));
        button.disabled = pending;
      }
    };

    const face = ({ key, name, photo }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'doke-share__person';
      button.dataset.key = key;
      const picture = document.createElement('span');
      picture.className = 'doke-share__photo';
      picture.setAttribute('aria-hidden', 'true');
      if (photo) {
        const image = document.createElement('img');
        image.src = photo;
        image.alt = '';
        image.loading = 'lazy';
        picture.append(image);
      } else {
        picture.textContent = name.replace('@', '').split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
      }
      const label = document.createElement('span');
      label.textContent = name;
      button.append(picture, label);
      button.addEventListener('click', () => {
        root.clearTimeout(closing);
        if (!selected.delete(key)) selected.add(key);
        tell('');
        refresh();
      });
      return button;
    };

    const show = () => {
      const term = search.value.trim().toLocaleLowerCase('pt-BR').replace(/^@/, '');
      const found = destinations.filter(({ name }) => name.toLocaleLowerCase('pt-BR').includes(term));
      people.replaceChildren(...found.map(face));
      if (destinations.length) tell(found.length ? '' : 'Ninguém encontrado.');
      refresh();
    };

    const load = async () => {
      tell('Carregando…');
      try {
        owner = await activeUser();
        if (!dialog.open) return;
        if (!owner) {
          tell('Entre na sua conta para enviar pela Kontrat.');
          login.href = 'auth/login.html?next=' + encodeURIComponent(root.location.pathname + root.location.search);
          login.hidden = false;
          return;
        }
        const [conversations, communities] = await Promise.allSettled([
          localUser() === owner
            ? root.Doke.services.messages.listConversations({ currentUser: true, fresh: true })
            : Promise.reject(new Error('share-account-loading')),
          root.DokeCommunityRepository.list({ scope: 'mine', limit: 50 })
        ]);
        if (!await sameAccount() || !dialog.open) return;
        const rows = (result) => (result.status === 'fulfilled' && result.value) || [];
        destinations = [
          ...rows(conversations).filter((row) => row.id).map((row) => ({
            key: 'messages:' + row.id, type: 'messages', id: row.id,
            name: row.name || row.peerName || 'Conversa', photo: row.avatarUrl || ''
          })),
          ...rows(communities).filter((row) => row.id && row.is_member).map((row) => ({
            key: 'community:' + row.id, type: 'community', id: row.id,
            name: row.name || row.title || 'Comunidade', photo: row.cover_url || ''
          }))
        ];
        search.hidden = !destinations.length;
        const failed = [conversations, communities].some((result) => result.status === 'rejected');
        show();
        if (failed) tell('Parte da lista não carregou. Feche e abra de novo.');
        else if (!destinations.length) tell('Você ainda não tem conversas nem comunidades.');
      } catch {
        if (dialog.open) tell('Não foi possível carregar a lista. Feche e abra de novo.');
      }
    };

    const sendMessage = async (target) => {
      const delivery = root.Doke.services.messageDelivery;
      const previous = retries.get(target.key);
      if (previous) return delivery.retry(previous);
      const operation = delivery.send(target.id, { type: 'text', text: url });
      retries.set(target.key, operation.commandId);
      try {
        return await operation.completion;
      } catch (error) {
        // Recusa definitiva não se reenvia com o mesmo comando.
        if (!delivery.list(target.id).some((entry) => entry.commandId === operation.commandId && entry.state === 'recoverable')) {
          retries.delete(target.key);
        }
        throw error;
      }
    };

    // Comunidade é um toque só: vai para o canal principal em que a pessoa pode escrever.
    const sendCommunity = async (target) => {
      const repository = root.DokeCommunityRepository;
      const [channels, permissions] = await Promise.all([repository.channels(target.id), repository.myPermissions(target.id)]);
      const writable = (channels || []).filter((row) => !row.read_only || permissions?.includes('post_read_only'));
      const channel = writable.find((row) => row.is_default) || writable[0];
      if (!channel) throw new Error('share-read-only');
      return repository.publish(target.id, url, channel.id, null, null, null, { expectedAuthorId: owner });
    };

    const reason = (error) => {
      const text = String(error?.message || error);
      if (/DOKE_COMMUNITY_BLOCKED_LINK/.test(text)) return 'não aceita links';
      if (text === 'share-read-only') return 'você não pode publicar lá';
      return 'envio não confirmado, confira antes de tentar de novo';
    };

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (pending || !selected.size) return;
      const targets = destinations.filter(({ key }) => selected.has(key));
      const problems = [];
      pending = true;
      refresh();
      tell('Enviando…');
      for (const target of targets) {
        try {
          if (!await sameAccount()) {
            problems.length = 0;
            problems.push('Sua conta mudou. Abra Compartilhar de novo.');
            break;
          }
          await (target.type === 'messages' ? sendMessage(target) : sendCommunity(target));
          selected.delete(target.key);
        } catch (error) {
          problems.push(target.name + ': ' + reason(error) + '.');
        }
        if (!dialog.open) return;
      }
      pending = false;
      refresh();
      tell(problems.length ? problems.join('\n') : 'Enviado.');
      if (!problems.length) closing = root.setTimeout(() => dialog.close(), 900);
    });

    search.addEventListener('input', show);
    dialog.querySelector('[data-share-copy]').addEventListener('click', async () => {
      try {
        await root.navigator.clipboard.writeText(url);
        tell('Link copiado.');
      } catch {
        tell('Não deu para copiar o link.');
      }
    });
    more.addEventListener('click', async () => {
      try {
        await root.navigator.share({ url });
        dialog.close();
      } catch (error) {
        if (error?.name !== 'AbortError') tell('Não deu para compartilhar o link.');
      }
    });
    dialog.querySelector('[data-share-close]').addEventListener('click', () => dialog.close());
    login.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
    document.addEventListener('doke:route-leaving', () => dialog.close(), { signal });
    document.addEventListener('doke:auth-session-change', () => { if (owner && localUser() !== owner) dialog.close(); }, { signal });
    dialog.addEventListener('close', () => {
      root.clearTimeout(closing);
      lifecycle.abort();
      dialog.remove();
      if (active === dialog) active = null;
      trigger?.focus({ preventScroll: true });
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    load();
  }

  root.DokePublicationShare = Object.freeze({ open });
})(window);
