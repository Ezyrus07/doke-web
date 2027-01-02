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

  // Completa pelo começo das palavras, sem ligar para acento.
  const plain = (text) => ` ${String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()}`;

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

  // A estrela liga a IA no próprio campo.
  function guide(parts, form) {
    if (!window.KontratSearchGuide || !window.KontratAI) return;
    form.append(tool(parts, 'store__search-guide', 'Guia: não sabe o que procurar?', 'data-search-guide-open', window.KontratAI.icon('search-guide-store')));
  }
  // A estrela sozinha não diz o que faz: dentro da busca o guia vai escrito por extenso.
  function guideRow(parts) {
    const row = parts.node('button', 'search-panel__guide');
    row.type = 'button';
    row.setAttribute('data-search-guide-open', '');
    row.innerHTML = window.KontratAI.icon('search-guide-store-row');
    row.append(parts.node('span', '', 'Não sabe o nome? Conte o que precisa'));
    return row;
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

  /* form e input são o campo da Loja; categories() devolve [{ id, name, image }]; pick(id) filtra a lista, show(id) abre os resultados;
     search(termo) refaz a busca; filters guarda o que a janela de filtros escolheu e places lista onde há anúncios; api só vem quando há o que comprar de novo. */
  function attach({ form, input, categories, pick, show, search, filters, places, names: listNames = places, api }) {
    const parts = window.KontratSearchSections;
    let panel = null;
    let turn = 0;

    const back = parts.node('button', 'store-find__back doke-action-button');
    back.type = 'button';
    back.setAttribute('aria-label', 'Fechar a busca');
    back.innerHTML = BACK;
    form.prepend(back);
    const mic = window.KontratVoice?.button('store__search-tool store__search-voice', input, () => search());
    if (mic) form.append(mic);
    guide(parts, form);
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

    // O que há à venda é lido uma vez, quando a pessoa começa a escrever.
    let listed = null;
    const onSale = () => {
      listed ||= Promise.resolve(listNames()).then(({ data, error }) => {
        if (error) throw error;
        return [...new Set((data || []).map((row) => row.name).filter(Boolean))];
      }).catch((error) => { listed = null; console.warn('[KontratStoreSearch]', error); return []; });
      return listed;
    };

    // Buscas antigas, categorias e nomes do que há à venda, nessa ordem: tudo o que aparece leva a algum item.
    async function suggest() {
      const typed = plain(input.value.trim());
      const completes = (text) => plain(text).includes(typed);
      const names = typed.length < 3 ? [] : await onSale();
      if (plain(input.value.trim()) !== typed || document.activeElement !== input) return;
      const past = typed.length < 3 ? [] : history().filter(completes).slice(0, 2).map((term) => ({ type: 'history', label: term, value: term }));
      const groups = typed.length < 3 ? [] : categories().filter((item) => item.id && completes(item.name)).map((item) => ({ label: item.name, value: item.name, category: item.id }));
      const found = names.filter((name) => completes(name) && !past.some((item) => plain(item.value) === plain(name))).map((name) => ({ label: name, value: name }));
      const items = [...past, ...groups, ...found].slice(0, 4);
      // Nada parecido: a lista sai da frente e o que a página achou aparece.
      if (!items.length) { close(); return; }
      open();
      const box = panel.querySelector('[data-search-complete]');
      parts.renderComplete(box, items);
      items.forEach((item, index) => { if (item.category) box.children[index].dataset.category = item.category; });
      panel.classList.add('is-typing');
    }

    function open() {
      if (panel) return;
      panel = parts.node('div', 'store-find');
      const recent = parts.node('section', 'search-panel__section');
      parts.renderRecent(recent, history());
      if (window.KontratSearchGuide && window.KontratAI) panel.append(guideRow(parts));
      const complete = parts.node('section', 'search-panel__section');
      complete.setAttribute('data-search-complete', '');
      complete.hidden = true;
      panel.append(complete, recent);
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
          show(target.dataset.category);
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

    // Tocar no campo abre recentes e categorias; escrever troca pelas sugestões.
    input.addEventListener('focus', open);
    input.addEventListener('click', open);
    input.addEventListener('input', () => {
      // Pela voz o campo não está em uso: o que foi achado já aparece na página.
      if (input.value.trim()) {
        if (document.activeElement === input) suggest(); else close();
        return;
      }
      open();
      panel.classList.remove('is-typing');
      parts.renderComplete(panel.querySelector('[data-search-complete]'), []);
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
