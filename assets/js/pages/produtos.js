// Página Produtos: o que está à venda, com busca e categorias. O banco decide o que aparece.
(function (root) {
  'use strict';

  // Roda na abertura direta e a cada vez que o menu troca para esta página.
  function DokeInitStore() {
    const list = document.querySelector('[data-store-list]');
    const products = root.KontratProfileProducts;
    const store = root.KontratStoreCard;
    if (!list || !store || list.dataset.ready) return;
    list.dataset.ready = 'true';

    const status = document.querySelector('[data-store-status]');
    const search = document.querySelector('[data-store-search]');
    const chips = document.querySelector('[data-store-categories]');
    const arrows = [...document.querySelectorAll('[data-store-arrow]')];
    // As setas só ligam quando há categoria escondida para aquele lado.
    const paintArrows = () => arrows.forEach((arrow) => {
      const end = chips.scrollWidth - chips.clientWidth;
      arrow.disabled = arrow.dataset.storeArrow === 'prev' ? chips.scrollLeft <= 1 : chips.scrollLeft >= end - 1;
    });
    arrows.forEach((arrow) => arrow.addEventListener('click', () => {
      chips.scrollBy({ left: (arrow.dataset.storeArrow === 'next' ? 1 : -1) * chips.clientWidth * 0.8 });
    }));
    chips.addEventListener('scroll', paintArrows, { passive: true });
    new ResizeObserver(paintArrows).observe(chips);
    const form = document.querySelector('[data-store-form]');
    const title = document.querySelector('[data-store-title]');
    const empty = document.querySelector('[data-store-empty]');
    const names = new Map();
    // Desenho 3D de cada categoria; '' é o "Tudo". Categoria nova, ainda sem desenho, usa o de "Outros".
    const DRAWINGS = ['comidas', 'beleza', 'limpeza', 'casa', 'moda', 'artesanato', 'ferramentas', 'eletronicos', 'outros'];
    // Loja mostra o que se compra; a aba Aluguel, o que se aluga.
    const renting = new URLSearchParams(root.location.search).get('ver') === 'aluguel';
    const mode = renting ? 'rent' : 'sale';
    let category = '';
    // A busca enviada vem do endereço (?q=): com ela, a página é a tela de resultados, como no Início.
    const params = new URLSearchParams(root.location.search);
    let applied = (params.get('q') || '').trim();
    const go = (url) => (root.DokeNavigate ? root.DokeNavigate(url) : root.location.assign(url));
    const address = (term) => {
      const next = new URLSearchParams(root.location.search);
      if (term) next.set('q', term); else next.delete('q');
      return 'produtos.html' + (next.size ? '?' + next : '');
    };
    if (applied) search.value = applied;
    const filters = { category: '', state: '', city: '', district: '', order: '', ways: '' };
    // Preço que se paga: a diária no aluguel, a opção mais barata na Loja.
    const priceOf = (row) => renting ? row.rental_day_cents
      : products.withDiscount(Math.min(...(row.product_variants || []).map((variant) => variant.price_cents)), row.discount_percent);
    let asked = 0;

    function node(tag, className, text) {
      const element = document.createElement(tag);
      if (className) element.className = className;
      if (text) element.textContent = text;
      return element;
    }

    async function load(api) {
      const mine = ++asked;
      let query = store.onSale(api).eq('mode', mode);
      // Na tela de resultados as categorias saem, então a procura é em tudo (ou na categoria do filtro).
      showResultsView(Boolean(applied));
      if (category && (!applied || filters.category)) query = query.eq('category_id', category);
      if (filters.ways) query = query.eq(filters.ways, true);
      ['state', 'city', 'district'].forEach((key) => { if (filters[key]) query = query.eq(key, filters[key]); });
      // % e _ são curingas na busca: quem digita quer o texto mesmo.
      const term = applied.replace(/[\\%_]/g, '\\$&');
      if (term) query = query.ilike('name', '%' + term + '%');
      const { data, error } = await query.order('created_at', { ascending: false }).limit(60);
      if (mine !== asked) return;
      if (error) {
        empty.hidden = true;
        fail('');
        root.KontratLoadFailed.show(list, 'Não foi possível carregar os produtos.', () => load(api));
        return;
      }
      const urls = await products.signedUrls(api, data);
      if (mine !== asked) return;
      const sorted = filters.order ? [...data].sort((a, b) => (filters.order === 'low' ? 1 : -1) * (priceOf(a) - priceOf(b))) : data;
      list.replaceChildren(...sorted.map((row) => store.create(row, urls)));
      list.removeAttribute('aria-busy');
      status.replaceChildren(...(applied ? [node('strong', '', String(data.length)), data.length === 1 ? ' resultado' : ' resultados'] : []));
      title.textContent = applied ? 'Resultados para “' + applied + '”' : names.get(category) || (renting ? 'Para alugar' : 'Chegaram agora');
      showEmpty(data.length ? '' : term || filters.ways || filters.state ? 'search' : category ? 'category' : 'store');
    }

    // Tela de resultados: a seta volta para onde a pessoa estava.
    function showResultsView(on) {
      const section = list.closest('[data-store]');
      section?.classList.toggle('is-results', on);
      const shown = section?.querySelector('[data-store-back]');
      if (!on) { shown?.parentElement.replaceWith(title); return; }
      if (shown) return;
      const back = node('button', 'store__back doke-action-button');
      back.type = 'button';
      back.dataset.storeBack = '';
      back.setAttribute('aria-label', 'Voltar');
      back.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"></path></svg>';
      back.addEventListener('click', () => (root.history.length > 1 ? root.history.back() : go(address(''))));
      const head = node('div', 'store__results-head');
      title.before(head);
      head.append(back, title);
    }

    // Enviar abre a tela de resultados; reenviar a mesma busca (ou aplicar um filtro) só recarrega.
    function submit(api) {
      const term = search.value.trim();
      if (term === applied) load(api);
      else go(address(term));
    }

    // Sem resposta, o desenho de carregamento sai junto.
    function fail(message) {
      list.replaceChildren();
      list.removeAttribute('aria-busy');
      status.textContent = message;
    }

    function showEmpty(kind) {
      empty.hidden = !kind;
      if (!kind) return;
      const [heading, text] = renting && kind !== 'search' ? ['Nada para alugar ainda', 'Anuncie o seu primeiro item.'] : {
        search: ['Nada encontrado', 'Tente outra palavra ou categoria.'],
        category: ['Nada nesta categoria ainda', 'Veja as outras ou venda o seu.'],
        store: ['Ainda não há produtos à venda', 'Os primeiros aparecem aqui assim que forem aprovados.']
      }[kind];
      empty.querySelector('[data-store-empty-title]').textContent = heading;
      empty.querySelector('[data-store-empty-text]').textContent = text;
      const offer = empty.querySelector('[data-store-empty-sell]');
      offer.hidden = kind === 'search';
      if (renting) { offer.href = 'vender-produto.html?tipo=aluguel'; offer.textContent = 'Anunciar para alugar'; }
    }

    function bind(api, button, id) {
      button.addEventListener('click', () => {
        // Escolher uma categoria sai dos resultados.
        if (applied) { applied = ''; root.history.replaceState(root.history.state, '', address('')); }
        category = id;
        filters.category = '';
        chips.querySelectorAll('button').forEach((other) => { other.setAttribute('aria-pressed', String(other === button)); other.classList.toggle('is-active', other === button); });
        load(api);
      });
    }

    function chip(api, id, label) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'store__category doke-choice-button';
      button.dataset.category = id;
      const icon = node('span', 'store__category-icon');
      const image = document.createElement('img');
      image.alt = '';
      image.src = 'assets/images/categorias/produtos/' + (!id ? 'tudo' : DRAWINGS.includes(id) ? id : 'outros') + '.webp';
      icon.append(image);
      // O nome curto cabe embaixo do quadrado; o completo fica no título da lista.
      button.append(icon, node('span', 'store__category-label', label.split(' ')[0]));
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', String(id === category));
      button.classList.toggle('is-active', id === category);
      bind(api, button, id);
      return button;
    }

    async function start() {
      const api = root.DokeSupabase?.getClient();
      if (!api) { fail('Produtos indisponíveis agora.'); return; }
      const ver = new URLSearchParams(root.location.search).get('ver');
      // O aviso de venda usa o endereço antigo: venda mora em "Vendas".
      if (ver === 'pedidos' && new URLSearchParams(root.location.search).get('aba') === 'vendas') {
        root.location.replace('pedidos.html?aba=vendas&tipo=produtos');
        return;
      }
      const tabs = document.querySelector('[data-store-tabs]');
      if (ver === 'pedidos' || renting) tabs?.querySelectorAll('a').forEach((tab) => {
        const active = tab.getAttribute('href').endsWith('?ver=' + ver);
        tab.classList.toggle('is-active', active);
        if (active) tab.setAttribute('aria-current', 'page');
        else tab.removeAttribute('aria-current');
      });
      // Item alugado não vai para o carrinho.
      if (renting) {
        document.querySelector('.store__sell').href = 'vender-produto.html?tipo=aluguel';
        document.querySelector('.store__cart').remove();
      }
      // Compras e aluguéis: o que a pessoa pediu e, no aluguel, o que pediram a ela.
      const purchases = (root.KontratProductOrders || root.KontratRentalBox) && { render: async (body) => {
        const viewer = (await api.auth.getSession()).data?.session?.user?.id;
        const rentals = node('div');
        const bought = node('div');
        body.append(rentals, bought);
        if (viewer) await root.KontratRentalBox?.renderList(rentals, api, viewer);
        await root.KontratProductOrders?.render(bought, api, {
          changed: (total) => {
            if (!total) bought.replaceChildren(...(rentals.querySelector('.orders-product__card') ? [] : [node('p', 'store__status', 'Você ainda não comprou nem alugou nada.')]));
          }
        });
      } };
      const view = { carrinho: ['Carrinho', root.KontratCart], pedidos: ['Compras e aluguéis', purchases] }[ver];
      if (view?.[1]) {
        const section = list.closest('[data-store]');
        const heading = node('h1', ver === 'pedidos' ? 'sr-only' : 'store__heading', view[0]);
        const body = node('div');
        section.replaceChildren(heading, ...(ver === 'pedidos' && tabs ? [tabs] : []), body);
        await view[1].render(body, api).catch((error) => {
          console.warn('[KontratStore:view]', error);
          root.KontratLoadFailed.show(body, 'Não foi possível abrir.');
        });
        return;
      }
      // As categorias já vêm na página; a lista do banco só redesenha se tiver mudado.
      const shown = [...chips.querySelectorAll('[data-category]')];
      shown.forEach((button) => {
        if (button.dataset.category) names.set(button.dataset.category, button.getAttribute('aria-label'));
        bind(api, button, button.dataset.category);
      });
      paintArrows();
      api.from('product_categories').select('id,name').order('sort_order').then(({ data }) => {
        if (!data?.length) return;
        const same = data.map((item) => item.id + item.name).join() === shown.slice(1).map((button) => button.dataset.category + button.getAttribute('aria-label')).join();
        names.clear();
        data.forEach((item) => names.set(item.id, item.name));
        if (same) return;
        chips.replaceChildren(chip(api, '', 'Tudo'), ...data.map((item) => chip(api, item.id, item.name)));
        paintArrows();
      });
      root.KontratStoreSearch?.attach({
        form,
        input: search,
        api: renting ? null : api,
        filters,
        places: () => api.from('products').select('name,state,city,district').eq('review_status', 'approved').eq('paused', false).eq('mode', mode),
        search: () => submit(api),
        pick: (id) => chips.querySelector('[data-category="' + id + '"]')?.click(),
        categories: () => [...chips.querySelectorAll('[data-category]')].filter((button) => button.dataset.category)
          .map((button) => ({ id: button.dataset.category, name: button.textContent, on: button.getAttribute('aria-pressed') === 'true', image: button.querySelector('img').getAttribute('src') }))
      });
      form.addEventListener('submit', (event) => { event.preventDefault(); search.blur(); submit(api); });
      root.KontratProductOrders?.latest(api).then((link) => { if (link) chips.before(link); })
        .catch((error) => console.warn('[KontratStore:latest]', error));
      await load(api);
    }

    start().catch((error) => {
      console.warn('[KontratStore]', error);
      fail('');
      root.KontratLoadFailed.show(list, 'Não foi possível carregar os produtos.');
    });
  }

  root.DokeInitStore = DokeInitStore;
  DokeInitStore();
})(window);
