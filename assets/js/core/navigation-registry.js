/* Doke navigation registry.
 * Responsibility: define one route-to-section contract shared by desktop sidebar,
 * mobile/tablet drawer and phone bottom navigation.
 */
(function () {
  'use strict';

  if (window.DokeNavigationRegistry) return;

  var NAV_ITEMS = [
    {
      id: 'home',
      label: 'Início',
      shortLabel: 'Início',
      href: 'inicio.html',
      icon: 'home',
      drawerIcon: 'home',
      sidebarClass: 'home',
      group: 'principal',
      surfaces: ['desktop-sidebar', 'mobile-drawer', 'mobile-bottom'],
      activePaths: ['/', '/inicio.html', '/resultados.html', '/detalhe-anuncio.html']
    },
    {
      id: 'products',
      label: 'Produtos',
      shortLabel: 'Produtos',
      href: 'produtos.html',
      icon: 'products',
      drawerIcon: 'products',
      sidebarClass: 'products',
      group: 'principal',
      surfaces: ['desktop-sidebar', 'mobile-drawer', 'mobile-bottom'],
      activePaths: ['/produtos.html', '/produto.html']
    },
    {
      id: 'orders',
      label: 'Pedidos',
      shortLabel: 'Pedidos',
      href: 'pedidos.html',
      icon: 'orders',
      drawerIcon: 'orders',
      sidebarClass: 'orders',
      group: 'principal',
      badgeKey: 'orders',
      surfaces: ['desktop-sidebar', 'mobile-drawer', 'mobile-bottom'],
      activePaths: ['/pedidos.html', '/orcamento.html', '/pagamento-profissional.html']
    },
    {
      id: 'messages',
      label: 'Mensagens',
      shortLabel: 'Mensagens',
      href: 'mensagens.html',
      icon: 'messages',
      drawerIcon: 'messages',
      sidebarClass: 'messages',
      group: 'principal',
      badgeKey: 'messages',
      surfaces: ['desktop-sidebar', 'mobile-drawer', 'mobile-bottom'],
      activePaths: ['/mensagens.html']
    },
    {
      id: 'notifications',
      label: 'Notificações',
      shortLabel: 'Notif.',
      href: 'notificacoes.html',
      icon: 'notifications',
      drawerIcon: 'notifications',
      sidebarClass: 'notifications',
      group: 'principal',
      badgeKey: 'notifications',
      surfaces: ['desktop-sidebar', 'mobile-drawer'],
      activePaths: ['/notificacoes.html', '/novidades.html']
    },
    {
      id: 'communities',
      label: 'Comunidade',
      shortLabel: 'Comun.',
      href: 'comunidade.html',
      icon: 'communities',
      drawerIcon: 'community',
      sidebarClass: 'communities',
      group: 'principal',
      surfaces: ['desktop-sidebar', 'mobile-drawer'],
      activePaths: ['/comunidade.html', '/comunidade-interna.html']
    },
    {
      id: 'profile',
      label: 'Meu perfil',
      shortLabel: 'Perfil',
      href: 'meu-perfil.html',
      mobileBottomHref: 'meu-perfil.html',
      icon: 'profile',
      drawerIcon: 'profile',
      sidebarClass: 'profile',
      group: 'account',
      surfaces: ['desktop-sidebar', 'mobile-drawer', 'mobile-bottom'],
      activePaths: ['/perfil.html', '/meu-perfil.html', '/perfil-cliente.html', '/perfil-profissional.html', '/tornar-profissional.html', '/verificacao-profissional.html', '/anunciar-servico.html']
    },
    {
      id: 'wallet',
      label: 'Carteira',
      shortLabel: 'Carteira',
      href: 'carteira.html',
      icon: 'wallet',
      drawerIcon: 'wallet',
      sidebarClass: 'wallet',
      group: 'account',
      // Entra por Pedidos (lado Me pediram) e por Configurações; não ocupa o menu.
      surfaces: [],
      activePaths: ['/carteira.html']
    },
    {
      id: 'admin',
      label: 'Admin',
      shortLabel: 'Admin',
      href: 'admin.html',
      icon: 'shield',
      drawerIcon: 'shield',
      sidebarClass: 'admin',
      group: 'account',
      surfaces: ['desktop-sidebar'],
      activePaths: ['/admin.html', '/admin-verificacao.html', '/admin-anuncio-revisao.html', '/admin-pedidos-operacao.html'],
      access: { roles: ['admin', 'support'], flags: ['isMockSupport', 'mockSupport'] }
    },
    {
      id: 'settings',
      label: 'Configurações',
      shortLabel: 'Config.',
      href: 'configuracoes.html',
      icon: 'settings',
      drawerIcon: 'settings',
      sidebarClass: 'settings',
      group: 'account',
      surfaces: ['desktop-sidebar', 'mobile-drawer'],
      activePaths: ['/configuracoes.html']
    }
  ];

  var PAGE_CONFIGS = {
    '': { key: 'home', search: true, title: 'Início' },
    'inicio.html': { key: 'home', search: true, title: 'Início' },
    'resultados.html': { key: 'resultados', search: true, title: 'Resultados' },
    'detalhe-anuncio.html': { key: 'detalhe-anuncio', search: false, title: 'Anúncio', compactSearchButton: true, hideSearchBar: true, hideLocation: true, mobileShell: { leading: 'back', backHref: 'resultados.html', actions: [] } },
    'pedidos.html': { key: 'pedidos', search: false, title: 'Pedidos', hideSearchBar: true, mobileShell: { leading: 'profile', actions: ['search', 'agenda'], inlineSearch: 'orders' } },
    'orcamento.html': { key: 'orcamento', search: false, title: 'Orçamento', mobileShell: { leading: 'back', backHref: 'pedidos.html', actions: [] } },
    'pagamento-profissional.html': { key: 'pagamento-profissional', search: false, title: 'Pagamento', compactSearchButton: true, hideSearchBar: true, hideLocation: true, mobileShell: { leading: 'back', backHref: 'pedidos.html', actions: [] } },
    'mensagens.html': { key: 'mensagens', search: false, title: 'Mensagens', mobileShell: { leading: 'profile', actions: ['search', 'notifications'] } },
    'notificacoes.html': { key: 'notificacoes', search: false, title: 'Notificações', compactSearchButton: true, hideSearchBar: true, bottomNav: false, mobileShell: { leading: 'profile', actions: ['search', 'filters'], inlineSearch: 'notifications' } },
    'novidades.html': { key: 'novidades', search: false, title: 'Novidades', bottomNav: false },
    'ia.html': { key: 'ia', search: false, title: 'Kontrat IA', hideSearchBar: true, bottomNav: false },
    'comunidade.html': { key: 'comunidade', search: false, title: 'Comunidade', mobileShell: { leading: 'profile', actions: ['search', 'community-code', 'community-create'] } },
    'comunidade-interna.html': { key: 'comunidade-interna', search: false, title: 'Comunidade', mobileShell: { leading: 'back', backHref: 'comunidade.html', actions: ['search'] } },
    'perfil.html': { key: 'perfil', search: false, title: 'Perfil', mobileShell: { leading: 'profile', actions: ['search-link', 'notifications'] } },
    'meu-perfil.html': { key: 'meu-perfil', search: false, title: 'Meu perfil', mobileShell: { leading: 'profile', actions: ['search-link', 'notifications'] } },
    'perfil-cliente.html': { key: 'perfil-cliente', search: false, title: 'Perfil' },
    'perfil-profissional.html': { key: 'perfil-profissional', search: false, title: 'Perfil' },
    'carteira.html': { key: 'carteira', search: false, title: 'Carteira', hideSearchBar: true, hideLocation: true, mobileShell: { leading: 'profile', actions: ['wallet-search', 'wallet-withdraw'] } },
    'admin.html': { key: 'admin', search: false, title: 'Admin', compactSearchButton: true, hideSearchBar: true, hideLocation: true, bottomNav: false },
    'admin-verificacao.html': { key: 'admin-verificacao', search: false, title: 'Análise de identidade', compactSearchButton: true, hideSearchBar: true, hideLocation: true, bottomNav: false },
    'admin-anuncio-revisao.html': { key: 'admin-anuncio-revisao', search: false, title: 'Revisão de anúncio', compactSearchButton: true, hideSearchBar: true, hideLocation: true, bottomNav: false },
    'admin-pedidos-operacao.html': { key: 'admin-pedidos-operacao', search: false, title: 'Operação de pedidos', compactSearchButton: true, hideSearchBar: true, hideLocation: true, bottomNav: false },
    'configuracoes.html': { key: 'configuracoes', search: false, title: 'Configurações', compactSearchButton: true, hideSearchBar: true, hideLocation: true, mobileShell: { leading: 'profile', actions: [] } },
    'ajuda.html': { key: 'ajuda', search: false, title: 'Ajuda', compactSearchButton: true, hideSearchBar: true, hideLocation: true },
    'tornar-profissional.html': { key: 'tornar-profissional', search: false, title: 'Tornar-se profissional', compactSearchButton: true, hideSearchBar: true, hideLocation: true, mobileShell: { leading: 'back', backHref: 'owner-profile', actions: [] } },
    'verificacao-profissional.html': { key: 'verificacao-profissional', search: false, title: 'Verificação profissional', compactSearchButton: true, hideSearchBar: true, hideLocation: true, mobileShell: { leading: 'back', backHref: 'owner-profile', actions: [] } },
    'produtos.html': { key: 'produtos', search: false, title: 'Produtos', compactSearchButton: true, hideSearchBar: true, hideLocation: true, mobileShell: { leading: 'profile', actions: ['store-cart', 'store-sell'] } },
    'produto.html': { key: 'produto', search: false, title: 'Produto', compactSearchButton: true, hideSearchBar: true, hideLocation: true, mobileShell: { leading: 'back', backHref: 'produtos.html', actions: [] } },
    'vender-produto.html': { key: 'vender-produto', search: false, title: 'Vender produto', compactSearchButton: true, hideSearchBar: true, hideLocation: true, mobileShell: { leading: 'back', backHref: 'owner-profile', actions: [] } },
    'anunciar-servico.html': { key: 'anunciar-servico', search: false, title: 'Anunciar serviço', compactSearchButton: true, hideSearchBar: true, hideLocation: true, mobileShell: { leading: 'back', backHref: 'owner-profile', actions: [] } }
  };

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function normalizePath(value) {
    try {
      var url = new URL(String(value || window.location.pathname || '/'), window.location.origin);
      var path = url.pathname || '/';
      if (path === '/' || path === '') return '/inicio.html';
      return path.charAt(0) === '/' ? path : '/' + path;
    } catch (error) {
      var text = String(value || '').split('?')[0].split('#')[0];
      if (!text || text === '/') return '/inicio.html';
      return text.charAt(0) === '/' ? text : '/' + text;
    }
  }

  function pageName(value) {
    var path = normalizePath(value);
    var name = path.split('/').pop() || 'inicio.html';
    return name.indexOf('.') === -1 ? name + '.html' : name;
  }

  function getItemById(id) {
    return NAV_ITEMS.find(function (item) { return item.id === id; }) || null;
  }

  // Perfil público de outra pessoa não é "Meu perfil": nenhum item do menu fica marcado.
  function isOtherPersonProfile(path, value) {
    if (path !== '/perfil.html' && path !== '/perfil-cliente.html') return false;
    var search = '';
    try {
      var url = new URL(String(value || window.location.href), window.location.origin);
      if (url.pathname === path) search = url.search;
    } catch (error) { search = ''; }
    // Sem query no valor recebido: usa a URL da página atual quando ela é o mesmo perfil.
    if (!search && window.location.pathname === path) search = window.location.search;
    var match = /[?&]id=([^&#]+)/.exec(search || '');
    var id = match ? decodeURIComponent(match[1]) : '';
    if (!id) return false;
    var user = currentUser();
    return !user || String(user.id || '') !== String(id);
  }

  // Lê o endereço recebido; sem parâmetros nele, o da página atual quando é Pedidos.
  function isSalesView(value) {
    var search = '';
    try {
      var url = new URL(String(value || window.location.href), window.location.origin);
      search = url.search;
    } catch (error) { search = ''; }
    if (!search && /\/pedidos\.html$/.test(window.location.pathname || '')) search = window.location.search || '';
    return /[?&]aba=vendas(&|#|$)/.test(search);
  }

  // A busca é uma tela só: com ?area=produtos ela pertence a Produtos.
  function isProductSearch(path, value) {
    if (path !== '/resultados.html') return false;
    var search = String(value || '').split('?')[1] || '';
    if (!search && window.location.pathname.endsWith(path)) search = window.location.search || '';
    return /(^|[?&])area=produtos(&|#|$)/.test(search);
  }

  function getActiveItem(value) {
    var path = normalizePath(value);
    if (isOtherPersonProfile(path, value)) return null;
    if (isProductSearch(path, value)) path = '/produtos.html';
    return NAV_ITEMS.find(function (item) {
      return item.activePaths.indexOf(path) !== -1;
    }) || null;
  }

  function getActiveId(value) {
    var item = getActiveItem(value);
    return item ? item.id : '';
  }

  function isActive(id, value) {
    return getActiveId(value) === id;
  }

  function currentUser() {
    try {
      return window.Doke?.session?.getCurrentUser?.() || window.DokeAuth?.service?.getCurrentUser?.() || null;
    } catch (error) {
      return null;
    }
  }

  function canAccessItem(item, user) {
    if (!item || !item.access) return true;
    var current = user || currentUser();
    var role = String((current && (current.role || current.type)) || '').trim().toLowerCase();
    if (Array.isArray(item.access.roles) && item.access.roles.indexOf(role) !== -1) return true;
    if (Array.isArray(item.access.flags)) {
      return item.access.flags.some(function (flag) { return current && current[flag] === true; });
    }
    return false;
  }

  function isProfessionalUser(user) {
    return String((user && (user.role || user.type)) || '').trim().toLowerCase() === 'professional';
  }

  function normalizeState(value) {
    return String(value == null ? '' : value).trim().toLowerCase();
  }

  function firstState() {
    for (var index = 0; index < arguments.length; index += 1) {
      var value = normalizeState(arguments[index]);
      if (value) return value;
    }
    return '';
  }

  function resolveProfileDestination(input) {
    var context = input && (input.user || input.professionalProfile || input.profile || input.verification)
      ? input
      : { user: input || null };
    var user = context.user || currentUser();
    var profile = context.professionalProfile || context.profile || null;
    var verification = context.verification || null;
    var role = normalizeState(user && (user.role || user.type));
    var setupStatus = firstState(
      profile && (profile.status || profile.setupStatus || profile.setup_status),
      user && (user.professionalProfileStatus || user.professionalSetupStatus || user.setupStatus || user.setup_status)
    );
    var verificationStatus = firstState(
      verification && verification.status,
      profile && (profile.verificationStatus || profile.verification_status),
      user && (user.professionalVerificationStatus || user.verificationStatus || user.verification_status)
    );
    var documentStatus = firstState(
      verification && (verification.documentStatus || verification.document_status),
      profile && (profile.documentStatus || profile.document_status),
      user && (user.professionalDocumentStatus || user.documentStatus || user.document_status)
    );
    var hasProfessionalProfile = Boolean(profile) || Boolean(setupStatus);
    var pendingStates = ['pending', 'pending_verification', 'submitted', 'under_review', 'in_review', 'reviewing'];
    var incompleteStates = ['draft', 'incomplete', 'not_completed'];
    var rejected = verificationStatus === 'rejected' || documentStatus === 'rejected';
    var pending = pendingStates.indexOf(setupStatus) !== -1 || pendingStates.indexOf(verificationStatus) !== -1 || pendingStates.indexOf(documentStatus) !== -1;
    var incomplete = incompleteStates.indexOf(setupStatus) !== -1;
    var verificationRequired = ['not_started', 'required', 'missing'].indexOf(verificationStatus) !== -1
      || ['not_started', 'required', 'missing'].indexOf(documentStatus) !== -1;
    var setupActive = setupStatus === 'active';
    var verified = verificationStatus === 'verified' && (!documentStatus || documentStatus === 'verified');
    var professionalFallback = role === 'professional'
      && !rejected
      && !pending
      && !incomplete
      && !verificationRequired
      && (!setupStatus || setupActive);

    if (!user || !user.id) {
      return { state: 'guest', href: 'meu-perfil.html', label: 'Meu perfil', user: user || null, professionalProfile: profile, verification: verification };
    }
    if (rejected) {
      return { state: 'verification_rejected', href: 'verificacao-profissional.html', label: 'Corrigir e reenviar', user: user, professionalProfile: profile, verification: verification };
    }
    if (incomplete) {
      return { state: 'onboarding_incomplete', href: 'tornar-profissional.html', label: 'Continuar perfil', user: user, professionalProfile: profile, verification: verification };
    }
    if (setupStatus === 'suspended') {
      return { state: 'professional_suspended', href: 'meu-perfil.html', label: 'Meu perfil', user: user, professionalProfile: profile, verification: verification };
    }
    if (pending || verificationRequired || (hasProfessionalProfile && setupStatus && !setupActive)) {
      return { state: 'verification_pending', href: 'verificacao-profissional.html', label: 'Acompanhar verificação', user: user, professionalProfile: profile, verification: verification };
    }
    // O resolver escolhe a rota; a autorização permanece no guard remoto da
    // página. Um perfil canônico ativo/verificado deve vencer um role de sessão
    // temporariamente desatualizado, evitando voltar ao onboarding.
    if ((setupActive && verified) || professionalFallback) {
      return { state: 'professional_active', href: 'perfil-profissional.html', label: 'Gerenciar perfil', user: user, professionalProfile: profile, verification: verification };
    }
    return { state: 'personal_profile', href: 'meu-perfil.html', label: 'Meu perfil', user: user, professionalProfile: profile, verification: verification };
  }

  function getOwnerProfileUrl(user, context) {
    var current = user || currentUser();
    var destination = resolveProfileDestination(Object.assign({}, context || {}, { user: current }));
    return destination.href;
  }

  function resolveItemForUser(item, user) {
    var next = clone(item);
    if (next && next.id === 'profile') {
      var href = getOwnerProfileUrl(user);
      next.href = href;
      next.mobileBottomHref = href;
    }
    // Quem vende abre Pedidos no que recebeu; o que ele mesmo pediu fica em "Eu pedi".
    if (next && next.id === 'orders' && isProfessionalUser(user || currentUser())) next.href = 'pedidos.html?aba=vendas';
    return next;
  }

  // A barra do celular tem ordem própria: Produtos vem logo depois do Início.
  var MOBILE_BOTTOM_ORDER = ['home', 'products', 'orders', 'messages', 'profile'];

  function getItemsForSurface(surface) {
    var user = currentUser();
    var items = NAV_ITEMS.filter(function (item) {
      return item.surfaces.indexOf(surface) !== -1 && canAccessItem(item, user);
    });
    if (surface === 'mobile-bottom') {
      items.sort(function (a, b) { return MOBILE_BOTTOM_ORDER.indexOf(a.id) - MOBILE_BOTTOM_ORDER.indexOf(b.id); });
    }
    return items.map(function (item) {
      return resolveItemForUser(item, user);
    });
  }

  function getInternalPaths() {
    var paths = ['/'];
    NAV_ITEMS.forEach(function (item) {
      item.activePaths.forEach(function (path) {
        if (paths.indexOf(path) === -1) paths.push(path);
      });
    });
    Object.keys(PAGE_CONFIGS).forEach(function (name) {
      var path = name ? '/' + name : '/inicio.html';
      if (paths.indexOf(path) === -1) paths.push(path);
    });
    return paths.slice();
  }

  function getPageConfig(value) {
    var name = pageName(value);
    var base = PAGE_CONFIGS[name] || { key: name.replace(/\.html$/i, ''), search: false, title: '' };
    var active = getActiveId('/' + name);
    return Object.assign({}, base, { active: active });
  }

  // Lados, Carteira e nome das abas de Pedidos. Vale para a tela aberta direto e para a que o roteador
  // ainda vai colocar no lugar: assim o cabeçalho nasce junto com o esqueleto, sem um segundo desenho.
  function applyOrdersHead(scope, value) {
    var side = scope.querySelector('[data-orders-side]');
    if (!side) return;
    var search = value ? new URL(String(value), window.location.origin).search : window.location.search;
    var sales = /[?&]aba=vendas(&|#|$)/.test(search || '');
    // Aberta direto, a sessão ainda não carregou: vale o papel lido antes do primeiro desenho.
    var professional = isProfessionalUser(currentUser()) || document.documentElement.dataset.ordersRole === 'professional';
    side.closest('.orders-page').dataset.side = sales ? 'sales' : 'purchases';
    var wallet = scope.querySelector('[data-orders-wallet]');
    if (wallet) wallet.hidden = !sales;
    // Quem só compra não tem o que escolher.
    side.hidden = !professional;
    Array.prototype.forEach.call(side.querySelectorAll('a'), function (link) {
      var active = (link.dataset.side === 'sales') === sales;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    var label = scope.querySelector('[data-orders-kind-label]');
    // No celular só a primeira palavra aparece; o resto do nome continua no texto.
    if (label) label.firstChild.nodeValue = sales ? 'Vendas' : 'Compras';
  }

  window.DokeNavigationRegistry = {
    version: '20260719-profile-destination-v1',
    normalizePath: normalizePath,
    pageName: pageName,
    getItemById: getItemById,
    getActiveItem: getActiveItem,
    getActiveId: getActiveId,
    isOtherPersonProfile: function (value) { return isOtherPersonProfile(normalizePath(value), value); },
    isActive: isActive,
    isSalesView: isSalesView,
    applyOrdersHead: applyOrdersHead,
    isProfessionalUser: function (user) { return isProfessionalUser(user || currentUser()); },
    getItemsForSurface: getItemsForSurface,
    getOwnerProfileUrl: getOwnerProfileUrl,
    resolveProfileDestination: resolveProfileDestination,
    canAccessItem: canAccessItem,
    getInternalPaths: getInternalPaths,
    getPageConfig: getPageConfig
  };
  if (typeof document !== 'undefined') applyOrdersHead(document);
})();
