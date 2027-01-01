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

  // Aluguel precisa saltar aos olhos: senão parece preço de venda.
  function rentTag() {
    const tag = node('small', 'store-card__tag store-card__tag--rent');
    tag.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="3"></rect><path d="M8 2v4M16 2v4M3 10h18"></path></svg>';
    tag.append('Aluguel');
    return tag;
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
    if (row.mode === 'rent') media.append(rentTag());
    else if (stock <= 1) media.append(node('small', 'store-card__tag', stock ? 'Última unidade' : 'Esgotado'));
    link.prepend(media);
    // Retirar e receber é o comum: só se avisa quando há um jeito só.
    link.append(node('small', '', [row.offers_pickup !== row.offers_delivery && products.waysOf(row, ' ou '), row.city].filter(Boolean).join(' · ')));
    item.append(link);
    return item;
  }

  // Só o que está à venda, do mais novo para o mais antigo.
  const onSale = (api) => api.from('products').select(products.columns).eq('review_status', 'approved').eq('paused', false);

  // Desenho 3D de cada categoria; '' é o "Tudo". Categoria nova, ainda sem desenho, usa o de "Outros".
  const DRAWINGS = ['comidas', 'beleza', 'limpeza', 'casa', 'moda', 'artesanato', 'ferramentas', 'eletronicos', 'outros'];
  const categoryImage = (id) => 'assets/images/categorias/produtos/' + (!id ? 'tudo' : DRAWINGS.includes(id) ? id : 'outros') + '.webp';

  root.KontratStoreCard = { create, onSale, categoryImage };
})(window);
