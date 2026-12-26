/* "Indicados": os três primeiros profissionais da ordem da busca, com o motivo de cada um. */
(function (root) {
  'use strict';

  const MINIMUM_ADS = 4; // com menos que isso a própria lista já cabe no olhar

  function reasons(item) {
    const list = [];
    const reviews = Number(item.reviewsCount || 0);
    if (reviews > 0 && Number(item.rating) > 0) {
      list.push(`★ ${Number(item.rating).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} em ${reviews} ${reviews === 1 ? 'avaliação' : 'avaliações'}`);
    }
    if (item.availableToday === true) list.push('Atende hoje');
    if (item.verified === true) list.push('Verificado');
    return list.slice(0, 2);
  }

  // Um por profissional, só quem tem algo concreto a mostrar.
  function pick(items) {
    if (!Array.isArray(items) || items.length < MINIMUM_ADS) return [];
    const seen = new Set();
    return items.filter((item) => {
      const poorlyRated = Number(item.reviewsCount) > 0 && Number(item.rating) < 4;
      if (!item.providerId || !item.serviceId || seen.has(item.providerId) || poorlyRated || !reasons(item).length) return false;
      seen.add(item.providerId);
      return true;
    }).slice(0, 3);
  }

  function node(tag, className, text) {
    const element = document.createElement(tag);
    element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function show(items, grid) {
    grid?.parentElement?.querySelector('[data-results-match]')?.remove();
    const chosen = pick(items);
    if (!grid || chosen.length < 2) return;
    const section = node('section', 'results-match');
    section.setAttribute('data-results-match', '');
    section.setAttribute('aria-label', 'Profissionais indicados');
    section.append(node('h3', 'results-match__title', 'Indicados'));
    const list = node('div', 'results-match__list');
    chosen.forEach((item) => {
      const link = node('a', 'results-match__item');
      link.href = `detalhe-anuncio.html?id=${encodeURIComponent(item.serviceId)}`;
      const handle = `@${String(item.providerUsername || item.providerHandle || item.providerName || 'profissional').replace(/^@/, '')}`;
      const avatar = node('span', 'results-match__avatar', handle.charAt(1).toUpperCase());
      if (item.providerAvatarUrl) {
        const image = node('img', 'results-match__image');
        image.alt = '';
        image.src = item.providerAvatarUrl;
        image.addEventListener('error', () => image.remove(), { once: true });
        avatar.append(image);
      }
      const copy = node('span', 'results-match__copy');
      copy.append(node('strong', 'results-match__name', handle), node('span', 'results-match__reason', reasons(item).join(' · ')));
      link.append(avatar, copy);
      list.append(link);
    });
    section.append(list);
    grid.before(section);
  }

  const api = Object.freeze({ pick, reasons, show });
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.KontratResultsMatch = api;
}(typeof window === 'object' ? window : globalThis));
