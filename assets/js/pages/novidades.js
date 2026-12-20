(() => {
  const initNewsPage = () => {
    const root = document.querySelector('[data-news-page]');
    if (!root || root.dataset.ready === 'true') return;
    root.dataset.ready = 'true';

    const experience = window.Doke?.newsExperience;
    const preference = experience?.begin?.() || { filter: 'all', expanded: false };

    window.DokeHomeDrawer?.create?.();

    const filters = [...root.querySelectorAll('[data-news-filter]')];
    const cards = [...root.querySelectorAll('[data-news-card]')];
    const loadMore = root.querySelector('[data-news-load-more]');
    const extraCards = [...root.querySelectorAll('.news-card.is-extra')];
    let activeFilter = preference.filter || 'all';

    const persistPreference = () => {
      try {
        experience?.savePreference?.({
          filter: activeFilter,
          expanded: loadMore?.dataset.expanded === 'true'
        });
      } catch (error) {
        console.warn('[Doke][Novidades] Preferência mantida apenas nesta sessão.', error);
      }
    };

    const applyFilter = (category, { persist = true } = {}) => {
      activeFilter = category;
      filters.forEach((button) => {
        const isActive = button.dataset.newsFilter === category;
        button.classList.toggle('is-active', isActive);
        button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });

      cards.forEach((card) => {
        const cardCategory = card.dataset.newsCategory || 'all';
        const shouldShow = category === 'all' || cardCategory === category;
        if (card.classList.contains('is-extra') && loadMore?.dataset.expanded !== 'true' && shouldShow) {
          card.hidden = true;
          return;
        }
        card.hidden = !shouldShow;
      });

      if (loadMore) {
        loadMore.hidden = category !== 'all';
      }

      if (persist) persistPreference();
    };

    filters.forEach((button) => {
      button.addEventListener('click', () => applyFilter(button.dataset.newsFilter || 'all'));
    });

    if (loadMore) {
      loadMore.dataset.expanded = preference.expanded ? 'true' : 'false';
      loadMore.querySelector('span').textContent = preference.expanded ? 'Mostrar menos' : 'Carregar mais';
    }

    loadMore?.addEventListener('click', () => {
      const expanded = loadMore.dataset.expanded === 'true';
      loadMore.dataset.expanded = expanded ? 'false' : 'true';
      extraCards.forEach((card) => {
        card.hidden = expanded || (activeFilter !== 'all' && card.dataset.newsCategory !== activeFilter);
      });
      loadMore.querySelector('span').textContent = expanded ? 'Carregar mais' : 'Mostrar menos';
      persistPreference();
    });

    applyFilter(activeFilter, { persist: false });
    experience?.ready?.({ source: 'static-editorial-content' });
  };

  window.DokeInitNews = initNewsPage;
  window.DokeInitNewsPage = initNewsPage;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initNewsPage, { once: true });
  } else {
    initNewsPage();
  }
})();
