(function (root) {
  'use strict';
  const localUser = () => root.Doke?.session?.getCurrentUser?.()?.id || '';
  const activeUser = async () => {
    const { data, error } = await root.DokeSupabase.getClient().auth.getSession();
    if (error) throw error;
    return data?.session?.user?.id || '';
  };
  let active;

  function open(url, trigger) {
    if (active?.open) return;
    const dialog = active = document.createElement('dialog');
    dialog.className = 'doke-system-dialog';
    dialog.setAttribute('aria-labelledby', 'publication-share-title');
    dialog.innerHTML = `
      <form class="doke-system-dialog__surface">
        <header class="doke-system-dialog__header">
          <h2 class="doke-system-dialog__title" id="publication-share-title">Compartilhar</h2>
          <button type="button" class="doke-close-button doke-icon-btn doke-icon-btn--flat" data-share-close aria-label="Fechar">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>
          </button>
        </header>
        <div class="doke-system-dialog__options">
          <button type="button" class="doke-btn doke-btn--tonal" data-share="messages">Enviar em Mensagens</button>
          <button type="button" class="doke-btn doke-btn--tonal" data-share="community">Enviar para uma comunidade</button>
          <button type="button" class="doke-btn doke-btn--tonal" data-share="external">Compartilhar fora da Kontrat</button>
        </div>
        <label class="doke-field" data-share-field hidden><span>Buscar conversa</span><input class="doke-input" type="search"></label>
        <div class="doke-field" data-share-field hidden><span id="publication-share-destination" data-share-label>Destino</span><select name="destination" data-doke-select></select></div>
        <div class="doke-field" data-share-field hidden><span id="publication-share-channel">Canal</span><select name="channel" data-doke-select></select></div>
        <p class="doke-system-dialog__message" role="status" aria-live="polite"></p>
        <footer class="doke-system-dialog__actions">
          <button class="doke-btn doke-btn--primary" type="submit" hidden disabled>Enviar</button>
          <a class="doke-btn doke-btn--primary" data-share-result hidden></a>
        </footer>
      </form>`;

    const form = dialog.querySelector('form');
    const search = dialog.querySelector('input');
    const { destination, channel } = form.elements;
    const feedback = dialog.querySelector('[role="status"]');
    const submit = dialog.querySelector('[type="submit"]');
    const result = dialog.querySelector('[data-share-result]');
    const options = [...dialog.querySelectorAll('[data-share]')];
    const lifecycle = new AbortController();
    const { signal } = lifecycle;
    let mode, owner, destinations = [], revision = 0, pending = false, sent = false, retry;
    const show = (field, shown) => { field.closest('[data-share-field]').hidden = !shown; };
    // O botão do seletor padrão acompanha o rótulo e o bloqueio da lista.
    const picker = (select) => select.closest('[data-doke-select-root]')?.querySelector('.doke-select__trigger');
    const lock = (locked) => {
      for (const control of [...options, search, destination, channel]) control.disabled = locked;
      for (const select of [destination, channel]) if (picker(select)) picker(select).disabled = locked;
    };
    const tell = (text) => { feedback.textContent = text; };
    const ready = () => {
      submit.disabled = pending || sent || !destination.value || (mode === 'community' && !channel.value);
    };
    const fill = (select, rows, label) => {
      select.replaceChildren(new Option(label, ''), ...rows.map(({ id, name }) => new Option(name, id)));
      root.DokeLiteSelect?.sync(select);
    };
    const valid = (request) => dialog.open && revision === request;
    const sameAccount = async () => {
      const id = await activeUser();
      return Boolean(id && id === owner && (mode !== 'messages' || localUser() === id));
    };
    const choose = async (next) => {
      const request = ++revision;
      mode = next;
      owner = '';
      retry = null;
      destinations = [];
      options.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.share === next)));
      search.value = '';
      fill(destination, [], 'Escolha um destino');
      fill(channel, [], 'Escolha um canal');
      for (const field of [search, destination, channel]) show(field, false);
      submit.hidden = true;
      result.hidden = true;
      ready();
      tell(next === 'messages' ? 'Buscando suas conversas…' : 'Buscando suas comunidades…');
      try {
        const account = await activeUser();
        if (!valid(request)) return;
        owner = account;
        if (!owner) {
          tell('Entre na sua conta para enviar pela Kontrat.');
          result.href = 'auth/login.html?next=' + encodeURIComponent(root.location.pathname + root.location.search);
          result.textContent = 'Entrar';
          result.hidden = false;
          return;
        }
        result.hidden = true;
        if (next === 'messages' && localUser() !== owner) {
          tell('Sua conta ainda está carregando. Tente de novo.');
          return;
        }
        const rows = next === 'messages'
          ? await root.Doke.services.messages.listConversations({ currentUser: true, fresh: true })
          : await root.DokeCommunityRepository.list({ scope: 'mine', limit: 50 });
        if (!await sameAccount() || !valid(request)) return;
        destinations = (rows || []).filter((row) => row.id && (next === 'messages' || row.is_member)).map((row) => ({
          id: row.id, name: next === 'messages' ? (row.name || row.peerName || 'Conversa') : (row.name || row.title || 'Comunidade')
        }));
        if (!destinations.length) {
          tell(next === 'messages' ? 'Você ainda não tem conversas.' : 'Você ainda não participa de uma comunidade.');
          return;
        }
        dialog.querySelector('[data-share-label]').textContent = next === 'messages' ? 'Conversa' : 'Comunidade';
        fill(destination, destinations, next === 'messages' ? 'Escolha uma conversa' : 'Escolha uma comunidade');
        show(destination, true);
        show(search, next === 'messages');
        submit.hidden = false;
        tell('');
      } catch {
        if (valid(request)) tell('Não foi possível carregar os destinos. Tente de novo.');
      }
    };

    search.addEventListener('input', () => {
      const term = search.value.trim().toLocaleLowerCase('pt-BR').replace(/^@/, '');
      fill(destination, destinations.filter(({ name }) => name.toLocaleLowerCase('pt-BR').includes(term)), 'Escolha uma conversa');
      ready();
    });
    destination.addEventListener('change', async () => {
      retry = null;
      ready();
      if (mode !== 'community') return;
      const request = ++revision;
      const id = destination.value;
      fill(channel, [], 'Escolha um canal');
      show(channel, false);
      ready();
      if (!id) return;
      tell('Buscando os canais…');
      try {
        const repository = root.DokeCommunityRepository;
        const [channels, permissions] = await Promise.all([repository.channels(id), repository.myPermissions(id)]);
        if (!await sameAccount() || !valid(request)) return;
        const writable = (channels || []).filter((row) => !row.read_only || permissions?.includes('post_read_only'));
        fill(channel, writable, 'Escolha um canal');
        show(channel, writable.length > 0);
        tell(writable.length ? '' : 'Você não pode publicar nos canais desta comunidade.');
      } catch {
        if (valid(request)) tell('Não foi possível carregar os canais. Escolha a comunidade de novo.');
      }
    });
    channel.addEventListener('change', () => { tell(''); ready(); });

    options.forEach((button) => button.addEventListener('click', async () => {
      if (button.dataset.share !== 'external') { await choose(button.dataset.share); return; }
      try {
        if (root.navigator.share) await root.navigator.share({ url });
        else await root.navigator.clipboard.writeText(url);
        dialog.close();
        if (!root.navigator.share) root.DokeToast?.success?.('Link copiado');
      } catch (error) {
        if (error?.name !== 'AbortError') tell('Não deu para compartilhar o link.');
      }
    }));

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      const id = destination.value;
      const channelId = channel.value;
      const request = revision;
      const delivery = root.Doke?.services?.messageDelivery;
      pending = true;
      ready();
      lock(true);
      tell('Enviando…');
      try {
        if (!await sameAccount() || !valid(request)) throw new Error('share-session-changed');
        if (mode === 'messages') {
          if (retry) await delivery.retry(retry);
          else {
            const operation = delivery.send(id, { type: 'text', text: url });
            retry = operation.commandId;
            await operation.completion;
          }
        } else {
          await root.DokeCommunityRepository.publish(id, url, channelId, null, null, null, { expectedAuthorId: owner });
        }
        if (!valid(request)) return;
        sent = true;
        tell('Enviado.');
        result.href = mode === 'messages' ? 'mensagens.html?conversation=' + encodeURIComponent(id)
          : 'comunidade.html?c=' + encodeURIComponent(id) + '&canal=' + encodeURIComponent(channelId);
        result.textContent = mode === 'messages' ? 'Abrir conversa' : 'Abrir canal';
        result.hidden = false;
        submit.hidden = true;
        result.focus();
      } catch (error) {
        if (!valid(request)) return;
        if (/DOKE_COMMUNITY_BLOCKED_LINK/.test(String(error?.message || error))) {
          tell('Esta comunidade não aceita links. Escolha outro destino.');
        } else if (error?.message === 'share-session-changed') {
          tell('Sua conta mudou. Abra Compartilhar de novo.');
          sent = true;
        } else if (mode === 'messages' && retry &&
                   !delivery.list(id).some((entry) => entry.commandId === retry && entry.state === 'recoverable')) {
          retry = null;
          tell('Não foi possível enviar para esta conversa. Confira se ela aceita mensagens ou escolha outra.');
        } else {
          tell('Não foi possível confirmar o envio. Confira o destino antes de tentar de novo.');
        }
      } finally {
        pending = false;
        if (valid(request) && !sent) lock(false);
        ready();
      }
    });

    dialog.querySelector('[data-share-close]').addEventListener('click', () => dialog.close());
    result.addEventListener('click', () => dialog.close());
    document.addEventListener('doke:route-leaving', () => dialog.close(), { signal });
    document.addEventListener('doke:auth-session-change', () => { if (owner && localUser() !== owner) dialog.close(); }, { signal });
    dialog.addEventListener('close', () => {
      root.DokeLiteSelect?.closeMenu();
      lifecycle.abort();
      dialog.remove();
      if (active === dialog) active = null;
      trigger?.focus({ preventScroll: true });
    }, { once: true });
    document.body.append(dialog);
    for (const select of [destination, channel]) {
      root.DokeLiteSelect?.enhance(select);
      picker(select)?.setAttribute('aria-labelledby', 'publication-share-' + select.name);
    }
    dialog.showModal();
  }

  root.DokePublicationShare = Object.freeze({ open });
})(window);
