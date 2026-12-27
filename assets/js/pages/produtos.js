// Página Produtos: o que está à venda, com busca e categorias. O banco decide o que aparece.
(function (root) {
  'use strict';

  const list = document.querySelector('[data-store-list]');
  const products = root.KontratProfileProducts;
  if (!list || !products) return;

  const status = document.querySelector('[data-store-status]');
  const search = document.querySelector('[data-store-search]');
  const chips = document.querySelector('[data-store-categories]');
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
    if (error) { status.textContent = 'Não foi possível carregar os produtos. Atualize a página.'; return; }
    const urls = await products.signedUrls(api, data);
    if (mine !== asked) return;
    const people = data.length ? await api.from('user_profiles').select('user_id,username,avatar_url').in('user_id', [...new Set(data.map((row) => row.seller_id))]) : { data: [] };
    if (mine !== asked) return;
    const sellers = new Map((people.data || []).map((person) => [person.user_id, person]));
    list.replaceChildren(...data.map((row) => card(row, urls, sellers)));
    status.textContent = data.length ? '' : term || category ? 'Nada encontrado. Tente outra palavra ou categoria.' : 'Ainda não há produtos à venda.';
  }

  function chip(api, id, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'doke-btn doke-filter-chip';
    button.textContent = label;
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
    chips.replaceChildren(chip(api, '', 'Tudo'), ...(categories.data || []).map((item) => chip(api, item.id, item.name)));
    let timer = 0;
    search.addEventListener('input', () => { root.clearTimeout(timer); timer = root.setTimeout(() => load(api), 300); });
    await load(api);
  }

  start().catch((error) => {
    console.warn('[KontratStore]', error);
    status.textContent = 'Não foi possível carregar os produtos. Atualize a página.';
  });
})(window);
