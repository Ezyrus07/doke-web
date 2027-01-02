/* Janela com quem segue a pessoa, ou quem ela segue. Quem pode ver é decidido no banco (list_follows). */
(function (root) {
  'use strict';

  const TITLES = { followers: 'Seguidores', following: 'Seguindo' };
  let close = null;

  const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

  // Só profissionais têm perfil público; as outras pessoas aparecem sem link.
  function row(person) {
    const name = person.username ? '@' + person.username : person.display_name || 'Sem nome';
    const full = person.username && person.display_name ? `<span>${escapeHtml(person.display_name)}</span>` : '';
    const photo = person.avatar_url
      ? `<img alt="" loading="lazy" src="${escapeHtml(person.avatar_url)}">`
      : escapeHtml(String(person.display_name || person.username || '?').trim().charAt(0).toUpperCase());
    const tag = person.professional ? 'a' : 'div';
    const link = person.professional ? ` href="perfil.html?id=${encodeURIComponent(person.user_id)}"` : '';
    return `<li><${tag} class="follow-list__person"${link}><span class="follow-list__photo" aria-hidden="true">${photo}</span><span class="follow-list__name"><strong>${escapeHtml(name)}</strong>${full}</span></${tag}></li>`;
  }

  // byKeyboard: só quem usa o teclado precisa voltar ao botão; no toque, o foco de volta desenharia um contorno.
  async function open(userId, kind, trigger, byKeyboard) {
    close?.();
    const dialog = document.createElement('dialog');
    dialog.className = 'doke-system-dialog follow-list';
    dialog.setAttribute('aria-labelledby', 'follow-list-title');
    dialog.innerHTML = `
      <div class="doke-system-dialog__surface" tabindex="-1" autofocus>
        <header class="doke-system-dialog__header">
          <h2 class="doke-system-dialog__title" id="follow-list-title">${TITLES[kind]}</h2>
          <button class="doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-follow-close aria-label="Fechar">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>
          </button>
        </header>
        <p class="doke-system-dialog__message" role="status">Carregando…</p>
        <ul class="follow-list__people" hidden></ul>
      </div>`;
    const events = new AbortController();
    const finish = () => {
      events.abort();
      if (close === finish) close = null;
      if (dialog.open) dialog.close();
      dialog.remove();
      document.body.classList.remove('doke-system-dialog-open');
      if (byKeyboard && trigger?.isConnected) trigger.focus({ preventScroll: true });
      else trigger?.blur();
    };
    close = finish;
    dialog.querySelector('[data-follow-close]').addEventListener('click', finish);
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(); });
    dialog.addEventListener('click', (event) => { if (event.target === dialog) finish(); });
    document.addEventListener('doke:route-leaving', finish, { signal: events.signal });
    document.body.appendChild(dialog);
    dialog.showModal();
    document.body.classList.add('doke-system-dialog-open');

    const status = dialog.querySelector('[role="status"]');
    try {
      const list = await root.DokeFollowsRepository.list(userId, kind);
      if (!dialog.isConnected) return;
      if (!list.visible) status.textContent = 'Esta pessoa não mostra essa lista.';
      else if (!list.people.length) status.textContent = 'Ninguém ainda.';
      else {
        const people = dialog.querySelector('.follow-list__people');
        people.innerHTML = list.people.map(row).join('');
        people.hidden = false;
        status.hidden = true;
      }
    } catch (error) {
      console.warn('[DokeFollowList]', error);
      status.textContent = 'Não foi possível carregar agora. Tente novamente.';
    }
  }

  function bind(userId) {
    document.querySelectorAll('[data-follow-list]').forEach((button) => {
      button.onclick = (event) => { void open(userId, button.dataset.followList, button, event.detail === 0); };
    });
  }

  root.DokeFollowList = Object.freeze({ bind });
})(window);
