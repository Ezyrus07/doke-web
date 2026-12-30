(function () {
  'use strict';

  var Doke = window.Doke || (window.Doke = {});
  if (Doke.rolloutGuard && !Doke.rolloutGuard.shouldRun('mobileAppShell')) {
    document.documentElement.classList.remove('doke-mobile-shell-pending');
    document.documentElement.setAttribute('data-doke-mobile-shell', 'disabled');
    Doke.rolloutGuard.mark('mobileAppShell', 'skipped', 'feature-flag-disabled');
    return;
  }

  var PAGE_CONFIG = {
    'inicio.html': { key: 'home', active: 'home', search: true, title: 'Início' },
    '': { key: 'home', active: 'home', search: true, title: 'Início' },
    'resultados.html': { key: 'resultados', active: 'home', search: true, title: 'Resultados', hideSearchBar: true },
    'detalhe-anuncio.html': { key: 'detalhe-anuncio', active: 'home', search: false, title: 'Anúncio', compactSearchButton: true, hideSearchBar: true, hideLocation: true },
    'pedidos.html': { key: 'pedidos', active: 'orders', search: false, title: 'Pedidos', hideSearchBar: true },
    'mensagens.html': { key: 'mensagens', active: 'messages', search: false, title: 'Mensagens' },
    'produtos.html': { key: 'produtos', active: 'products', search: false, title: 'Produtos' },
    'produto.html': { key: 'produto', active: 'products', search: false, title: 'Produto' },
    'comunidade.html': { key: 'comunidade', active: 'communities', search: false, title: 'Comunidade' },
    'comunidade-interna.html': { key: 'comunidade-interna', active: 'communities', search: false, title: 'Comunidade' },
    'perfil.html': { key: 'perfil', active: 'profile', search: false, title: 'Perfil' },
    'meu-perfil.html': { key: 'meu-perfil', active: 'profile', search: false, title: 'Meu perfil' },
    'carteira.html': { key: 'carteira', active: 'wallet', search: false, title: 'Carteira', hideSearchBar: true, hideLocation: true },
    'admin.html': { key: 'admin', active: '', search: false, title: 'Admin', compactSearchButton: true, hideSearchBar: true, hideLocation: true, bottomNav: false },
    'admin-verificacao.html': { key: 'admin-verificacao', active: '', search: false, title: 'Análise de identidade', compactSearchButton: true, hideSearchBar: true, hideLocation: true, bottomNav: false },
    'admin-anuncio-revisao.html': { key: 'admin-anuncio-revisao', active: '', search: false, title: 'Revisão de anúncio', compactSearchButton: true, hideSearchBar: true, hideLocation: true, bottomNav: false },
    'admin-pedidos-operacao.html': { key: 'admin-pedidos-operacao', active: '', search: false, title: 'Operação de pedidos', compactSearchButton: true, hideSearchBar: true, hideLocation: true, bottomNav: false },
    'notificacoes.html': { key: 'notificacoes', active: '', search: false, title: 'Notificações', compactSearchButton: true, hideSearchBar: true, bottomNav: false },
    'novidades.html': { key: 'novidades', active: 'notifications', search: false, title: 'Novidades', bottomNav: false },
    'ajuda.html': { key: 'ajuda', active: '', search: false, title: 'Ajuda', compactSearchButton: true, hideSearchBar: true, hideLocation: true },
    'configuracoes.html': { key: 'configuracoes', active: 'profile', search: false, title: 'Configurações', compactSearchButton: true, hideSearchBar: true, hideLocation: true },
    'tornar-profissional.html': { key: 'tornar-profissional', active: 'profile', search: false, title: 'Tornar-se profissional', compactSearchButton: true, hideSearchBar: true, hideLocation: true },
    'verificacao-profissional.html': { key: 'verificacao-profissional', active: 'profile', search: false, title: 'Verificação profissional', compactSearchButton: true, hideSearchBar: true, hideLocation: true },
    'orcamento.html': { key: 'orcamento', active: 'orders', search: false, title: 'Orçamento' },
    'anunciar-servico.html': { key: 'anunciar-servico', active: 'profile', search: false, title: 'Anunciar serviço', compactSearchButton: true, hideSearchBar: true, hideLocation: true },
    'pagamento-profissional.html': { key: 'pagamento-profissional', active: 'orders', search: false, title: 'Pagamento', compactSearchButton: true, hideSearchBar: true, hideLocation: true },
  };

  /* Fallback-only presentation map. The navigation registry is the canonical runtime owner. */
  var FALLBACK_SHELL_PRESENTATION = {
    resultados: { leading: 'profile', actions: ['search', 'filters'], inlineSearch: 'results' },
    pedidos: { leading: 'profile', actions: ['search'], inlineSearch: 'orders' },
    mensagens: { leading: 'profile', actions: ['search', 'notifications'] },
    notificacoes: { leading: 'profile', actions: ['search', 'filters'], inlineSearch: 'notifications' },
    comunidade: { leading: 'profile', actions: ['search', 'community-code', 'community-create'] },
    'comunidade-interna': { leading: 'back', backHref: 'comunidade.html', actions: ['search'] },
    carteira: { leading: 'profile', actions: ['wallet-search', 'wallet-withdraw'] },
    perfil: { leading: 'profile', actions: ['search-link', 'notifications'] },
    'meu-perfil': { leading: 'profile', actions: ['search-link', 'notifications'] },
    'detalhe-anuncio': { leading: 'back', backHref: 'resultados.html', actions: [] },
    orcamento: { leading: 'back', backHref: 'pedidos.html', actions: [] },
    configuracoes: { leading: 'profile', actions: ['search-link'] },
    'anunciar-servico': { leading: 'back', backHref: 'owner-profile', actions: [] },
    'pagamento-profissional': { leading: 'back', backHref: 'pedidos.html', actions: [] },
    'tornar-profissional': { leading: 'back', backHref: 'owner-profile', actions: [] },
    'verificacao-profissional': { leading: 'back', backHref: 'owner-profile', actions: [] }
  };

  var ICONS = {
    bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.75a4 4 0 0 0-4 4v2.1c0 .7-.24 1.38-.68 1.92L5.9 14.5h12.2l-1.42-1.73a3 3 0 0 1-.68-1.92v-2.1a4 4 0 0 0-4-4Z"></path><path d="M10 17.2a2.3 2.3 0 0 0 4 0"></path></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"></path></svg>',
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"></circle><path d="m20 20-4.2-4.2"></path></svg>',
    mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5a2.8 2.8 0 0 0-2.8 2.8v4.2a2.8 2.8 0 1 0 5.6 0V7.8A2.8 2.8 0 0 0 12 5Z"></path><path d="M7.8 11.4a4.2 4.2 0 1 0 8.4 0"></path><path d="M12 17v2.2"></path><path d="M9.6 19.2h4.8"></path></svg>',
    sliders: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6.5h14"></path><path d="M5 12h14"></path><path d="M5 17.5h14"></path><circle cx="9" cy="6.5" r="1.75"></circle><circle cx="15" cy="12" r="1.75"></circle><circle cx="11" cy="17.5" r="1.75"></circle></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"></rect><path d="m8.5 12 2.5 2.5 4.5-5"></path></svg>',
    communityCode: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect height="15" rx="2.2" width="9" x="8" y="4.5"></rect><path d="M11 8.5h3"></path><path d="M11 11.5h3"></path><circle cx="14" cy="16" r=".7" fill="currentColor" stroke="none"></circle><circle cx="5.4" cy="12" r="1.4"></circle><path d="M6.8 12H10"></path><path d="M8.8 12v1.6"></path></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14"></path><path d="M5 12h14"></path></svg>',
    calendar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="5.5" width="15" height="14" rx="3"></rect><path d="M8 3.75v3.5M16 3.75v3.5M5 10h14"></path></svg>',
    withdraw: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v12"></path><path d="m7 9 5-5 5 5"></path><path d="M5 19h14"></path></svg>',
    chart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19V9"></path><path d="M12 19V5"></path><path d="M19 19v-7"></path></svg>',
    home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"></path><path d="M5.5 9.5V20h13V9.5"></path></svg>',
    orders: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5.5h10"></path><path d="M7 9.5h10"></path><path d="M7 13.5h6"></path><path d="M5 4h14v16H5z"></path></svg>',
    messages: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v10H8l-4 4V6z"></path><path d="M8 10h8"></path><path d="M8 13h5"></path></svg>',
    products: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1 12H6z"></path><path d="M9 9V7a3 3 0 0 1 6 0v2"></path></svg>',
    communities: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="10" r="2.5"></circle><circle cx="16" cy="9" r="2.5"></circle><path d="M3.5 18c.8-2.4 2.8-3.8 5.5-3.8S13.7 15.6 14.5 18"></path><path d="M12.5 18c.6-1.9 2.1-3.1 4.3-3.1 2 0 3.6 1.1 4.2 3.1"></path></svg>',
    profile: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"></circle><path d="M5 19c1.2-3.2 3.7-4.8 7-4.8s5.8 1.6 7 4.8"></path></svg>'
  };

  var SESSION_KEY = 'doke.auth.session.v1';
  var NAVIGATION_REGISTRY = window.DokeNavigationRegistry || null;

  function safeReadJson(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      var parsed = raw ? JSON.parse(raw) : fallback;
      return parsed == null ? fallback : parsed;
    } catch (error) {
      return fallback;
    }
  }

  function normalizeText(value) {
    return String(value || '').trim().replace(/\s+/g, ' ');
  }

  function truncateText(value, maxLength) {
    var text = normalizeText(value);
    if (text.length <= maxLength) return text;
    return text.slice(0, Math.max(1, maxLength - 1)).trimEnd() + '…';
  }

  function navigateTo(href, options) {
    var navigation = Doke.navigation && Doke.navigation.go || window.DokeNavigate;
    if (typeof navigation !== 'function') {
      throw new Error('Kontrat navigation lifecycle is unavailable.');
    }
    return navigation(href, Object.assign({ source: 'mobile-app-shell' }, options || {}));
  }

  function getInitials(value) {
    var parts = normalizeText(value).split(/\s+/).filter(Boolean).slice(0, 2);
    if (!parts.length) return 'K';
    return parts.map(function (part) { return part.charAt(0).toUpperCase(); }).join('');
  }

  function firstName(value) {
    var parts = normalizeText(value || 'Entrar').split(/\s+/).filter(Boolean);
    return truncateText(parts[0] || 'Entrar', 14);
  }

  function currentUser() {
    try {
      if (window.Doke && window.Doke.session && typeof window.Doke.session.getCurrentUser === 'function') {
        var liveUser = window.Doke.session.getCurrentUser();
        if (liveUser) return liveUser;
      }
      if (window.DokeAuth && window.DokeAuth.service && typeof window.DokeAuth.service.getCurrentUser === 'function') {
        var authUser = window.DokeAuth.service.getCurrentUser();
        if (authUser) return authUser;
      }
    } catch (error) {}

    var session = safeReadJson(SESSION_KEY, null);
    return session && session.user && typeof session.user === 'object' ? session.user : null;
  }

  function ownerProfileHref() {
    var user = currentUser();
    if (!user || !user.id) return 'meu-perfil.html';
    if (NAVIGATION_REGISTRY && typeof NAVIGATION_REGISTRY.getOwnerProfileUrl === 'function') {
      return NAVIGATION_REGISTRY.getOwnerProfileUrl(user);
    }
    return user.role === 'professional' ? 'perfil-profissional.html' : 'meu-perfil.html';
  }

  // Nome e endereço são escritos por quem usa: entram como texto, nunca como código.
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (char) { return '&#' + char.charCodeAt(0) + ';'; });
  }

  function accountState() {
    var user = currentUser();
    var logged = Boolean(user && user.id);
    var displayName = logged ? normalizeText(user.name || user.fullName || user.email) : '';
    return {
      logged: logged,
      firstName: logged ? firstName(displayName || 'Usuário Kontrat') : 'Entrar',
      initials: logged ? truncateText(user.initials || user.avatarInitials || getInitials(displayName), 3) : 'K'
    };
  }

  function shellProfileTitle(cfg) {
    var account = accountState();
    if (cfg && cfg.key === 'home') return account.logged ? 'Olá ' + account.firstName : 'Entrar';
    return cfg && cfg.title ? cfg.title : titleFromPageName(cfg && cfg.key || '');
  }

  function pageName() {
    var name = window.location.pathname.split('/').pop() || 'inicio.html';
    return name.indexOf('.') === -1 ? name + '.html' : name;
  }

  function titleFromPageName(key) {
    return key
      .split('-')
      .filter(Boolean)
      .map(function (part) {
        return part.charAt(0).toUpperCase() + part.slice(1);
      })
      .join(' ');
  }

  function config() {
    var name = pageName();
    if (NAVIGATION_REGISTRY && typeof NAVIGATION_REGISTRY.getPageConfig === 'function') {
      var registryConfig = NAVIGATION_REGISTRY.getPageConfig(name);
      if (registryConfig && registryConfig.key) return registryConfig;
    }
    var fallbackKey = name.replace('.html', '');
    return PAGE_CONFIG[name] || { key: fallbackKey, active: '', search: false, title: titleFromPageName(fallbackKey) };
  }

  function usesContextActions(cfg) {
    return Boolean(cfg && !cfg.search && ['pedidos', 'mensagens', 'comunidade', 'comunidade-interna', 'carteira', 'notificacoes', 'perfil'].indexOf(cfg.key) !== -1);
  }

  function shellPresentation(cfg) {
    if (!cfg) return null;
    if (cfg.mobileShell && typeof cfg.mobileShell === 'object') return cfg.mobileShell;
    return FALLBACK_SHELL_PRESENTATION[cfg.key] || null;
  }

  function shellBackHref(presentation) {
    if (!presentation || !presentation.backHref) return 'inicio.html';
    return presentation.backHref === 'owner-profile' ? ownerProfileHref() : presentation.backHref;
  }

  function createShellLeading(cfg) {
    var presentation = shellPresentation(cfg);
    if (presentation && presentation.leading === 'back') {
      return '<a class="doke-mobile-shell__leading doke-mobile-shell__back" href="' + shellBackHref(presentation) + '" aria-label="Voltar">' + ICONS.back + '</a>';
    }
    return [
      '<button class="doke-mobile-shell__leading doke-mobile-shell__profile" type="button" data-shell-profile aria-label="Abrir menu da conta" aria-expanded="false">',
      '  <span class="doke-mobile-shell__avatar">' + escapeHtml(accountState().initials) + '</span>',
      '</button>'
    ].join('');
  }

  function queryValue() {
    var params = new URLSearchParams(window.location.search);
    var q = params.get('q') || params.get('query') || '';
    if (!q) {
      var legacy = document.querySelector('[data-results-search-input], [data-search-input]');
      q = legacy && legacy.value ? legacy.value : '';
    }
    return q;
  }

  function locationLabel() {
    var el = document.querySelector('[data-topbar-location-value], .app-mobile-location-pill__label, .mobile-header-location__value');
    var text = el ? (el.textContent || '').trim() : '';
    // No topo do celular "Adicionar endereço" não cabe inteiro.
    return !text || text === 'Adicionar endereço' ? 'Endereço' : text;
  }

  // Sem reconhecimento de fala no navegador o microfone nem aparece.
  function speechRecognition() {
    return window.SpeechRecognition || window.webkitSpeechRecognition;
  }

  function wireVoiceSearch(shell) {
    var button = shell.querySelector('[data-shell-voice]');
    if (!button) return;
    var input = shell.querySelector('.doke-mobile-shell__input');
    var listening = null;
    button.addEventListener('click', function () {
      if (listening) {
        listening.stop();
        return;
      }
      var Recognition = speechRecognition();
      listening = new Recognition();
      listening.lang = 'pt-BR';
      listening.onresult = function (event) {
        input.value = event.results[0][0].transcript.replace(/[.]$/, '');
        input.form.requestSubmit();
      };
      listening.onerror = function (event) {
        if (event.error === 'aborted') return;
        window.DokeToast?.error?.(event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? 'Permita o uso do microfone para buscar por voz.'
          : 'Não entendi. Tente de novo.');
      };
      listening.onend = function () {
        listening = null;
        button.setAttribute('aria-pressed', 'false');
      };
      button.setAttribute('aria-pressed', 'true');
      listening.start();
    });
  }

  function clickFirst(selector) {
    var nodes = Array.prototype.slice.call(document.querySelectorAll(selector));
    var node = nodes.find(function (candidate) {
      if (!candidate || candidate.disabled) return false;
      if (candidate.getAttribute('aria-hidden') === 'true') return false;
      var rect = candidate.getBoundingClientRect ? candidate.getBoundingClientRect() : { width: 1, height: 1 };
      var style = window.getComputedStyle ? window.getComputedStyle(candidate) : null;
      return (!style || style.display !== 'none' && style.visibility !== 'hidden') && rect.width >= 0 && rect.height >= 0;
    }) || nodes[0];

    if (!node) return false;

    node.dispatchEvent(new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      view: window
    }));
    return true;
  }

  function dispatchShellAction(name, trigger) {
    document.dispatchEvent(new CustomEvent('doke:mobile-shell-action', {
      detail: { action: name, trigger: trigger }
    }));
  }

  function toggleBodyClass(className) {
    document.body.classList.toggle(className);
  }

  function openHomeFiltersDirect() {
    if (window.DokeHomeFiltersApi && typeof window.DokeHomeFiltersApi.open === 'function') {
      window.DokeHomeFiltersApi.open('tabs');
      return true;
    }

    var panel = document.querySelector('[data-more-filters-panel]');
    var toggle = document.querySelector('[data-more-filters-toggle]');
    if (!panel) return false;

    panel.hidden = false;
    panel.removeAttribute('hidden');
    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
    document.body.classList.remove('home-search-overlay-active', 'mobile-search-active');
    document.body.classList.add('home-filter-sheet-open');
    if (toggle) toggle.setAttribute('aria-expanded', 'true');
    dispatchShellAction('filters');
    return true;
  }

  function openResultsFiltersDirect() {
    var panel = document.querySelector('[data-results-pane="filters"]');
    var backdrop = document.querySelector('[data-results-filters-backdrop]');
    if (!panel) return false;

    panel.hidden = false;
    panel.removeAttribute('hidden');
    panel.setAttribute('aria-hidden', 'false');
    if (backdrop) {
      backdrop.hidden = false;
      backdrop.removeAttribute('hidden');
    }
    document.body.classList.add('results-filters-open');
    dispatchShellAction('filters');
    return true;
  }

  function openCanonicalDrawerDirect() {
    var apis = [
      window.DokeCanonicalDrawerOpen,
      window.DokeStandardMobileDrawerOpen,
      window.DokeOpenHomeDrawerDirect,
      window.DokeHomeDrawerHardOpen
    ];

    for (var index = 0; index < apis.length; index += 1) {
      if (typeof apis[index] === 'function' && apis[index]()) {
        dispatchShellAction('profile-menu');
        return true;
      }
    }

    return false;
  }

  function hasCanonicalDrawerAuthority() {
    return Boolean(
      document.querySelector('[data-mobile-drawer-authority="canonical"]') ||
      window.DokeCanonicalDrawerOpen ||
      window.DokeStandardMobileDrawerOpen
    );
  }

  function openDrawerElementDirect() {
    if (hasCanonicalDrawerAuthority()) return false;

    var drawer = document.querySelector('[data-mobile-home-drawer], .home-mobile-drawer, [data-mobile-drawer]');
    if (!drawer) return false;

    drawer.hidden = false;
    drawer.removeAttribute('hidden');
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    drawer.setAttribute('data-mobile-drawer-state', 'open');
    document.body.classList.add('mobile-home-drawer-open', 'doke-mobile-drawer-open');
    document.body.classList.remove('home-filter-sheet-open', 'home-inline-filters-open', 'home-mobile-filters-open');
    document.querySelectorAll('[data-mobile-home-menu-open], [data-home-profile-menu-toggle], [data-shell-profile]').forEach(function (trigger) {
      trigger.setAttribute('aria-expanded', 'true');
    });
    dispatchShellAction('profile-menu');
    return true;
  }

  function openMobileDrawerDirect() {
    if (openCanonicalDrawerDirect()) return true;
    if (hasCanonicalDrawerAuthority()) return false;

    if (openDrawerElementDirect()) return true;

    if (clickFirst('[data-mobile-home-menu-open], [data-mobile-menu-open], [data-drawer-open], .mobile-toggle')) return true;

    var drawer = document.querySelector('[data-mobile-home-drawer], .home-mobile-drawer, [data-mobile-drawer]');
    if (drawer) {
      drawer.hidden = false;
      drawer.removeAttribute('hidden');
      drawer.classList.add('is-open');
      drawer.setAttribute('aria-hidden', 'false');
      document.body.classList.add('mobile-home-drawer-open', 'doke-mobile-drawer-open');
      dispatchShellAction('profile-menu');
      return true;
    }

    return false;
  }

  function createShellSearchDisclosure() {
    return '<button class="doke-mobile-shell__quick-action" type="button" data-shell-search-trigger aria-expanded="false" aria-controls="doke-shell-inline-search" aria-label="Abrir busca">' + ICONS.search + '</button>';
  }

  function createShellInlineSearch(cfg) {
    var presentation = shellPresentation(cfg);
    var inlineSearchMode = presentation && presentation.inlineSearch ? presentation.inlineSearch : '';
    if (!inlineSearchMode && (!cfg || !cfg.compactSearchButton || presentation)) return '';
    var modeAttr = inlineSearchMode ? ' data-shell-inline-search-mode="' + inlineSearchMode + '"' : '';
    var placeholder = { notifications: 'Buscar notificação', orders: 'Buscar pedido' }[inlineSearchMode] || 'Buscar';
    return [
      '<form id="doke-shell-inline-search" class="doke-mobile-shell__inline-search" action="resultados.html" role="search" data-shell-inline-search' + modeAttr + ' autocomplete="off" hidden>',
      '  <label class="doke-mobile-shell__inline-field" for="doke-shell-inline-search-input">',
      '    <span class="doke-mobile-shell__inline-label">Buscar</span>',
      '    <input id="doke-shell-inline-search-input" class="doke-mobile-shell__inline-input" type="search" name="q" placeholder="' + placeholder + '" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">',
      '  </label>',
      '</form>'
    ].join('');
  }

  function createShellSearchButton() {
    return '<button class="doke-mobile-shell__quick-action" type="button" data-shell-search-trigger aria-label="Focar busca">' + ICONS.search + '</button>';
  }

  function createShellAction(name, cfg) {
    if (name === 'search') return shellPresentation(cfg) && shellPresentation(cfg).inlineSearch ? createShellSearchDisclosure() : createShellSearchButton();
    if (name === 'search-link') return '<a class="doke-mobile-shell__quick-action" href="resultados.html" aria-label="Buscar">' + ICONS.search + '</a>';
    if (name === 'notifications') return '<a class="doke-mobile-shell__quick-action" href="notificacoes.html" aria-label="Notificações">' + ICONS.bell + '</a>';
    if (name === 'filters') return '<button class="doke-mobile-shell__quick-action" type="button" data-shell-filter aria-label="Abrir filtros">' + ICONS.sliders + '</button>';
    if (name === 'community-code') return '<button class="doke-mobile-shell__quick-action" type="button" data-community-code-shell aria-controls="community-code-modal" aria-expanded="false" aria-haspopup="dialog" aria-label="Entrar por código">' + ICONS.communityCode + '</button>';
    if (name === 'community-create') return '<button class="doke-mobile-shell__quick-action" type="button" data-community-create-shell aria-controls="community-create-view" aria-expanded="false" aria-haspopup="dialog" aria-label="Criar comunidade">' + ICONS.plus + '</button>';
    // Item alugado não vai para o carrinho, e lá o anúncio já começa como aluguel.
    var renting = new URLSearchParams(window.location.search).get('ver') === 'aluguel';
    if (name === 'store-cart') return renting ? '' : '<a class="doke-mobile-shell__quick-action" href="produtos.html?ver=carrinho" aria-label="Carrinho"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.4 11h10.2L20 7H6"></path><circle cx="9.5" cy="19.5" r="1.3"></circle><circle cx="17" cy="19.5" r="1.3"></circle></svg></a>';
    if (name === 'store-sell') return '<a class="doke-mobile-shell__sell doke-btn doke-btn--success" href="vender-produto.html' + (renting ? '?tipo=aluguel' : '') + '">Anunciar</a>';
    if (name === 'wallet-search') return '<button class="doke-mobile-shell__quick-action" type="button" data-wallet-shell-search aria-label="Buscar no extrato">' + ICONS.search + '</button>';
    if (name === 'wallet-withdraw') return '<button class="doke-mobile-shell__quick-action" type="button" data-wallet-shell-withdraw aria-label="Sacar saldo">' + ICONS.withdraw + '</button>';
    return '';
  }

  function createQuickActions(cfg) {
    var presentation = shellPresentation(cfg);
    if (presentation) {
      return presentation.actions.map(function (name) {
        return createShellAction(name, cfg);
      }).join('');
    }

    if (!usesContextActions(cfg)) {
      var baseActions = [];

      if (cfg && cfg.compactSearchButton) {
        baseActions.push(createShellSearchDisclosure());
      }

      if (!cfg || !cfg.hideLocation) {
        baseActions.push(
          '    <button class="doke-mobile-shell__location" type="button" data-shell-location aria-label="Selecionar localização">',
          '      <span class="doke-mobile-shell__location-dot" aria-hidden="true"></span>',
          '      <span class="doke-mobile-shell__location-label" data-topbar-location-value data-location-fallback="Endereço">' + escapeHtml(locationLabel()) + '</span>',
          '    </button>'
        );
      }

      if (!isAdminPage(cfg)) {
        baseActions.push(
          '    <a class="doke-mobile-shell__notification" href="notificacoes.html" aria-label="Abrir notificações">' + ICONS.bell + '</a>'
        );
      }

      return baseActions.join('');
    }

    return '';
  }

  function isAdminPage(cfg) {
    return Boolean(cfg && String(cfg.key).indexOf('admin') === 0);
  }

  function shellActionCount(cfg) {
    var presentation = shellPresentation(cfg);
    if (presentation) return presentation.actions.length;
    if (cfg && cfg.compactSearchButton && cfg.hideLocation && !usesContextActions(cfg)) return isAdminPage(cfg) ? 1 : 2;
    return null;
  }

  function shellActionsClass(cfg) {
    var count = shellActionCount(cfg);
    var className = 'doke-mobile-shell__actions';
    if (count === 0) return className + ' doke-mobile-shell__actions--empty';
    if (count === 1) return className + ' doke-mobile-shell__actions--single';
    if (count === 2) return className + ' doke-mobile-shell__actions--compact';
    if (count === 3) return className + ' doke-mobile-shell__actions--triple';
    return className;
  }

  function createShell(cfg) {
    var shell = document.createElement('div');
    var actionsClass = shellActionsClass(cfg);
    shell.className = 'doke-mobile-shell';
    shell.setAttribute('data-doke-mobile-shell', '');
    shell.innerHTML = [
      '<header class="doke-mobile-shell__topbar" aria-label="Cabeçalho mobile global">',
      createShellLeading(cfg),
      '  <span class="doke-mobile-shell__title doke-mobile-shell__hello" data-shell-title>' + escapeHtml(shellProfileTitle(cfg)) + '</span>',
      '  <div class="' + actionsClass + '" data-shell-context-actions>',
      createQuickActions(cfg),
      '  </div>',
      '</header>',
      createShellInlineSearch(cfg),
      (cfg.hideSearchBar ? '' : [
        '<form class="doke-mobile-shell__search" action="resultados.html" role="search" data-shell-search autocomplete="off">',
        '  <button class="doke-mobile-shell__search-button" type="submit" aria-label="Buscar serviço">' + ICONS.search + '</button>',
        '  <label class="doke-mobile-shell__field" for="doke-shell-search-input">',
        '    <input id="doke-shell-search-input" class="doke-mobile-shell__input" type="search" name="q" aria-label="Buscar serviços" placeholder="Ex: Pintor, Encanador..." autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">',
        '  </label>',
        (speechRecognition() ? '  <button class="doke-mobile-shell__voice" type="button" data-shell-voice aria-label="Buscar por voz" aria-pressed="false">' + ICONS.mic + '</button>' : ''),
        '  <button class="doke-mobile-shell__filter" type="button" data-shell-filter aria-label="Abrir filtros">' + ICONS.sliders + '</button>',
        '</form>'
      ].join(''))
    ].join('');

    var input = shell.querySelector('.doke-mobile-shell__input');
    if (input) input.value = queryValue();

    function syncAccountSurface() {
      var account = accountState();
      var avatar = shell.querySelector('.doke-mobile-shell__avatar');
      var hello = shell.querySelector('.doke-mobile-shell__hello');
      if (avatar) avatar.textContent = account.initials;
      if (hello) hello.textContent = shellProfileTitle(cfg);
    }

    syncAccountSurface();
    ['doke:auth-session-change', 'doke:auth-surface-ready'].forEach(function (eventName) {
      document.addEventListener(eventName, syncAccountSurface);
    });
    window.addEventListener('storage', function (event) {
      if (!event || event.key === SESSION_KEY) syncAccountSurface();
    });

    var profileTrigger = shell.querySelector('[data-shell-profile]');
    if (profileTrigger) {
      profileTrigger.addEventListener('click', function (event) {
        if (openMobileDrawerDirect()) {
          event.preventDefault();
          event.stopPropagation();
        }
      });
    }
    window.Doke?.syncHeaderLocation?.();
    wireVoiceSearch(shell);

    var locationButton = shell.querySelector('[data-shell-location]');
    if (locationButton) {
      locationButton.addEventListener('click', function () {
        clickFirst('[data-location-trigger]');
      });
    }

    function triggerPageSearch() {
      var pageCfg = config();

      if (pageCfg.key === 'pedidos') {
        return clickFirst('[data-orders-mobile-search-toggle], .orders-page-header__search-toggle, .orders-header-search__icon');
      }

      if (pageCfg.key === 'notificacoes') {
        var notificationsSearch = document.querySelector('[data-notifications-search]');
        if (notificationsSearch && typeof notificationsSearch.focus === 'function') {
          notificationsSearch.focus();
          return true;
        }
        return false;
      }

      if (pageCfg.key === 'mensagens') {
        dispatchShellAction('search');
        return true;
      }

      if (pageCfg.key === 'comunidade') {
        if (clickFirst('[data-community-mobile-search-toggle], .communities-mobile-header .orders-page-header__search-toggle')) return true;
        dispatchShellAction('search');
        return true;
      }

      if (pageCfg.key === 'comunidade-interna') {
        var communitySearch = document.querySelector('[data-community-search-input]');
        if (communitySearch && typeof communitySearch.focus === 'function') {
          communitySearch.focus();
          return true;
        }
        dispatchShellAction('search');
        return true;
      }

      return clickFirst('[data-mobile-search-toggle], [data-search-toggle]');
    }

    function triggerPageFilters() {
      var pageCfg = config();

      if (pageCfg.key === 'home') {
        if (openHomeFiltersDirect()) return true;
        if (window.DokeMoreServicesRepair && typeof window.DokeMoreServicesRepair.open === 'function') {
          window.DokeMoreServicesRepair.open();
          return true;
        }
        if (clickFirst('[data-more-filters-toggle]')) return true;
      }

      if (pageCfg.key === 'resultados') {
        if (clickFirst('[data-results-filters-open]')) return true;
        if (openResultsFiltersDirect()) return true;
      }

      if (pageCfg.key === 'notificacoes') {
        if (window.DokeNotificationsPanels && typeof window.DokeNotificationsPanels.toggleFilters === 'function') {
          window.DokeNotificationsPanels.toggleFilters();
          return true;
        }
        if (clickFirst('[data-notifications-filters-toggle]')) return true;
      }
      if (pageCfg.key === 'mensagens') {
        dispatchShellAction('filters');
        return true;
      }

      return clickFirst('[data-shell-filter-target], [data-home-search-filter], [data-home-search-filter-toggle], [data-filter-toggle], [data-orders-filter-toggle], [data-notifications-filters-toggle]');
    }

    function triggerPageSelect() {
      var pageCfg = config();
      if (pageCfg.key === 'pedidos') {
        if (window.DokeOrdersActionPanels && typeof window.DokeOrdersActionPanels.toggleSelect === 'function') {
          window.DokeOrdersActionPanels.toggleSelect();
          return true;
        }
        if (clickFirst('[data-orders-select-toggle]')) return true;
      }
      if (pageCfg.key === 'notificacoes') {
        if (window.DokeNotificationsPanels && typeof window.DokeNotificationsPanels.toggleSelect === 'function') {
          window.DokeNotificationsPanels.toggleSelect();
          return true;
        }
        if (clickFirst('[data-notifications-select-toggle]')) return true;
      }
      if (pageCfg.key === 'mensagens' || pageCfg.key === 'comunidade-interna') {
        dispatchShellAction('select');
        return true;
      }
      return clickFirst('[data-orders-select-toggle], [data-notifications-select-toggle], [data-select-toggle], [data-bulk-select-toggle]');
    }

    var shellInlineSearch = shell.querySelector('[data-shell-inline-search]');
    var shellInlineSearchInput = shell.querySelector('.doke-mobile-shell__inline-input');
    var shellSearchButton = shell.querySelector('[data-shell-search-trigger]');
    var shellInlineSearchMode = shellInlineSearch ? (shellInlineSearch.getAttribute('data-shell-inline-search-mode') || '') : '';

    // Notificações e Pedidos filtram a própria lista: o campo do topo repete o texto no campo da página.
    var pageSearchSelector = { notifications: '[data-notifications-search]', orders: '#orders-mobile-search' }[shellInlineSearchMode];

    function syncPageInlineSearch() {
      if (!pageSearchSelector || !shellInlineSearchInput) return false;
      var target = document.querySelector(pageSearchSelector);
      if (!target) return false;
      if (target.value !== shellInlineSearchInput.value) target.value = shellInlineSearchInput.value;
      try {
        target.dispatchEvent(new Event('input', { bubbles: true }));
      } catch (error) {}
      return true;
    }

    function resultsInlineSearchTarget(value) {
      var params;
      try {
        params = new URLSearchParams(window.location.search || '');
      } catch (error) {
        params = new URLSearchParams();
      }
      if (value) params.set('q', value);
      else params.delete('q');
      var query = params.toString();
      return 'resultados.html' + (query ? '?' + query : '');
    }

    function submitResultsInlineSearch(value) {
      if (shellInlineSearchMode !== 'results') return false;
      var target = document.querySelector('[data-results-search-input]');
      var form = document.querySelector('[data-results-search-form]');
      if (!target || !form) return false;
      if (target.value !== value) target.value = value;
      try {
        target.dispatchEvent(new Event('input', { bubbles: true }));
      } catch (error) {}
      if (typeof form.requestSubmit === 'function') {
        form.requestSubmit();
        return true;
      }
      try {
        return form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      } catch (error) {
        return false;
      }
    }

    function setShellInlineSearchExpanded(expanded, restoreFocus) {
      if (!shellInlineSearch || !shellSearchButton) return;
      shell.classList.toggle('is-search-expanded', expanded);
      shellInlineSearch.classList.toggle('is-expanded', expanded);
      shellInlineSearch.hidden = !expanded;
      shellSearchButton.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      if (expanded) {
        document.body.setAttribute('data-shell-inline-search-expanded', 'true');
        window.setTimeout(function () { shellInlineSearchInput && shellInlineSearchInput.focus(); }, 0);
      } else {
        document.body.removeAttribute('data-shell-inline-search-expanded');
        if (restoreFocus && typeof shellSearchButton.focus === 'function') shellSearchButton.focus();
      }
    }

    if (shellSearchButton) {
      shellSearchButton.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        if (!shellInlineSearch || !shellInlineSearchInput) {
          if (triggerPageSearch()) return;
          navigateTo('resultados.html');
          return;
        }
        var isOpen = shellInlineSearch.classList.contains('is-expanded');
        var value = shellInlineSearchInput.value.trim();
        if (pageSearchSelector) {
          if (!isOpen) setShellInlineSearchExpanded(true);
          else syncPageInlineSearch();
          return;
        }
        if (shellInlineSearchMode === 'results') {
          if (!isOpen) {
            setShellInlineSearchExpanded(true);
            return;
          }
          if (value) {
            if (submitResultsInlineSearch(value)) return;
            navigateTo(resultsInlineSearchTarget(value));
          }
          return;
        }
        if (isOpen && value) {
          navigateTo('resultados.html?q=' + encodeURIComponent(value));
          return;
        }
        setShellInlineSearchExpanded(true);
      });
    }

    if (shellInlineSearch && shellInlineSearchInput) {
      if (pageSearchSelector) {
        var pageSearchInput = document.querySelector(pageSearchSelector);
        shellInlineSearchInput.value = pageSearchInput ? pageSearchInput.value : '';
        shellInlineSearchInput.addEventListener('input', syncPageInlineSearch);
      } else {
        shellInlineSearchInput.value = queryValue();
      }
      shellInlineSearch.addEventListener('submit', function (event) {
        event.preventDefault();
        if (pageSearchSelector) {
          syncPageInlineSearch();
          return;
        }
        var value = shellInlineSearchInput.value.trim();
        if (!value) return;
        if (shellInlineSearchMode === 'results') {
          if (submitResultsInlineSearch(value)) return;
          navigateTo(resultsInlineSearchTarget(value));
          return;
        }
        navigateTo('resultados.html?q=' + encodeURIComponent(value));
      });
      shellInlineSearchInput.addEventListener('keydown', function (event) {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        setShellInlineSearchExpanded(false, true);
      });
      document.addEventListener('click', function (event) {
        if (!shell.contains(event.target)) return;
        if (event.target.closest('[data-shell-search-trigger], [data-shell-inline-search]')) return;
        if (!shellInlineSearchInput.value.trim()) setShellInlineSearchExpanded(false);
      });
    }

    shell.addEventListener('click', function (event) {
      var filterTarget = event.target.closest('[data-shell-filter]');
      if (!filterTarget || !shell.contains(filterTarget)) return;
      event.preventDefault();
      if (config().key === 'home') {
        event.stopPropagation();
        event.stopImmediatePropagation && event.stopImmediatePropagation();
        if (openHomeFiltersDirect()) return;
      } else if (triggerPageFilters()) {
        return;
      }
      dispatchShellAction('filters');
    });

    shell.addEventListener('pointerdown', function (event) {
      var filterTarget = event.target.closest('[data-shell-filter]');
      if (filterTarget && shell.contains(filterTarget) && config().key === 'home') event.stopPropagation();
    }, true);

    shell.addEventListener('click', function (event) {
      var selectTarget = event.target.closest('[data-shell-select]');
      if (!selectTarget || !shell.contains(selectTarget)) return;
      event.preventDefault();
      triggerPageSelect();
    });

    var communityCodeButton = shell.querySelector('[data-community-code-shell]');
    if (communityCodeButton) {
      communityCodeButton.addEventListener('click', function () {
        dispatchShellAction('community-code', communityCodeButton);
      });
    }

    var communityCreateButton = shell.querySelector('[data-community-create-shell]');
    if (communityCreateButton) {
      communityCreateButton.addEventListener('click', function () {
        dispatchShellAction('community-create', communityCreateButton);
      });
    }

    var walletSearchButton = shell.querySelector('[data-wallet-shell-search]');
    if (walletSearchButton) {
      walletSearchButton.addEventListener('click', function (event) {
        event.preventDefault();
        if (clickFirst('[data-wallet-view-toggle="overview"]')) {
          window.setTimeout(function () {
            var input = document.querySelector('[data-wallet-statement-search]');
            var filters = input && input.closest('details');
            if (filters) filters.open = true;
            input && input.focus && input.focus({ preventScroll: true });
            document.getElementById('wallet-statement-title')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
          }, 0);
          return;
        }
        dispatchShellAction('search');
      });
    }

    var walletWithdrawButton = shell.querySelector('[data-wallet-shell-withdraw]');
    if (walletWithdrawButton) {
      walletWithdrawButton.addEventListener('click', function (event) {
        event.preventDefault();
        if (clickFirst('[data-wallet-open-withdraw]')) return;
        dispatchShellAction('wallet-withdraw');
      });
    }

    shell.querySelectorAll('[data-wallet-shell-view]').forEach(function (button) {
      button.addEventListener('click', function (event) {
        event.preventDefault();
        var view = button.getAttribute('data-wallet-shell-view');
        if (view && clickFirst('[data-wallet-view-toggle="' + view + '"]')) return;
        dispatchShellAction('wallet-' + (view || 'view'));
      });
    });

    var agendaButton = shell.querySelector('[data-shell-agenda]');
    if (agendaButton) {
      agendaButton.addEventListener('click', function () {
        if (document.body && document.body.dataset.page === 'pedidos' && window.DokeOrdersAgenda && typeof window.DokeOrdersAgenda.toggle === 'function') {
          window.DokeOrdersAgenda.toggle();
          return;
        }
        clickFirst('[data-orders-agenda-toggle]');
      });
    }
    var shellSearchForm = shell.querySelector('[data-shell-search]');
    if (shellSearchForm && input) {
      shellSearchForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var value = input.value.trim();
        if (!value) return;
        navigateTo('resultados.html?q=' + encodeURIComponent(value));
      });
    }

    return shell;
  }

  function hasBottomNav(cfg) {
    return !(cfg && cfg.bottomNav === false);
  }

  function bottomNavItems() {
    if (NAVIGATION_REGISTRY && typeof NAVIGATION_REGISTRY.getItemsForSurface === 'function') {
      return NAVIGATION_REGISTRY.getItemsForSurface('mobile-bottom').map(function (entry) {
        return [
          entry.id,
          entry.id === 'profile' ? ownerProfileHref() : (entry.mobileBottomHref || entry.href),
          entry.shortLabel || entry.label,
          ICONS[entry.icon] || ICONS[entry.id] || ICONS.home
        ];
      });
    }

    return [
      ['home', 'inicio.html', 'Início', ICONS.home],
      ['products', 'produtos.html', 'Produtos', ICONS.products],
      ['orders', 'pedidos.html', 'Pedidos', ICONS.orders],
      ['messages', 'mensagens.html', 'Mensagens', ICONS.messages],
      ['profile', ownerProfileHref(), 'Perfil', ICONS.profile]
    ];
  }

  function createNav(cfg) {
    var items = bottomNavItems();
    var nav = document.createElement('nav');
    nav.className = 'doke-mobile-bottom-nav';
    nav.setAttribute('aria-label', 'Navegação principal mobile');
    nav.setAttribute('data-doke-mobile-bottom-nav', '');
    nav.innerHTML = items.map(function (item) {
      var active = item[0] === cfg.active ? ' aria-current="page"' : '';
      return '<a class="doke-mobile-bottom-nav__item doke-mobile-bottom-nav__item--' + item[0] + '" href="' + item[1] + '"' + active + '><span class="doke-mobile-bottom-nav__icon" aria-hidden="true">' + item[3] + '</span><span class="doke-mobile-bottom-nav__label">' + item[2] + '</span></a>';
    }).join('');
    return nav;
  }

  function removeExistingShell() {
    var shell = document.querySelector('body > [data-doke-mobile-shell], body > .doke-mobile-shell');
    var nav = document.querySelector('body > [data-doke-mobile-bottom-nav], body > .doke-mobile-bottom-nav');
    if (shell) shell.remove();
    if (nav) nav.remove();
  }

  function isMobileShellViewport() {
    try {
      return window.matchMedia('(max-width: 560px), ((hover: none) and (pointer: coarse) and (max-device-width: 560px))').matches;
    } catch (error) {
      var width = window.innerWidth || document.documentElement.clientWidth || 0;
      var touchPhone = false;
      try {
        touchPhone = navigator.maxTouchPoints > 0 && window.screen && Math.min(window.screen.width || 0, window.screen.height || 0) <= 560;
      } catch (innerError) {}
      return width <= 560 || touchPhone;
    }
  }

  function teardownForNonMobileViewport() {
    removeExistingShell();
    document.body.classList.remove('doke-mobile-shell-mounted');
    document.body.removeAttribute('data-shell-page');
    document.body.removeAttribute('data-shell-search');
    document.body.removeAttribute('data-shell-bottom-nav');
    document.body.removeAttribute('data-shell-inline-search-expanded');
    document.documentElement.classList.remove('doke-mobile-shell-pending', 'doke-mobile-shell-ready');
    document.documentElement.setAttribute('data-doke-mobile-shell', 'viewport-disabled');
  }

  function render() {
    if (!isMobileShellViewport()) {
      teardownForNonMobileViewport();
      return;
    }

    var cfg = config();
    removeExistingShell();
    document.body.setAttribute('data-shell-page', cfg.key);
    document.body.setAttribute('data-shell-search', cfg.search && !cfg.hideSearchBar ? 'true' : 'false');
    document.body.setAttribute('data-shell-bottom-nav', hasBottomNav(cfg) ? 'true' : 'false');
    document.body.removeAttribute('data-shell-inline-search-expanded');
    document.body.classList.add('doke-mobile-shell-mounted');
    document.documentElement.removeAttribute('data-doke-mobile-shell');
    document.body.prepend(createShell(cfg));
    window.Doke?.syncOperationalBadges?.();
    if (hasBottomNav(cfg)) {
      document.body.appendChild(createNav(cfg));
    }
    document.documentElement.classList.remove('doke-mobile-shell-pending');
    document.documentElement.classList.add('doke-mobile-shell-ready');
  }

  function mount() {
    render();
  }

  window.DokeMobileAppShell = window.DokeMobileAppShell || {};
  window.DokeMobileAppShell.refresh = render;

  document.addEventListener('doke:route-ready', render);
  window.addEventListener('resize', render, { passive: true });
  window.addEventListener('orientationchange', render, { passive: true });

  if (document.body) {
    mount();
  } else {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  }
}());


/* Mobile shell sidebar fallback close contract. */
(function () {
  document.addEventListener('click', function (event) {
    if (!document.body.classList.contains('sidebar-open')) return;
    if (!event.target.closest('[data-sidebar-scrim], .mobile-scrim')) return;
    document.body.classList.remove('sidebar-open');
    var sidebar = document.querySelector('.app-shell > .sidebar, [data-shell-sidebar], .sidebar');
    var scrim = document.querySelector('[data-sidebar-scrim], .mobile-scrim');
    if (sidebar) sidebar.setAttribute('aria-hidden', 'true');
    if (scrim) scrim.setAttribute('aria-hidden', 'true');
  }, true);

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (!document.body.classList.contains('sidebar-open')) return;
    document.body.classList.remove('sidebar-open');
  });
}());
