(() => {
  const initNewsPage = () => {
    const root = document.querySelector('[data-news-page]');
    if (!root || root.dataset.ready === 'true') return;
    root.dataset.ready = 'true';

    const experience = window.Doke?.newsExperience;
    const preference = experience?.begin?.() || { filter: 'all', expanded: false };

    window.DokeHomeDrawer?.create?.();

    const filters = [...root.querySelectorAll('[data-news-filter]')];
    const grid = root.querySelector('[data-news-grid]');
    const empty = root.querySelector('[data-news-empty]');
    let cards = [];
    let loaded = false;
    let activeFilter = preference.filter || 'all';

    const persistPreference = () => {
      try {
        experience?.savePreference?.({ filter: activeFilter, expanded: false });
      } catch (error) {
        console.warn('[Doke][Novidades] Preferência mantida apenas nesta sessão.', error);
      }
    };

    const element = (tag, className, text) => {
      const el = document.createElement(tag);
      if (className) el.className = className;
      el.textContent = text;
      return el;
    };

    const renderCard = (item) => {
      const card = element('article', 'news-card content-surface', '');
      card.dataset.newsCard = '';
      card.dataset.newsCategory = item.category;
      const body = element('div', 'news-card__body', '');
      const date = element('time', '', new Date(item.published_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }));
      date.dateTime = item.published_at;
      body.append(
        element('span', 'news-kicker doke-chip doke-chip--content', window.KontratPlatformNews.categories[item.category] || 'Novidade'),
        element('h3', '', item.title), element('p', '', item.body), date
      );
      card.append(body);
      return card;
    };

    const showEmpty = (text) => {
      empty.textContent = text;
      empty.hidden = !text;
    };

    const applyFilter = (category, { persist = true } = {}) => {
      activeFilter = category;
      filters.forEach((button) => {
        const isActive = button.dataset.newsFilter === category;
        button.classList.toggle('is-active', isActive);
        button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
      cards.forEach((card) => { card.hidden = category !== 'all' && card.dataset.newsCategory !== category; });
      if (loaded) {
        showEmpty(cards.some((card) => !card.hidden) ? '' : category === 'all' ? 'Nenhuma novidade por enquanto.' : 'Nada nesta categoria.');
      }
      if (persist) persistPreference();
    };

    filters.forEach((button) => {
      button.addEventListener('click', () => applyFilter(button.dataset.newsFilter || 'all'));
    });

    applyFilter(activeFilter, { persist: false });
    const load = async () => {
      const items = await window.KontratPlatformNews.list();
      cards = items.map(renderCard);
      grid.replaceChildren(...cards);
      loaded = true;
      applyFilter(activeFilter, { persist: false });
    };
    showEmpty('Carregando novidades...');
    load().catch((error) => {
      console.warn('[KontratNews]', error);
      showEmpty('');
      window.KontratLoadFailed.show(grid, 'Não foi possível carregar as novidades.', load);
    });
    experience?.ready?.({ source: 'platform-news' });
  };

  window.DokeInitNews = initNewsPage;
  window.DokeInitNewsPage = initNewsPage;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initNewsPage, { once: true });
  } else {
    initNewsPage();
  }
})();
