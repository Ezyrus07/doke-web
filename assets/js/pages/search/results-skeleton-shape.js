/* Na aba Workers os vídeos são em pé: o carregamento inicial usa o mesmo formato, não o do anúncio. */
(function (root) {
  'use strict';

  function shape() {
    const skeleton = document.querySelector('[data-results-hydration-skeleton]');
    if (!skeleton || skeleton.querySelector('[data-results-worker-cards]')
      || new URLSearchParams(root.location.search).get('type') !== 'workers') return;
    // A lista de anúncios continua ali: a busca a copia para o carregamento da aba Anúncios.
    const ads = skeleton.querySelector('.results-hydration-skeleton__cards');
    if (!ads) return;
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
