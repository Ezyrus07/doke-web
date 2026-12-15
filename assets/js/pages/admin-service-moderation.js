(function () {
  'use strict';

  var Doke = window.Doke || (window.Doke = {});
  var root = null;
  var list = null;
  var countNodes = [];
  var queueItems = [];
  var loadPromise = null;
  var observer = null;

  function clean(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function repository() {
    return Doke.repositories && Doke.repositories.serviceModeration || null;
  }

  function showToast(message) {
    var toast = document.querySelector('[data-admin-toast]');
    if (!toast) return;
    toast.textContent = clean(message);
    toast.hidden = false;
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(function () { toast.hidden = true; }, 3600);
  }

  function formatDate(value) {
    var date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return 'Agora';
    return date.toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  function quoteModeLabel(snapshot) {
    var mode = clean(snapshot && snapshot.quoteMode).toLowerCase();
    if (mode === 'custom') return 'Formulário personalizado';
    if (mode === 'disabled') return 'Somente conversa';
    return 'Modelo Kontrat';
  }

  function changeClassLabel(value) {
    var key = clean(value).toLowerCase();
    if (key === 'critical') return 'Alteração crítica';
    if (key === 'minor') return 'Alteração menor';
    return 'Alteração relevante';
  }

  function sourceLabel(value) {
    var key = clean(value).toLowerCase();
    if (key === 'create') return 'Novo anúncio';
    if (key === 'resubmit') return 'Reenvio após ajustes';
    return 'Nova versão';
  }

  function appendText(parent, tag, className, value) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = clean(value);
    parent.appendChild(node);
    return node;
  }

  function createMeta(label, value) {
    var item = document.createElement('div');
    appendText(item, 'dt', '', label);
    appendText(item, 'dd', '', value || 'Não informado');
    return item;
  }

  function createButton(label, action, modifier) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'doke-btn ' + modifier;
    button.dataset.adminServiceReviewAction = action;
    button.textContent = label;
    return button;
  }

  function createCard(item) {
    var snapshot = item && item.snapshot || {};
    var card = document.createElement('article');
    card.className = 'admin-service-review';
    card.dataset.adminServiceReviewCard = '';
    card.dataset.versionId = clean(item.versionId);

    var details = document.createElement('div');
    details.className = 'admin-service-review__details';
    appendText(details, 'h3', 'admin-service-review__title', snapshot.title || item.currentTitle || 'Anúncio sem título');

    var name = clean(item.professionalName);
    var email = clean(item.professionalEmail);
    var identity = name || email || 'Profissional Kontrat';
    if (name && email && name.toLowerCase() !== email.toLowerCase()) identity += ' · ' + email;

    var version = clean(item.versionNumber);
    var origin = sourceLabel(item.source);
    var revision = version && origin === 'Nova versão' ? 'Versão ' + version : origin;
    if (version && origin !== 'Nova versão') revision += ' · v' + version;
    appendText(details, 'p', 'admin-service-review__professional', identity + ' · ' + revision);

    var meta = document.createElement('dl');
    meta.className = 'admin-service-review__meta';
    meta.appendChild(createMeta('Categoria', snapshot.category));
    meta.appendChild(createMeta('Preço', snapshot.priceLabel || snapshot.priceValue || 'Sob orçamento'));
    meta.appendChild(createMeta('Orçamento', quoteModeLabel(snapshot)));
    meta.appendChild(createMeta('Imagens', Array.isArray(snapshot.images) ? String(snapshot.images.length) : '0'));
    meta.appendChild(createMeta('Enviado', formatDate(item.submittedAt)));
    details.appendChild(meta);

    var summary = clean(snapshot.shortDescription || snapshot.description);
    if (summary) appendText(details, 'p', 'admin-service-review__description', summary);

    if (clean(item.currentTitle) && clean(item.currentTitle) !== clean(snapshot.title)) {
      appendText(details, 'p', 'admin-service-review__comparison', 'Título publicado: ' + clean(item.currentTitle));
    }

    var actions = document.createElement('div');
    actions.className = 'admin-service-review__actions';
    var badge = appendText(actions, 'span', 'admin-service-review__badge', changeClassLabel(item.changeClass));
    badge.dataset.tone = clean(item.changeClass) || 'major';
    actions.appendChild(createButton('Analisar anúncio', 'details', 'doke-btn--outline'));

    card.appendChild(details);
    card.appendChild(actions);
    return card;
  }

  function render(items) {
    if (!list) return;
    queueItems = Array.isArray(items) ? items : [];
    list.replaceChildren();
    countNodes.forEach(function (node) { node.textContent = String(queueItems.length); node.hidden = !queueItems.length; });
    if (!queueItems.length) {
      var empty = document.createElement('div');
      empty.className = 'admin-service-review__empty';
      appendText(empty, 'strong', '', 'Nenhum anúncio aguardando análise');
      appendText(empty, 'span', '', 'Novos anúncios e alterações relevantes aparecerão aqui.');
      list.appendChild(empty);
      return;
    }
    queueItems.forEach(function (item) { list.appendChild(createCard(item)); });
  }

  function renderLoading() {
    if (!list) return;
    list.replaceChildren();
    var loading = document.createElement('div');
    loading.setAttribute('role', 'status');
    appendText(loading, 'span', 'admin-hydration__status', 'Carregando anúncios em análise');
    var panel = document.createElement('div');
    panel.className = 'admin-hydration__panel';
    panel.setAttribute('aria-hidden', 'true');
    for (var index = 0; index < 3; index += 1) {
      appendText(panel, 'span', 'doke-skeleton-line', '');
    }
    loading.appendChild(panel);
    list.appendChild(loading);
  }

  function load(force) {
    if (loadPromise && !force) return loadPromise;
    var repo = repository();
    if (!repo || typeof repo.listQueue !== 'function') {
      render([]);
      return Promise.reject(new Error('A autoridade de moderação de anúncios não está disponível.'));
    }
    renderLoading();
    loadPromise = Promise.resolve(repo.listQueue()).then(function (items) {
      render(Array.isArray(items) ? items : []);
      return items;
    }).catch(function (error) {
      render([]);
      showToast(error && error.message || 'Não foi possível carregar os anúncios em análise.');
      throw error;
    }).finally(function () { loadPromise = null; });
    return loadPromise;
  }

  function reviewDetailUrl(versionId) {
    return 'admin-anuncio-revisao.html?version=' + encodeURIComponent(clean(versionId));
  }

  function openReviewPage(versionId) {
    var target = reviewDetailUrl(versionId);
    if (typeof window.DokeNavigate === 'function') {
      return Promise.resolve(window.DokeNavigate(target, { source: 'admin-service-review-queue' }));
    }
    window.location.assign(target);
    return Promise.resolve();
  }


  function bind() {
    document.addEventListener('click', function (event) {
      var actionButton = event.target.closest('[data-admin-service-review-action]');
      if (actionButton) {
        event.preventDefault();
        var card = actionButton.closest('[data-version-id]');
        var versionId = clean(card && card.dataset.versionId);
        var action = clean(actionButton.dataset.adminServiceReviewAction);
        if (!versionId) return;
        if (action === 'details') {
          openReviewPage(versionId).catch(function (error) { showToast(error && error.message || 'Não foi possível abrir a análise.'); });
        }
        return;
      }
    });

    document.addEventListener('doke:service-review-submitted', function () { load(true).catch(function () {}); });
  }

  function observeDashboard() {
    var dashboard = document.querySelector('[data-admin-dashboard]');
    if (!dashboard) return;
    function sync() {
      if (!dashboard.hidden) load().catch(function () {});
    }
    observer = new MutationObserver(sync);
    observer.observe(dashboard, { attributes: true, attributeFilter: ['hidden'] });
    sync();
  }

  function init() {
    root = document.querySelector('[data-admin-service-reviews]');
    list = root;
    countNodes = Array.prototype.slice.call(document.querySelectorAll('[data-admin-stat="service-reviews"]'));
    if (!root) return;
    bind();
    observeDashboard();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
