// Conferência de produtos no admin. Quem pode aprovar é o banco que decide.
(function (root) {
  'use strict';
  if (root.KontratAdminProducts) return;

  const node = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  };
  const empty = (list, text) => {
    const box = node('div', 'doke-empty-state doke-empty-state--compact');
    box.append(node('p', '', text));
    list.replaceChildren(box);
  };
  const money = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const columns = 'id,seller_id,category_id,name,description,city,state,offers_pickup,offers_delivery,discount_percent,product_variants(label,price_cents,stock,sort_order),product_media(id,sort_order)';

  // Resumo na fila; a decisão é na página do produto, com todas as fotos e dados.
  function card(row, username, urls) {
    const item = node('article', 'admin-list-item');
    const prices = row.product_variants.map((v) => v.price_cents);
    item.append(
      node('h3', 'admin-list-item__title', row.name),
      node('p', 'admin-list-item__copy', ['@' + (username || 'usuário'), row.city + ', ' + row.state,
        prices.length && money(Math.min(...prices)), row.discount_percent && 'desconto de ' + row.discount_percent + '%'].filter(Boolean).join(' · '))
    );
    const cover = [...row.product_media].sort((a, b) => a.sort_order - b.sort_order)[0];
    const url = cover && urls.get(row.seller_id + '/' + cover.id);
    if (url) {
      const photos = node('div', 'admin-product__photos');
      const photo = node('img', 'admin-product__photo');
      photo.src = url;
      photo.alt = 'Foto de ' + row.name;
      photos.append(photo);
      item.append(photos);
    }
    const actions = node('div', 'admin-list-item__actions');
    const open = node('a', 'doke-btn doke-btn--sm doke-btn--primary', 'Analisar');
    open.href = 'produto.html?id=' + encodeURIComponent(row.id);
    actions.append(open);
    item.append(actions);
    return item;
  }

  async function render() {
    const list = document.querySelector('[data-admin-products]');
    const tab = document.querySelector('[data-admin-tab="products"]');
    const api = root.DokeSupabase?.getClient();
    if (!list || !api) return;
    // A aba só existe para quem pode conferir.
    const allowed = (await api.rpc('can_review_products')).data === true;
    if (tab) tab.hidden = !allowed;
    if (!allowed) return empty(list, 'Só o admin confere produtos.');
    const { data, error } = await api.from('products').select(columns).eq('review_status', 'pending').order('created_at').limit(50);
    if (error) return empty(list, 'Não foi possível carregar os produtos.');
    const count = document.querySelector('[data-admin-stat="products"]');
    if (count) { count.textContent = String(data.length); count.hidden = !data.length; }
    if (!data.length) return empty(list, 'Nenhum produto esperando.');
    const paths = data.flatMap((row) => row.product_media.map((m) => row.seller_id + '/' + m.id));
    const signed = paths.length ? await api.storage.from('product-media').createSignedUrls(paths, 3600) : { data: [] };
    const urls = new Map((signed.data || []).map((file) => [file.path, file.signedUrl]));
    const people = await api.from('user_profiles').select('user_id,username').in('user_id', data.map((row) => row.seller_id));
    const names = new Map((people.data || []).map((person) => [person.user_id, person.username]));
    list.replaceChildren(...data.map((row) => card(row, names.get(row.seller_id), urls)));
  }

  root.KontratAdminProducts = Object.freeze({ render });
  document.addEventListener('doke:route-ready', render);
  render();
})(window);
