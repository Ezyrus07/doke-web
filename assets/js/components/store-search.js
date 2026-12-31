/* Busca da Loja no mesmo formato da do Início: no computador, uma lista embaixo do campo; no celular, uma tela
   com recentes, o que dá para comprar de novo e as categorias. */
(() => {
  if (window.KontratStoreSearch) return;

  const HISTORY = 'kontrat.store.history';
  const BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
  const phone = () => window.matchMedia('(max-width: 760px)').matches;

  const history = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(HISTORY) || '[]');
      return Array.isArray(saved) ? saved.filter((term) => typeof term === 'string') : [];
    } catch (error) {
      return [];
    }
  };
  const save = (terms) => {
    try { localStorage.setItem(HISTORY, JSON.stringify(terms)); } catch (error) { console.warn('[KontratStoreSearch]', error); }
  };
  const remember = (term) => { if (term) save([term, ...history().filter((other) => other !== term)].slice(0, 5)); };

  /* form e input são o campo da Loja; categories() devolve [{ id, name, image }]; pick(id) filtra a lista;
     search(termo) refaz a busca; api só vem quando há o que comprar de novo. */
  function attach({ form, input, categories, pick, search, api }) {
    const parts = window.KontratSearchSections;
    let panel = null;
    let turn = 0;

    const back = parts.node('button', 'store-find__back doke-action-button');
    back.type = 'button';
    back.setAttribute('aria-label', 'Fechar a busca');
    back.innerHTML = BACK;
    form.prepend(back);

    function close() {
      turn += 1;
      panel?.remove();
      panel = null;
      document.body.classList.remove('kontrat-store-search-open');
    }

    async function renderAgain(box) {
      const mine = ++turn;
      const me = api && (await api.auth.getSession()).data?.session?.user?.id;
      if (!me) return;
      const items = await parts.bought(api, me);
      if (mine === turn && box.isConnected) parts.renderAgain(box, 'Comprar de novo', items);
    }

    function categoriesSection() {
      const box = parts.section('Categorias');
      box.classList.add('search-categories');
      const grid = parts.node('div', 'search-categories__grid');
      categories().forEach((item) => {
        // Botão, não link: o roteador do site trocaria de página.
        const link = parts.node('button', 'search-categories__item');
        link.type = 'button';
        link.dataset.category = item.id;
        const image = document.createElement('img');
        image.alt = '';
        image.src = item.image;
        image.width = 64;
        image.height = 64;
        link.append(image, parts.node('span', '', item.name));
        grid.append(link);
      });
      box.append(grid);
      return box;
    }

    function open() {
      if (panel) return;
      panel = parts.node('div', 'store-find');
      const recent = parts.node('section', 'search-panel__section');
      parts.renderRecent(recent, history());
      panel.append(recent);
      if (phone()) {
        window.scrollTo(0, 0);
        document.body.classList.add('kontrat-store-search-open');
        panel.classList.add('search-panel');
        const again = parts.node('section', 'search-panel__section');
        again.setAttribute('data-search-again', '');
        again.hidden = true;
        panel.append(again);
        renderAgain(again).catch((error) => console.warn('[KontratStoreSearch]', error));
      }
      panel.append(categoriesSection());
      // Tocar na lista não tira o cursor do campo antes do clique acontecer.
      panel.addEventListener('mousedown', (event) => event.preventDefault());
      panel.addEventListener('click', (event) => {
        const target = event.target.closest('[data-search-clear-history], [data-search-term], [data-category], .search-panel__again');
        if (!target) return;
        if (target.matches('[data-search-clear-history]')) {
          save([]);
          parts.renderRecent(recent, []);
          return;
        }
        if (target.dataset.category !== undefined) {
          input.value = '';
          pick(target.dataset.category);
        } else if (target.dataset.searchTerm) {
          input.value = target.dataset.searchTerm;
          remember(input.value);
          search();
        }
        close();
        input.blur();
      });
      // No celular a tela fica solta na página; no computador, presa ao campo.
      (phone() ? document.body : form).append(panel);
    }

    input.addEventListener('focus', open);
    input.addEventListener('click', open);
    // No computador a lista some ao digitar, porque o que foi achado já aparece na página.
    input.addEventListener('input', () => {
      if (input.value.trim() && !phone()) close();
      else open();
    });
    back.addEventListener('click', () => { close(); input.blur(); });
    form.addEventListener('submit', () => { remember(input.value.trim()); close(); });
    form.addEventListener('keydown', (event) => { if (event.key === 'Escape') { close(); input.blur(); } });
    form.addEventListener('focusout', (event) => { if (!phone() && !form.contains(event.relatedTarget)) close(); });

    const leave = () => {
      close();
      document.removeEventListener('doke:route-ready', leave);
      window.removeEventListener('popstate', leave);
    };
    document.addEventListener('doke:route-ready', leave);
    window.addEventListener('popstate', leave);
    return Object.freeze({ close });
  }

  window.KontratStoreSearch = Object.freeze({ attach });
})();
