/* O que a pessoa abriu por último, só neste aparelho: a aba "Para você" começa por essas categorias. */
(function (root) {
  'use strict';

  const KEY = 'kontrat.interest.v1';
  const LIMIT = 3;
  const clean = (value) => String(value || '').trim().toLocaleLowerCase('pt-BR');

  function read() {
    try {
      const value = JSON.parse(root.localStorage.getItem(KEY) || '[]');
      return Array.isArray(value) ? value.filter((entry) => typeof entry === 'string').slice(0, LIMIT) : [];
    } catch (_error) {
      return [];
    }
  }

  function record(category) {
    const next = clean(category);
    if (!next) return;
    try {
      root.localStorage.setItem(KEY, JSON.stringify([next, ...read().filter((entry) => entry !== next)].slice(0, LIMIT)));
    } catch (_error) { /* armazenamento bloqueado: a lista fica na ordem normal */ }
  }

  // A categoria mais recente primeiro; dentro de cada uma, a ordem que já vinha.
  function order(items) {
    const recent = read();
    if (!recent.length) return items;
    const weight = (item) => {
      const index = recent.indexOf(clean(item?.category || item?.catégory));
      return index < 0 ? recent.length : index;
    };
    return items.slice().sort((left, right) => weight(left) - weight(right));
  }

  root.document?.addEventListener('doke:detail-ad-data-ready', (event) => {
    const service = event.detail?.data?.service;
    record(service?.category || service?.catégory);
  });

  function clear() {
    try { root.localStorage.removeItem(KEY); } catch (_error) { /* nada guardado */ }
  }

  root.document?.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-interest-clear]');
    if (!button) return;
    clear();
    button.textContent = 'Apagado';
    button.disabled = true;
  });

  const api = Object.freeze({ record, order, clear });
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.KontratServiceInterest = api;
}(typeof window === 'object' ? window : globalThis));
