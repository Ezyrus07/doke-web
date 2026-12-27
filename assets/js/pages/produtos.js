// Página Produtos: o que está à venda, com busca e categorias. O banco decide o que aparece.
(function (root) {
  'use strict';

  const list = document.querySelector('[data-store-list]');
  const products = root.KontratProfileProducts;
  if (!list || !products) return;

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
  let category = '';
  let asked = 0;

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  // Foto grande; preço primeiro; quem vende pelo usuário.
  function card(row, urls, sellers) {
    const item = node('article', 'store__card');
    const cover = products.coverOf(row);
    const link = products.summary(row, cover && urls.get(products.pathOf(row.seller_id, cover.id)));
    const media = node('span', 'store__media');
    const image = link.querySelector('img');
    if (image) media.append(image);
    const kind = names.get(row.category_id);
    if (kind) media.append(node('small', 'store__category-tag', kind));
    const stock = products.stockOf(row);
    if (stock <= 1) media.append(node('small', 'store__tag', stock ? 'Última unidade' : 'Esgotado'));
    const price = link.querySelector('span');
    link.prepend(media, price);
    link.append(node('small', '', [products.waysOf(row, ' ou '), row.city].filter(Boolean).join(' · ')));
    const seller = sellers.get(row.seller_id);
    if (seller?.username) {
      const who = node('span', 'store__seller');
      const avatar = node(seller.avatar_url ? 'img' : 'span', 'store__avatar', seller.avatar_url ? '' : seller.username[0].toUpperCase());
      if (seller.avatar_url) { avatar.src = seller.avatar_url; avatar.alt = ''; }
      who.append(avatar, '@' + seller.username);
      link.append(who);
    }
    item.append(link);
    return item;
  }

  async function load(api) {
    const mine = ++asked;
    let query = api.from('products').select(products.columns).eq('review_status', 'approved').eq('paused', false);
    if (category) query = query.eq('category_id', category);
    // % e _ são curingas na busca: quem digita quer o texto mesmo.
    const term = search.value.trim().replace(/[\\%_]/g, '\\$&');
    if (term) query = query.ilike('name', '%' + term + '%');
    const { data, error } = await query.order('created_at', { ascending: false }).limit(60);
    if (mine !== asked) return;
    if (error) { empty.hidden = true; list.replaceChildren(); status.textContent = 'Não foi possível carregar os produtos. Atualize a página.'; return; }
    const urls = await products.signedUrls(api, data);
    if (mine !== asked) return;
    const people = data.length ? await api.from('user_profiles').select('user_id,username,avatar_url').in('user_id', [...new Set(data.map((row) => row.seller_id))]) : { data: [] };
    if (mine !== asked) return;
    const sellers = new Map((people.data || []).map((person) => [person.user_id, person]));
    list.replaceChildren(...data.map((row) => card(row, urls, sellers)));
    status.textContent = '';
    title.textContent = term ? 'Resultados' : names.get(category) || 'Chegaram agora';
    showEmpty(data.length ? '' : term ? 'search' : category ? 'category' : 'store');
  }

  function showEmpty(kind) {
    empty.hidden = !kind;
    if (!kind) return;
    const [heading, text] = {
      search: ['Nada encontrado', 'Tente outra palavra ou categoria.'],
      category: ['Nada nesta categoria ainda', 'Veja as outras ou venda o seu.'],
      store: ['Ainda não há produtos à venda', 'Os primeiros aparecem aqui assim que forem aprovados.']
    }[kind];
    empty.querySelector('[data-store-empty-title]').textContent = heading;
    empty.querySelector('[data-store-empty-text]').textContent = text;
    empty.querySelector('[data-store-empty-sell]').hidden = kind === 'search';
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
    if (!api) { status.textContent = 'Produtos indisponíveis agora.'; return; }
    const categories = await api.from('product_categories').select('id,name').order('sort_order');
    (categories.data || []).forEach((item) => names.set(item.id, item.name));
    chips.replaceChildren(chip(api, '', 'Tudo'), ...(categories.data || []).map((item) => chip(api, item.id, item.name)));
    let timer = 0;
    search.addEventListener('input', () => { root.clearTimeout(timer); timer = root.setTimeout(() => load(api), 300); });
    form.addEventListener('submit', (event) => { event.preventDefault(); root.clearTimeout(timer); search.blur(); load(api); });
    await load(api);
  }

  start().catch((error) => {
    console.warn('[KontratStore]', error);
    status.textContent = 'Não foi possível carregar os produtos. Atualize a página.';
  });
})(window);
