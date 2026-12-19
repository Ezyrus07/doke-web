/* Filtro da aba Favoritos: serviços salvos ou publicações curtidas. */
(function (root) {
  'use strict';

  const find = (selector) => document.querySelector(selector);
  let request = 0;

  function setState(state) {
    ['loading', 'grid', 'empty', 'error'].forEach((name) => {
      const node = find('[data-liked-' + name + ']');
      if (node) node.hidden = name !== (state === 'ready' ? 'grid' : state);
    });
  }

  async function render() {
    const grid = find('[data-liked-grid]');
    if (!grid) return;
    const current = ++request;
    // Ao atualizar uma lista já na tela, ela fica: sem piscar o carregamento.
    if (!grid.childElementCount) setState('loading');
    try {
      const posts = await root.DokeProfessionalPortfolioRepository.listLiked();
      if (current !== request) return;
      grid.replaceChildren(...posts.map((post) => root.DokeProfessionalPortfolio.renderPost(post, { menu: false })));
      setState(posts.length ? 'ready' : 'empty');
    } catch (error) {
      console.warn('[DokeProfile:liked]', error);
      if (current === request) setState('error');
    }
  }

  function select(view) {
    document.querySelectorAll('[data-favorites-filter]').forEach((button) => {
      const active = button.dataset.favoritesFilter === view;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    document.querySelectorAll('[data-favorites-view]').forEach((node) => { node.hidden = node.dataset.favoritesView !== view; });
    if (view === 'publications') render();
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-favorites-filter]');
    if (button) select(button.dataset.favoritesFilter);
  });
  document.addEventListener('doke:portfolio-like-changed', () => {
    const view = find('[data-favorites-view="publications"]');
    if (view && !view.hidden) render();
  });
})(window);
