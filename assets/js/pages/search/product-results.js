// Resultados de Produtos na mesma tela do Início: os itens à venda ou para alugar, com filtros próprios.
(function (root) {
  'use strict';

  let asked = 0;

  const active = () => new URLSearchParams(root.location.search).get('area') === 'produtos';

  // Na busca aberta, as categorias são as da loja, no lugar das de serviço.
  const categoriesBox = () => document.querySelector('[data-results-search-dropdown] [data-search-categories]');
  function drawCategories(list) {
    const box = categoriesBox();
    if (!box) return;
    box.querySelector('strong').textContent = 'Categorias';
    box.querySelector('.search-categories__grid').replaceChildren(...list.map(({ id, name }) => {
      const link = document.createElement('a');
      link.className = 'search-categories__item';
      link.href = 'resultados.html?area=produtos&categoria=' + encodeURIComponent(id);
      const image = document.createElement('img');
      Object.assign(image, { alt: '', width: 64, height: 64, src: root.KontratStoreCard.categoryImage(id) });
      link.append(image, document.createTextNode(name.split(' ')[0]));
      link.setAttribute('aria-label', name);
      return link;
    }));
  }

  // A tela é a mesma; em Produtos a primeira aba, o botão de anunciar e os filtros mudam.
  function adapt(form) {
    if (!active()) return;
    const first = document.querySelector('input[name="searchType"]');
    first.value = 'products';
    first.parentElement.querySelector('.doke-tab-pill').textContent = 'Produtos';
    const sell = document.querySelector('.doke-search-cta--beside');
    if (sell) { sell.href = 'vender-produto.html'; sell.textContent = 'Anunciar item'; }
    // As de serviço saem já; as de produto entram quando o banco responder.
    categoriesBox()?.querySelector('.search-categories__grid').replaceChildren();
    const field = document.querySelector('[data-results-search-input]');
    if (field) { field.placeholder = 'Ex: bolo, furadeira...'; field.setAttribute('aria-label', 'Buscar produto'); }
    const explore = document.querySelector('[data-results-explore]');
    if (explore) { explore.href = 'produtos.html'; explore.textContent = 'Explorar produtos'; }
    const params = new URLSearchParams(root.location.search);
    const set = (name, value) => { const field = form.elements[name]; if (field && value) field.value = value; };
    set('productMode', params.get('modo'));
    set('productOrder', params.get('ordem'));
    form.elements.productPickup.checked = params.get('retirada') === '1';
    form.elements.productDelivery.checked = params.get('entrega') === '1';
  }

  function options(select, entries, chosen, refresh) {
    const keep = select.value || chosen || '';
    select.replaceChildren(select.options[0], ...entries.map(([value, label]) => new Option(label, value)));
    if ([...select.options].some((option) => option.value === keep)) select.value = keep;
    refresh?.(select);
  }

  async function render({ query, form, grid, count, title, description, setResultsState, settle, refresh, present }) {
    const mine = ++asked;
    const stale = () => mine !== asked || !grid.isConnected;
    // Na abertura direta o cartão da loja ainda está carregando.
    if (!root.KontratStoreCard) await new Promise((done) => document.addEventListener('DOMContentLoaded', done, { once: true }));
    if (stale()) return;
    const api = root.DokeSupabase?.getClient();
    const store = root.KontratStoreCard;
    const products = root.KontratProfileProducts;
    // A tela compartilhada escreve os textos dela; os de produtos vêm por cima.
    const show = (state, found, text) => {
      if (!present?.(found)) setResultsState(state);
      // Sem texto, o título diz a categoria escolhida.
      const chosen = form.elements.productCategory;
      title.textContent = query ? 'Resultados para “' + query + '”' : chosen.value ? chosen.selectedOptions[0].textContent : 'Produtos em destaque';
      description.textContent = text;
      count.textContent = String(found);
    };
    grid.replaceChildren();
    count.textContent = '…';
    setResultsState('loading');
    try {
      const params = new URLSearchParams(root.location.search);
      // As listas vêm do que está publicado: não se oferece cidade sem nada.
      const [categories, places] = await Promise.all([
        api.from('product_categories').select('id,name').order('sort_order'),
        api.from('products').select('state,city').eq('review_status', 'approved').eq('paused', false)
      ]);
      if (stale()) return;
      drawCategories(categories.data || []);
      const unique = (key) => [...new Set((places.data || []).map((row) => row[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b)).map((value) => [value, value]);
      options(form.elements.productCategory, (categories.data || []).map((row) => [row.id, row.name]), params.get('categoria'), refresh);
      options(form.elements.productState, unique('state'), params.get('uf'), refresh);
      options(form.elements.productCity, unique('city'), params.get('cidade'), refresh);

      const filters = new FormData(form);
      let request = store.onSale(api);
      const where = (column, value) => { if (value) request = request.eq(column, value); };
      where('mode', filters.get('productMode'));
      where('category_id', filters.get('productCategory'));
      where('state', filters.get('productState'));
      where('city', filters.get('productCity'));
      where('offers_pickup', filters.has('productPickup'));
      where('offers_delivery', filters.has('productDelivery'));
      // % e _ são curingas na busca: quem digita quer o texto mesmo.
      if (query) request = request.ilike('name', '%' + query.replace(/[\\%_]/g, '\\$&') + '%');
      const { data, error } = await request.order('created_at', { ascending: false }).limit(60);
      if (error) throw error;
      const urls = await products.signedUrls(api, data);
      if (stale()) return;
      const priceOf = (row) => row.mode === 'rent' ? row.rental_day_cents
        : products.withDiscount(Math.min(...(row.product_variants || []).map((variant) => variant.price_cents)), row.discount_percent);
      const order = filters.get('productOrder');
      const sorted = order ? [...data].sort((a, b) => (order === 'low' ? 1 : -1) * (priceOf(a) - priceOf(b))) : data;
      const list = document.createElement('div');
      list.className = 'profile-products__list results-products';
      list.replaceChildren(...sorted.map((row) => store.create(row, urls)));
      grid.replaceChildren(list);
      show(data.length ? 'results' : 'empty', data.length, data.length ? 'Itens à venda e para alugar.' : 'Não encontramos itens com esse termo.');
      grid.hidden = false;
    } catch (error) {
      if (stale()) return;
      console.warn('[KontratProductResults]', error);
      show('error', 0, 'Não foi possível carregar os produtos.');
    }
    settle();
  }

  root.KontratProductResults = Object.freeze({ active, adapt, render });
})(window);
