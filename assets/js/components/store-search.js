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

  const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5a2.8 2.8 0 0 0-2.8 2.8v4.2a2.8 2.8 0 1 0 5.6 0V7.8A2.8 2.8 0 0 0 12 5Z"/><path d="M7.8 11.4a4.2 4.2 0 1 0 8.4 0"/><path d="M12 17v2.2"/><path d="M9.6 19.2h4.8"/></svg>';
  const SLIDERS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6.5h14M5 12h14M5 17.5h14"/><circle cx="9" cy="6.5" r="1.75"/><circle cx="15" cy="12" r="1.75"/><circle cx="11" cy="17.5" r="1.75"/></svg>';
  const FILTERS = [
    ['order', 'Ordenar por', [['', 'Mais novos'], ['low', 'Menor preço'], ['high', 'Maior preço']]],
    ['ways', 'Como receber', [['', 'Tanto faz'], ['offers_delivery', 'Entrega'], ['offers_pickup', 'Retirada']]]
  ];
  const NAMES = ['state', 'city', 'district', 'order', 'ways'];

  function tool(parts, className, label, attribute, icon) {
    const button = parts.node('button', 'store__search-tool doke-icon-btn doke-icon-btn--flat ' + className);
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.setAttribute(attribute, '');
    button.setAttribute('aria-pressed', 'false');
    button.innerHTML = icon;
    return button;
  }

  // Falar em vez de digitar; sem reconhecimento de fala no navegador o microfone nem aparece.
  function voice(parts, form, input) {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) return;
    const button = tool(parts, 'store__search-voice', 'Buscar por voz', 'data-store-voice', MIC);
    let listening = null;
    button.addEventListener('click', () => {
      if (listening) { listening.stop(); return; }
      listening = new Recognition();
      listening.lang = 'pt-BR';
      listening.onresult = (event) => {
        input.value = event.results[0][0].transcript.replace(/[.]$/, '');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      listening.onerror = (event) => {
        if (event.error === 'aborted') return;
        window.DokeToast?.error?.(event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? 'Permita o uso do microfone para buscar por voz.'
          : 'Não entendi. Tente de novo.');
      };
      listening.onend = () => { listening = null; button.setAttribute('aria-pressed', 'false'); };
      button.setAttribute('aria-pressed', 'true');
      listening.start();
    });
    form.append(button);
  }

  // O filtro abre a janela padrão. filters é o que está valendo; places lista onde há anúncios.
  function filtering(parts, form, { filters, categories, pick, places, apply }) {
    const button = tool(parts, 'store__search-filter', 'Filtrar produtos', 'data-store-filter', SLIDERS);
    form.append(button);
    const input = form.querySelector('input');
    let rows = [];

    const unique = (list, key) => [...new Set(list.map((row) => row[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')).map((value) => [value, value]);
    // Cidade depende do estado, e bairro depende da cidade.
    function fill(sheet, chosen) {
      sheet.options('state', unique(rows, 'state'), chosen.state);
      const inState = rows.filter((row) => !sheet.values().state || row.state === sheet.values().state);
      sheet.options('city', unique(inState, 'city'), chosen.city);
      const inCity = inState.filter((row) => !sheet.values().city || row.city === sheet.values().city);
      sheet.options('district', unique(inCity, 'district'), chosen.district);
    }

    button.addEventListener('click', async () => {
      input.blur();
      const sheet = window.KontratFilterSheet.open({
        // A janela mora na página: trocar de página leva junto.
        parent: form.closest('[data-store]'),
        chips: categories(),
        selects: [
          { name: 'state', label: 'Estado', options: [['', 'Qualquer estado']] },
          { name: 'city', label: 'Cidade', options: [['', 'Qualquer cidade']] },
          { name: 'district', label: 'Bairro', options: [['', 'Qualquer bairro']] },
          ...FILTERS.map(([name, label, options]) => ({ name, label, options, value: filters[name] }))
        ],
        onSelect: (name, current) => { if (name === 'state' || name === 'city') fill(current, current.values()); },
        onApply: ({ chips, values }) => {
          NAMES.forEach((name) => { filters[name] = values[name]; });
          const category = chips[0] || '';
          if (category !== (categories().find((item) => item.on)?.id || '')) pick(category);
          filters.category = category;
          button.setAttribute('aria-pressed', String(Boolean(category) || NAMES.some((name) => filters[name])));
          apply();
        }
      });
      fill(sheet, filters);
      if (rows.length) return;
      const { data } = await places();
      if (data?.length) { rows = data; fill(sheet, filters); }
    });
  }

  /* form e input são o campo da Loja; categories() devolve [{ id, name, image }]; pick(id) filtra a lista;
     search(termo) refaz a busca; filters guarda o que a janela de filtros escolheu e places lista onde há anúncios; api só vem quando há o que comprar de novo. */
  function attach({ form, input, categories, pick, search, filters, places, api }) {
    const parts = window.KontratSearchSections;
    let panel = null;
    let turn = 0;

    const back = parts.node('button', 'store-find__back doke-action-button');
    back.type = 'button';
    back.setAttribute('aria-label', 'Fechar a busca');
    back.innerHTML = BACK;
    form.prepend(back);
    voice(parts, form, input);
    filtering(parts, form, { filters, categories, pick, places, apply: () => { close(); search(); } });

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
    // A lista some ao digitar, porque o que foi achado já aparece na página.
    input.addEventListener('input', () => {
      if (input.value.trim()) close();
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
