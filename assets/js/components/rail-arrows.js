/* Setas de rolagem das fileiras do início, no computador. Ficam no cabeçalho da seção e só
   aparecem quando há mais cartões do que cabem. */
(function (root) {
  'use strict';

  const TRACKS = '#featured-services-track, #professional-showcase-track, [data-home-products-track], #short-videos-track, #home-publications-track';
  const ICONS = { '-1': 'M15 6l-6 6 6 6', '1': 'M9 6l6 6-6 6' };

  function button(direction, label) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'doke-rail-arrows__button';
    node.setAttribute('aria-label', label);
    node.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[direction]}"/></svg>`;
    return node;
  }

  function attach(track) {
    const header = track.closest('section')?.querySelector('.section-heading');
    if (!header || header.querySelector('.doke-rail-arrows')) return;

    const group = document.createElement('div');
    group.className = 'doke-rail-arrows';
    group.hidden = true;
    const previous = button('-1', 'Ver anteriores');
    const next = button('1', 'Ver próximos');
    group.append(previous, next);
    header.append(group);

    const sync = () => {
      const state = root.Doke.homeRailScrollState.deriveOverflowState(track);
      group.hidden = !state.hasOverflow;
      previous.disabled = !state.canScrollPrevious;
      next.disabled = !state.canScrollNext;
    };
    const move = (direction) => {
      const reduced = root.matchMedia('(prefers-reduced-motion: reduce)').matches;
      track.scrollBy({ left: direction * track.clientWidth, behavior: root.Doke.homeRailScrollState.resolveScrollBehavior(reduced) });
    };

    previous.addEventListener('click', () => move(-1));
    next.addEventListener('click', () => move(1));
    track.addEventListener('scroll', sync, { passive: true });
    // Os cartões chegam depois da página: o tamanho e o conteúdo da fileira avisam quando conferir.
    const sizes = new ResizeObserver(sync);
    const observe = () => [track, ...track.children].forEach((node) => sizes.observe(node));
    new MutationObserver(() => { observe(); sync(); }).observe(track, { childList: true });
    observe();
  }

  function render() {
    document.querySelectorAll(TRACKS).forEach(attach);
  }

  // A navegação interna troca o conteúdo sem recarregar; o aviso dos anúncios cobre a volta ao Início.
  document.addEventListener('doke:home-services-rendered', render);
  render();
})(window);
