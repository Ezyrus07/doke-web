// Cartão de produto à venda, usado na loja e no início: foto grande e preço primeiro.
(function (root) {
  'use strict';

  const products = root.KontratProfileProducts;
  if (!products || root.KontratStoreCard) return;

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  // Quem vende aparece na página do produto.
  function create(row, urls) {
    const item = node('article', 'store-card');
    const cover = products.coverOf(row);
    const link = products.summary(row, cover && urls.get(products.pathOf(row.seller_id, cover.id)));
    const media = node('span', 'store-card__media');
    const image = link.querySelector('img');
    if (image) media.append(image);
    const stock = products.stockOf(row);
    if (row.mode === 'rent') media.append(node('small', 'store-card__tag', 'Aluguel'));
    else if (stock <= 1) media.append(node('small', 'store-card__tag', stock ? 'Última unidade' : 'Esgotado'));
    link.prepend(media);
    link.append(node('small', '', [products.waysOf(row, ' ou '), row.city].filter(Boolean).join(' · ')));
    item.append(link);
    return item;
  }

  // Só o que está à venda, do mais novo para o mais antigo.
  const onSale = (api) => api.from('products').select(products.columns).eq('review_status', 'approved').eq('paused', false);

  root.KontratStoreCard = { create, onSale };
})(window);
