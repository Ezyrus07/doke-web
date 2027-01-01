/* O carregamento inicial usa o formato do que vem: vídeo em pé na aba Workers, cartão de loja em Produtos. */
(function (root) {
  'use strict';

  // O mesmo desenho de espera da página Produtos (store-card.css).
  function productCards(ads) {
    const list = document.createElement('div');
    list.className = 'profile-products__list results-products';
    list.innerHTML = ('<div class="store-skeleton__card">' + ['photo', 'price', 'name', 'way']
      .map((part) => '<span class="doke-skeleton-line store-skeleton__' + part + '"></span>').join('') + '</div>').repeat(6);
    ads.replaceChildren(list);
  }

  function shape() {
    const skeleton = document.querySelector('[data-results-hydration-skeleton]');
    const params = new URLSearchParams(root.location.search);
    const type = params.get('type') || 'products';
    // A lista de anúncios continua ali: a busca a copia para o carregamento da aba Anúncios ou Produtos.
    const ads = skeleton?.querySelector('.results-hydration-skeleton__cards');
    if (!ads) return;
    if (params.get('area') === 'produtos' && type === 'products') {
      if (!ads.querySelector('.results-products')) productCards(ads);
      return;
    }
    if (type !== 'workers' || skeleton.querySelector('[data-results-worker-cards]')) return;
    const videos = ads.cloneNode(false);
    videos.className = 'results-grid';
    videos.setAttribute('data-results-worker-cards', '');
    ads.style.display = 'none';
    ads.after(videos);
    skeleton.querySelector('[data-results-mode]')?.setAttribute('data-results-mode', 'workers');
    videos.append(...Array.from({ length: 4 }, () => {
      const card = document.createElement('article');
      card.className = 'video-card doke-card doke-worker-card doke-media-card';
      card.setAttribute('aria-hidden', 'true');
      const shimmer = document.createElement('span');
      shimmer.className = 'doke-skeleton-line video-card__loading';
      card.append(shimmer);
      return card;
    }));
  }

  root.KontratResultsSkeletonShape = shape;
  shape();
}(window));
