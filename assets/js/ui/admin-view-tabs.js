// Abas do cabeçalho do admin: uma lista por vez.
// Sem as abas na tela (celular), todas as listas continuam empilhadas.
(function () {
  'use strict';

  var Doke = window.Doke = window.Doke || {};
  Doke.ui = Doke.ui || {};
  if (Doke.ui.adminViews) return;

  function show(view) {
    var tabs = Array.prototype.slice.call(document.querySelectorAll('[data-admin-tab]'));
    if (!tabs.length) return;
    var current = view ||
      (tabs.filter(function (tab) { return tab.classList.contains('is-view-active'); })[0] || tabs[0]).dataset.adminTab;
    var paged = Boolean(tabs[0].getClientRects().length);
    document.querySelectorAll('[data-admin-list]').forEach(function (panel) {
      panel.hidden = paged && panel.dataset.adminList !== current;
    });
    tabs.forEach(function (tab) {
      var active = tab.dataset.adminTab === current;
      tab.classList.toggle('is-view-active', active);
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  document.addEventListener('click', function (event) {
    var tab = event.target.closest('[data-admin-tab]');
    if (!tab) return;
    event.preventDefault();
    show(tab.dataset.adminTab);
  });

  Doke.ui.adminViews = { show: show };
})();
