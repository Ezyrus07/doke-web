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
    const form = document.querySelector('[data-store-form]');
    const title = document.querySelector('[data-store-title]');
    const empty = document.querySelector('[data-store-empty]');
    const names = new Map();
    // Desenhos das categorias, no mesmo traço dos ícones do início. '' é o "Tudo".
    const ICONS = {
      '': '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"></path>',
      comidas: '<path d="M5 11h14v9H5z"></path><path d="M5 15c2 2 3 0 4.700 0s2.300 2 4.600 0 2.700 2 4.700 0"></path><path d="M12 11V7"></path><path d="M12 4.500v.01"></path>',
      beleza: '<circle cx="6.500" cy="7" r="2.500"></circle><circle cx="6.500" cy="17" r="2.500"></circle><path d="M8.500 8.500 20 17M8.500 15.500 20 7"></path>',
      limpeza: '<path d="M11 4l1.800 5.200L18 11l-5.200 1.800L11 18l-1.800-5.200L4 11l5.200-1.800z"></path><path d="M18.500 16v5M16 18.500h5"></path>',
      casa: '<path d="M3 10.500 12 3l9 7.500"></path><path d="M5.500 9.500V20h13V9.500"></path><path d="M10 20v-5h4v5"></path>',
      moda: '<path d="M8.500 4 3.500 7l2 4 2-.8V20h9V10.200l2 .8 2-4-5-3c-.5 1.500-1.800 2.500-3.500 2.500S9 5.500 8.500 4z"></path>',
      artesanato: '<path d="M12 3.500a8.500 8.500 0 1 0 0 17c1.400 0 1.800-1 1.400-2-.5-1.300.2-2.500 1.800-2.500h2.300c1.800 0 3-1.200 3-3.200 0-5.100-3.800-9.300-8.500-9.300z"></path><path d="M7.500 12v.01M10 7.800v.01M14.500 7.800v.01"></path>',
      ferramentas: '<path d="M14.500 6.500a4 4 0 0 0 5 5L11 20a2.100 2.100 0 0 1-3-3l8.500-8.500"></path><path d="M14.500 6.500a4 4 0 0 1 4-3L16 6l.5 2 2 .5 2.500-2.500a4 4 0 0 1-1.500 5.500"></path>',
      eletronicos: '<path d="M5 6h14v10H5z"></path><path d="M3 19h18"></path>',
      outros: '<path d="M5 8h14l-1 12H6L5 8z"></path><path d="M9 8V6.500a3 3 0 0 1 6 0V8"></path>'
    };
    // Loja mostra o que se compra; a aba Aluguel, o que se aluga.
    const renting = new URLSearchParams(root.location.search).get('ver') === 'aluguel';
    const mode = renting ? 'rent' : 'sale';
    let category = '';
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
      if (category) query = query.eq('category_id', category);
      // % e _ são curingas na busca: quem digita quer o texto mesmo.
      const term = search.value.trim().replace(/[\\%_]/g, '\\$&');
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
      list.replaceChildren(...data.map((row) => store.create(row, urls)));
      list.removeAttribute('aria-busy');
      status.textContent = '';
      title.textContent = term ? 'Resultados' : names.get(category) || (renting ? 'Para alugar' : 'Chegaram agora');
      showEmpty(data.length ? '' : term ? 'search' : category ? 'category' : 'store');
    }

    // Sem resposta, o desenho de carregamento sai junto.
    function fail(message) {
      list.replaceChildren();
      list.removeAttribute('aria-busy');
      if (!names.size) chips.replaceChildren();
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

    function chip(api, id, label) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'store__category';
      const icon = node('span', 'store__category-icon');
      icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[id] || ICONS.outros) + '</svg>';
      // O nome curto cabe embaixo do quadrado; o completo fica no título da lista.
      button.append(icon, node('span', 'store__category-label', label.split(' ')[0]));
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', String(id === category));
      button.classList.toggle('is-active', id === category);
      button.addEventListener('click', () => {
        category = id;
        chips.querySelectorAll('button').forEach((other) => { other.setAttribute('aria-pressed', String(other === button)); other.classList.toggle('is-active', other === button); });
        load(api);
      });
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
      const categories = await api.from('product_categories').select('id,name').order('sort_order');
      (categories.data || []).forEach((item) => names.set(item.id, item.name));
      chips.replaceChildren(chip(api, '', 'Tudo'), ...(categories.data || []).map((item) => chip(api, item.id, item.name)));
      let timer = 0;
      search.addEventListener('input', () => { root.clearTimeout(timer); timer = root.setTimeout(() => load(api), 300); });
      form.addEventListener('submit', (event) => { event.preventDefault(); root.clearTimeout(timer); search.blur(); load(api); });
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
