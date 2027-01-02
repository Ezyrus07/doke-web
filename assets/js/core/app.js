/* Global shell interactions: sidebar, theme, auth avatar/profile menu and internal routing. */
const CHAT_FIELD = '[data-messages-composer-input], [data-community-composer-input]';
// O campo de mensagem cresce com o texto; o limite está no CSS. Conversa bloqueada é um aviso de uma linha.
const growChatField = (field) => {
  if (field.closest('.is-locked')) return;
  const list = field.closest('.messages-thread, .community-room-thread')?.querySelector('.messages-thread__body, .community-room-thread__body');
  const atEnd = list && list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  field.style.height = 'auto';
  field.style.height = field.scrollHeight + 'px';
  if (atEnd) list.scrollTop = list.scrollHeight;
};
document.addEventListener('input', (event) => {
  if (event.target.matches?.(CHAT_FIELD)) growChatField(event.target);
});
// O envio limpa pelo reset do formulário, que só esvazia o campo depois do evento.
document.addEventListener('reset', (event) => {
  const field = event.target.querySelector?.(CHAT_FIELD);
  if (field) setTimeout(() => { field.style.height = ''; });
}, true);
// Com o teclado do celular aberto, a página não encolhe: janelas e conversas usam o espaço que sobrou acima dele.
if (window.visualViewport) {
  const view = window.visualViewport;
  let typingInChat = false;
  const syncVisibleArea = () => {
    const style = document.documentElement.style;
    const typing = view.scale < 1.05 && window.innerHeight - view.height > 120;
    // Quem estava no fim da conversa continua vendo as últimas mensagens.
    const atEnd = Array.from(document.querySelectorAll('.messages-thread__body, .community-room-thread__body'))
      .filter((list) => list.scrollHeight - list.scrollTop - list.clientHeight < 80);
    // O iPhone empurra a página para mostrar o campo e não a devolve: a conversa já cabe acima do teclado.
    const inChat = typing && Boolean(document.activeElement?.matches?.(CHAT_FIELD));
    if ((inChat || (typingInChat && !typing)) && (window.scrollY || view.offsetTop)) window.scrollTo({ top: 0, behavior: 'instant' });
    typingInChat = inChat;
    document.documentElement.toggleAttribute('data-doke-typing', typing);
    if (typing) {
      style.setProperty('--doke-visible-height', Math.round(view.height) + 'px');
      style.setProperty('--doke-visible-top', Math.round(view.offsetTop) + 'px');
    } else {
      style.removeProperty('--doke-visible-height');
      style.removeProperty('--doke-visible-top');
    }
    atEnd.forEach((list) => { list.scrollTop = list.scrollHeight; });
  };
  view.addEventListener('resize', syncVisibleArea, { passive: true });
  view.addEventListener('scroll', syncVisibleArea, { passive: true });
  // Nem sempre o iPhone avisa a área quando o teclado fecha.
  document.addEventListener('focusout', (event) => {
    if (event.target.matches?.(CHAT_FIELD)) setTimeout(syncVisibleArea, 350);
  });
}
// Ajuste de foto e capa: vale em qualquer página, também depois da navegação interna.
if (!document.querySelector('script[src*="components/image-crop.js"]')) {
  const cropScript = document.createElement('script');
  cropScript.src = 'assets/js/components/image-crop.js?v=20261230-inicio-70';
  document.head.appendChild(cropScript);
}
// Salvamento automático de orçamento e de edição de perfil.
if (!document.querySelector('script[src*="components/form-autosave.js"]')) {
  const autosaveScript = document.createElement('script');
  autosaveScript.src = 'assets/js/components/form-autosave.js?v=20261229-estoque-v1';
  document.head.appendChild(autosaveScript);
}
const body = document.body;
const navigationLifecycle = window.DokeNavigationLifecycle || window.Doke?.navigationLifecycle || null;
try {
  if ('scrollRestoration' in window.history) {
    window.history.scrollRestoration = 'manual';
  }
} catch {}

const ensureInstantRouteStyle = () => {
  if (document.getElementById("doke-instant-route-style")) return;
  const style = document.createElement("style");
  style.id = "doke-instant-route-style";
  style.textContent = `
    body.is-shell-swapping :is(
      .page,
      .page *,
      .topbar,
      .topbar *,
      .home-side-meta,
      .home-side-meta *,
      .page__content,
      .page__content *,
      .orders-page,
      .orders-page *,
      .notifications-page,
      .notifications-page *,
      .communities-page,
      .communities-page *
    ),
    body.is-route-instant-swap :is(
      .page,
      .page *,
      .topbar,
      .topbar *,
      .home-side-meta,
      .home-side-meta *,
      .page__content,
      .page__content *,
      .orders-page,
      .orders-page *,
      .notifications-page,
      .notifications-page *,
      .communities-page,
      .communities-page *
    ) {
      transition-duration: 0ms !important;
      animation-duration: 0ms !important;
      animation-delay: 0ms !important;
      scroll-behavior: auto !important;
    }

    body.is-shell-swapping {
      cursor: progress;
    }
  `;
  document.head.appendChild(style);
};
ensureInstantRouteStyle();
const SIDEBAR_STORAGE_KEY = "doke.sidebar.collapsed";
const SIDEBAR_COLLAPSED_HTML_CLASS = "doke-sidebar-collapsed";
const SIDEBAR_EXPANDED_HTML_CLASS = "doke-sidebar-expanded";
const SIDEBAR_STATE_READY_HTML_CLASS = "doke-shell-state-ready";
const THEME_STORAGE_KEY = "doke.theme";
const LEGACY_HOME_WIDTH_VARS = [
  "--doke-home-desktop-gutter",
  "--doke-home-desktop-workspace",
  "--home-desktop-content-width",
];
const SHELL_STATE_CLASSES = ["sidebar-collapsed", "sidebar-open", "theme-dark", "mobile-search-active"];
const ROUTE_SWAP_STATE_CLASSES = ["is-shell-swapping", "is-route-instant-swap"];
const PRESERVED_BODY_STATE_CLASSES = [...SHELL_STATE_CLASSES];
const INTERNAL_PROFILE_PATH = "/perfil.html";
const OWNER_PROFILE_PATH = "/meu-perfil.html";
const NAVIGATION_REGISTRY = window.DokeNavigationRegistry || null;

const normalizeIdentityText = (value) => String(value || "").replace(/\s+/g, " ").trim();

const initialsFromIdentityName = (value, fallback = "K") => {
  const parts = normalizeIdentityText(value).split(" ").filter(Boolean);
  if (!parts.length) return fallback;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase() || fallback;
};

const handleFromIdentityName = (value, fallback = "dokepro") => {
  const handle = normalizeIdentityText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 24);
  return handle || fallback;
};

const getSavedProfessionalIdentity = () => {
  const user = getCurrentSessionUser();
  const profile = user?.profile || {};
  if (!user) return null;

  const name = normalizeIdentityText(profile.name || user.name);
  const baseCity = normalizeIdentityText(profile.city || user.city);
  if (!name && !baseCity) return null;

  return {
    name,
    baseCity,
    handle: normalizeIdentityText(profile.handle || user.handle) || handleFromIdentityName(name || "Kontrat Pro"),
    initials: normalizeIdentityText(profile.initials || user.initials) || initialsFromIdentityName(name)
  };
};

const shouldUseProfessionalIdentitySurface = () => {
  const user = getCurrentSessionUser();
  const role = String(user?.role || user?.type || "").trim().toLowerCase();
  if (role === "professional") return true;

  const page = (window.location.pathname.split("/").pop() || "inicio.html").toLowerCase();
  return page === "perfil-profissional.html";
};

const syncProfessionalSettingsIdentity = () => {
  const identity = getSavedProfessionalIdentity();
  if (!identity || !shouldUseProfessionalIdentitySurface()) return;

  // O @ só quando existe de verdade: o inventado a partir do nome não aparece.
  const user = getCurrentSessionUser();
  const handle = normalizeIdentityText(user?.profile?.handle || user?.handle);
  const displayName = handle ? "@" + handle : identity.name;
  const baseCity = identity.baseCity;


  if (displayName) {
    document.querySelectorAll(".home-side-meta__identity strong, [data-user-name]").forEach((node) => {
      node.textContent = displayName;
      node.setAttribute("title", displayName);
    });
  }

  document.querySelectorAll(".home-side-meta__identity span, [data-user-role]").forEach((node) => {
    node.textContent = baseCity || "Profissional";
  });
};

const REGISTERED_INTERNAL_VIEW_PATHS = Array.isArray(NAVIGATION_REGISTRY?.getInternalPaths?.()) ? NAVIGATION_REGISTRY.getInternalPaths() : [];
const INTERNAL_VIEW_PATHS = new Set([...REGISTERED_INTERNAL_VIEW_PATHS, "/inicio.html", "/resultados.html", "/detalhe-anuncio.html", "/pedidos.html", "/mensagens.html", "/notificacoes.html", "/novidades.html", "/ia.html", "/ajuda.html", "/carteira.html", "/admin.html", "/comunidade.html", "/comunidade-interna.html", "/pagamento-profissional.html", "/orcamento.html", "/anunciar-servico.html", "/meu-perfil.html", "/perfil-cliente.html", "/perfil-profissional.html", INTERNAL_PROFILE_PATH, "/configuracoes.html", "/tornar-profissional.html", "/verificacao-profissional.html", "/"]);
const MESSAGES_VIEW_PATH = "/mensagens.html";
const SIDEBAR_PRIMARY_VIEWS = ["/inicio.html", "/pedidos.html", "/notificacoes.html", "/comunidade.html", INTERNAL_PROFILE_PATH, "/configuracoes.html"];
let sidebarViewsHinted = false;
const isTabletLandscapeSidebarViewport = () => false;
const isMobileSidebarViewport = () => window.innerWidth < 1200;
const isTabletSidebarViewport = () => false;

const ensureShellChromeContracts = (root = document) => {
  const shell = root.querySelector?.(".app-shell");
  if (shell && shell.getAttribute("data-shell-contract") !== "app-shell") {
    shell.setAttribute('data-shell-contract', 'app-shell');
  }

  const sidebar = root.querySelector?.(".app-shell > .sidebar, [data-shell-sidebar]");
  if (sidebar) {
    if (!sidebar.hasAttribute("data-shell-sidebar")) {
      sidebar.setAttribute("data-shell-sidebar", "");
    }
    if (sidebar.getAttribute("data-sidebar-contract") !== "global-sidebar") {
      sidebar.setAttribute('data-sidebar-contract', 'global-sidebar');
    }
  }

  const header = root.querySelector?.("[data-app-header]");
  if (header) {
    if (header.getAttribute("data-header-contract") !== "app-header") {
      header.setAttribute("data-header-contract", "app-header");
    }
    const variant = header.getAttribute("data-header-variant") || "standard";
    if (!header.getAttribute("data-header-family")) {
      header.setAttribute("data-header-family", variant);
    }
  }

  const scrim = root.querySelector?.("[data-sidebar-scrim]");
  if (scrim && !scrim.hasAttribute("aria-hidden")) {
    scrim.setAttribute("aria-hidden", "true");
  }
};
ensureShellChromeContracts();

if (window.localStorage.getItem(THEME_STORAGE_KEY) === "dark") {
  body.classList.add("theme-dark");
}

const readStoredSidebarCollapsed = () => {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
};

const syncSidebarCollapsedState = () => {
  const root = document.documentElement;
  LEGACY_HOME_WIDTH_VARS.forEach((name) => root.style.removeProperty(name));
  const applySidebarWidthVars = (width) => {
    root.style.setProperty("--doke-current-sidebar-width", width);
    root.style.setProperty("--sidebar-width", width);
    root.style.setProperty("--doke-desktop-sidebar-width", width);
    root.style.setProperty("--doke-app-sidebar-width", width);
    root.style.setProperty("--doke-app-shell-sidebar-width", width);
    root.style.setProperty("--doke-home-sidebar-width", width);
  };

  const brandEmblem = document.querySelector("[data-sidebar-brand-emblem]");
  if (isMobileSidebarViewport()) {
    if (brandEmblem) brandEmblem.hidden = true;
    body.classList.remove("sidebar-collapsed");
    root.classList.remove(SIDEBAR_COLLAPSED_HTML_CLASS);
    root.classList.add(SIDEBAR_EXPANDED_HTML_CLASS, SIDEBAR_STATE_READY_HTML_CLASS);
    applySidebarWidthVars("0px");
    return;
  }

  const isTabletSidebar = isTabletSidebarViewport();
  const isCollapsed = !isTabletSidebar && readStoredSidebarCollapsed();
  const sidebarWidth = isCollapsed ? "92px" : "240px";
  body.classList.toggle("sidebar-collapsed", isCollapsed);
  if (brandEmblem) brandEmblem.hidden = !isCollapsed;
  root.classList.toggle(SIDEBAR_COLLAPSED_HTML_CLASS, isCollapsed);
  root.classList.toggle(SIDEBAR_EXPANDED_HTML_CLASS, !isCollapsed);
  root.classList.add(SIDEBAR_STATE_READY_HTML_CLASS);
  applySidebarWidthVars(sidebarWidth);
};

window.addEventListener("resize", syncSidebarCollapsedState, { passive: true });
window.addEventListener("pageshow", syncSidebarCollapsedState, { passive: true });
syncSidebarCollapsedState();

const authService = window.DokeAuth || null;

const getCurrentPath = (value = window.location.pathname) => {
  const url = new URL(value, window.location.origin);
  return url.pathname === "/" ? "/inicio.html" : url.pathname;
};

const isInternalViewUrl = (href) => {
  try {
    const url = new URL(href, window.location.href);
    return url.origin === window.location.origin && INTERNAL_VIEW_PATHS.has(getCurrentPath(url.href));
  } catch {
    return false;
  }
};


const isInstantShellNavigationEnabled = () => {
  try {
    return window.Doke?.flags?.isEnabled?.('instantShellNavigation') === true;
  } catch {
    return false;
  }
};

const shouldBypassShellSwap = (href) => {
  try {
    if (!isInstantShellNavigationEnabled()) return true;
    const url = new URL(href, window.location.href);
    const path = getCurrentPath(url.href);

    if (url.origin !== window.location.origin) return true;
    if (!INTERNAL_VIEW_PATHS.has(path)) return true;
    if (url.hash && url.pathname === window.location.pathname && url.search === window.location.search) return true;

    // Keep highly transactional/payment subflows on native navigation until their
    // lifecycle is fully normalized. The menu and main app views still use the
    // app-shell router, which removes the heavy reload feeling in daily use.
    const nativeOnlyPaths = new Set([
      "/pagamento-profissional.html",
      "/perfil.html",
    ]);

    return nativeOnlyPaths.has(path);
  } catch {
    return true;
  }
};



const SHARED_SIDEBAR_MARKUP = `
  <button
    class="sidebar__collapse-button"
    type="button"
    data-sidebar-collapse
    aria-label="Diminuir ou expandir menu lateral"
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m14.5 6.5-5 5 5 5"></path>
    </svg>
  </button>

  <img class="sidebar__brand-emblem" src="assets/img/kontrat-emblem.png" width="36" height="36" alt="Kontrat" data-sidebar-brand-emblem hidden>
  <div class="sidebar__brand" data-sidebar-brand>
    <div class="brand-logo" aria-label="Kontrat" data-sidebar-brand-logo>
      <img src="assets/img/kontrat-logo-lockup.png" alt="Kontrat" />
    </div>
  </div>

  <div class="sidebar__group">
    <div class="sidebar__label">Principal</div>
    <a class="nav-link nav-link--home" href="inicio.html">
      <span class="nav-link__start">
        <span class="nav-link__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 10a2 2 0 0 1 .7-1.5l7-6a2 2 0 0 1 2.6 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"></path></svg></span>
        <span>Início</span>
      </span>
    </a>
    <a class="nav-link nav-link--products" href="produtos.html">
      <span class="nav-link__start">
        <span class="nav-link__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path><path d="M3 6h18"></path><path d="M16 10a4 4 0 0 1-8 0"></path></svg></span>
        <span>Produtos</span>
      </span>
    </a>
    <a class="nav-link nav-link--orders" href="pedidos.html">
      <span class="nav-link__start">
        <span class="nav-link__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="8" y="2" width="8" height="4" rx="1"></rect><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><path d="m9 14 2 2 4-4"></path></svg></span>
        <span>Pedidos</span>
      </span>
      <span class="nav-link__count" data-sidebar-orders-count hidden>0</span>
    </a>
    <a class="nav-link nav-link--messages" href="mensagens.html">
      <span class="nav-link__start">
        <span class="nav-link__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"></path><path d="M8 12h.01"></path><path d="M12 12h.01"></path><path d="M16 12h.01"></path></svg></span>
        <span>Mensagens</span>
      </span>
      <span class="nav-link__count" data-sidebar-messages-count hidden>0</span>
    </a>
    <a class="nav-link nav-link--notifications" href="notificacoes.html">
      <span class="nav-link__start">
        <span class="nav-link__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 4.5a4.8 4.8 0 0 0-4.8 4.8v2.6c0 1.4-.4 2.7-1.2 3.8h12c-.8-1.1-1.2-2.4-1.2-3.8V9.3A4.8 4.8 0 0 0 12 4.5z"></path><path d="M9.5 18a2.5 2.5 0 0 0 5 0"></path></svg></span>
        <span>Notificações</span>
      </span>
      <span class="nav-link__count" data-sidebar-notifications-count hidden>0</span>
    </a>
    <a class="nav-link nav-link--communities" href="comunidade.html">
      <span class="nav-link__start">
        <span class="nav-link__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="9" cy="7" r="4"></circle><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path><path d="M22 21v-2a4 4 0 0 0-3-3.9"></path><path d="M16 3.1a4 4 0 0 1 0 7.8"></path></svg></span>
        <span>Comunidade</span>
      </span>
    </a>
  </div>

  <div class="sidebar__group sidebar__group--account">
    <div class="sidebar__label">Conta</div>
    <a class="nav-link nav-link--profile" href="meu-perfil.html">
      <span class="nav-link__start"><span class="nav-link__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="4"></circle><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"></path></svg></span><span>Meu perfil</span></span>
    </a>
    <a class="nav-link nav-link--admin" href="admin.html" data-sidebar-admin-link hidden>
      <span class="nav-link__start"><span class="nav-link__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3.5 18 6v5.2c0 4.4-2.6 7.3-6 9.3-3.4-2-6-4.9-6-9.3V6l6-2.5Z"></path><path d="M9 12h6"></path></svg></span><span>Admin</span></span>
    </a>
    <a class="nav-link nav-link--settings" href="configuracoes.html">
      <span class="nav-link__start"><span class="nav-link__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z"></path><circle cx="12" cy="12" r="3"></circle></svg></span><span>Configurações</span></span>
    </a>
  </div>

`;

const renderSharedSidebar = () => {
  const sidebar = document.querySelector('.app-shell > .sidebar');
  if (!sidebar) return;
  ensureShellChromeContracts();
  const adminWorkspace = document.querySelector('[data-app-header].app-header--admin') !== null;
  const workspace = adminWorkspace ? 'admin' : 'marketplace';
  if (sidebar.dataset.shellRendered === 'true' && sidebar.dataset.shellWorkspace === workspace) return;
  sidebar.innerHTML = SHARED_SIDEBAR_MARKUP;
  sidebar.dataset.shellWorkspace = workspace;
  if (adminWorkspace) {
    const group = sidebar.querySelector('.sidebar__group--account');
    const panel = group.querySelector('[data-sidebar-admin-link]');
    panel.removeAttribute('data-sidebar-admin-link');
    panel.hidden = false;
    panel.querySelector('.nav-link__start > span:last-child').textContent = 'Painel Admin';

    const operations = panel.cloneNode(true);
    operations.classList.replace('nav-link--admin', 'nav-link--admin-operations');
    operations.href = 'admin-pedidos-operacao.html';
    operations.querySelector('.nav-link__start > span:last-child').textContent = 'Operação de pedidos';

    const label = group.querySelector('.sidebar__label');
    label.textContent = 'Administração';
    group.replaceChildren(label, panel, operations);
    sidebar.querySelectorAll('.sidebar__group:not(.sidebar__group--account)').forEach((node) => node.remove());
  }
  sidebar.querySelector("[data-sidebar-brand-emblem]").hidden = !document.body.classList.contains("sidebar-collapsed");
  sidebar.dataset.shellRendered = 'true';
  sidebar.setAttribute('data-internal-sidebar', 'true');
  syncSidebarAdminLink();
  syncSidebarOrdersLink();
};

const safeReadLocalCollection = (key) => {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
};

const getCurrentSessionUser = () => {
  try {
    return window.Doke?.session?.getCurrentUser?.() || window.DokeAuth?.service?.getCurrentUser?.() || null;
  } catch (error) {
    return null;
  }
};

const getOwnerProfileHref = (user = getCurrentSessionUser()) => {
  try {
    const registryHref = NAVIGATION_REGISTRY?.getOwnerProfileUrl?.(user);
    if (registryHref) return String(registryHref).replace(/^\//, '');
  } catch (error) {}

  if (!user || !user.id) return OWNER_PROFILE_PATH.replace('/', '');
  const role = String(user.role || user.type || '').trim().toLowerCase();
  return role === 'professional' ? 'perfil-profissional.html' : 'meu-perfil.html';
};

const isAccountProfileNavigationTarget = (target) => {
  if (!target) return false;
  const text = (target.textContent || '').trim().toLowerCase();
  const label = (target.getAttribute?.('aria-label') || '').trim().toLowerCase();
  const explicitTarget = target.getAttribute?.('data-header-nav') || target.getAttribute?.('href') || '';
  const targetPage = String(explicitTarget).split('?')[0].split('#')[0].split('/').pop()?.toLowerCase() || '';
  return (
    target.classList?.contains('nav-link--profile') ||
    target.getAttribute?.('data-nav-id') === 'profile' ||
    target.classList?.contains('bottom-nav__item--profile') ||
    target.classList?.contains('doke-mobile-bottom-nav__item--profile') ||
    target.getAttribute?.('data-owner-profile-link') === 'true' ||
    targetPage === 'meu-perfil.html' ||
    text.includes('meu perfil') ||
    text === 'perfil' ||
    label === 'abrir conta' ||
    label === 'meu perfil'
  );
};

const ensureOwnerProfileLinkLabel = (link) => {
  if (!link || !link.classList?.contains('nav-link--profile')) return;
  const start = link.querySelector('.nav-link__start');
  if (!start) return;
  const icon = start.querySelector('.nav-link__icon');
  let label = Array.from(start.children).find((child) => child !== icon && (child.textContent || '').trim());
  if (!label) {
    label = document.createElement('span');
    label.textContent = 'Meu perfil';
    start.appendChild(label);
  } else if (!(label.textContent || '').trim()) {
    label.textContent = 'Meu perfil';
  }
};

const syncOwnerProfileLinks = () => {
  const href = getOwnerProfileHref();
  document.querySelectorAll('.nav-link--profile, [data-nav-id="profile"], .bottom-nav__item--profile, .doke-mobile-bottom-nav__item--profile, .profile-dropdown__item, [data-owner-profile-link="true"], a[href="meu-perfil.html"], [data-header-nav="meu-perfil.html"]').forEach((target) => {
    if (!isAccountProfileNavigationTarget(target)) return;
    if (target.tagName === 'A') target.setAttribute('href', href);
    if (target.hasAttribute('data-header-nav')) target.setAttribute('data-header-nav', href);
    target.setAttribute('data-owner-profile-link', 'true');
    ensureOwnerProfileLinkLabel(target);
    if (target.tagName === 'A') warmInternalViewLink(target);
  });
};

const syncProfessionalOwnerProfileRoute = () => {
  const page = (window.location.pathname.split('/').pop() || 'inicio.html').toLowerCase();
  if (page !== 'meu-perfil.html') return;
  const user = getCurrentSessionUser();
  const role = String(user?.role || user?.type || '').trim().toLowerCase();
  if (role !== 'professional') return;
  const target = getOwnerProfileHref(user);
  if (!target || target === 'meu-perfil.html') return;

  const params = new URLSearchParams(window.location.search || '');
  if (params.get('view') === 'personal' || params.get('personal') === '1') return;

  const hash = window.location.hash || '';
  window.location.replace(target + hash);
};

const isCurrentDemoProfessional = (user) => Boolean(user?.role === 'professional' && String(user?.id) === 'user_profissional_demo');

const canUseAdminPanel = (user = getCurrentSessionUser()) => {
  const role = String(user?.role || user?.type || '').trim().toLowerCase();
  if (role === 'admin' || role === 'support') return true;
  if (user?.isMockSupport === true || user?.mockSupport === true) return true;
  return false;
};

const syncSidebarAdminLink = () => {
  const nodes = Array.from(document.querySelectorAll('[data-sidebar-admin-link], .nav-link--admin[href="admin.html"]'))
    .filter((node) => !node.closest('[data-shell-workspace="admin"]'));
  if (!nodes.length) return;
  const allowed = canUseAdminPanel();
  nodes.forEach((node) => {
    if (!allowed) {
      node.remove();
      return;
    }

    node.hidden = false;
    node.removeAttribute('aria-hidden');
    node.removeAttribute('tabindex');
  });
};

// Quem vende abre Pedidos no que recebeu.
const syncSidebarOrdersLink = () => {
  const link = document.querySelector('.sidebar .nav-link--orders');
  if (!link) return;
  const seller = String(getCurrentSessionUser()?.role || '').trim().toLowerCase() === 'professional';
  link.setAttribute('href', seller ? 'pedidos.html?aba=vendas' : 'pedidos.html');
};

const syncSidebarBadgeNode = (selector, count) => {
  const node = document.querySelector(selector);
  if (!node) return;
  const value = Math.max(0, Number(count) || 0);
  node.textContent = String(value);
  node.hidden = value === 0;
};

const getLocalUnreadMessageCount = () => {
  const user = getCurrentSessionUser();
  const notifications = safeReadLocalCollection('doke.notifications.local.v1');
  return notifications.filter((notification) => {
    if (notification?.read === true || notification?.dismissed === true) return false;
    if (String(notification?.category || notification?.type || '').toLowerCase().indexOf('message') === -1) return false;
    if (!user?.id || !notification?.userId) return true;
    return String(notification.userId) === String(user.id);
  }).length;
};

// Um número só: o que a pessoa pediu e o que pediram a ela.
const getLocalOpenOrdersCount = () => {
  const user = getCurrentSessionUser();
  const orders = safeReadLocalCollection('doke.orders.local.v1');
  return orders.filter((order) => {
    const status = String(order?.status || 'pending');
    const isOpen = !['completed', 'cancelled'].includes(status);
    if (!isOpen) return false;
    if (!user?.id) return true;
    if (String(order?.clientId || '') === String(user.id)) return true;
    if (String(order?.professionalId || order?.providerId || '') === String(user.id)) return true;
    return isCurrentDemoProfessional(user) && Boolean(order?.id);
  }).length;
};

const getOperationalIdentityKeys = (user) => {
  const profile = user?.profile || {};
  const profiles = Array.isArray(user?.profiles) ? user.profiles : [];
  const values = [
    user?.id,
    user?.userId,
    user?.accountId,
    user?.email,
    user?.providerProfileId,
    user?.professionalId,
    user?.clientId,
    profile?.id,
    profile?.userId,
    profile?.accountId,
    profile?.email,
    ...profiles.flatMap((item) => [item?.id, item?.userId, item?.accountId, item?.email]),
  ];
  return new Set(values.map((value) => String(value || '').trim().toLowerCase()).filter(Boolean));
};

const notificationTargetsCurrentUser = (notification, user) => {
  const userKeys = getOperationalIdentityKeys(user);
  if (!userKeys.size) return true;
  const recipientKeys = [
    notification?.recipientAccountKey,
    notification?.recipientId,
    notification?.userId,
    notification?.accountKey,
    notification?.email,
  ].map((value) => String(value || '').trim().toLowerCase()).filter(Boolean);
  if (!recipientKeys.length) return true;
  return recipientKeys.some((key) => userKeys.has(key));
};

const getLocalUnreadNotificationsCount = () => {
  const user = getCurrentSessionUser();
  const notifications = safeReadLocalCollection('doke.notifications.local.v1');
  return notifications.filter((notification) => {
    if (notification?.read === true || notification?.dismissed === true) return false;
    return notificationTargetsCurrentUser(notification, user);
  }).length;
};

const syncSidebarOperationalBadges = () => {
  syncSidebarOrdersLink();
  syncSidebarBadgeNode('[data-sidebar-orders-count]', getLocalOpenOrdersCount());
  syncSidebarBadgeNode('[data-sidebar-messages-count]', getLocalUnreadMessageCount());
  syncSidebarBadgeNode('[data-sidebar-notifications-count]', getLocalUnreadNotificationsCount());
  paintHeaderCart();
};

// Carrinho no topo: só aparece quando há item. O último total fica guardado para aparecer sem piscar.
const HEADER_CART_KEY = 'doke.cart.header.v1';
let headerCartRequest = null;
let headerCartRevision = 0;

const paintHeaderCart = () => {
  const userId = String(getCurrentSessionUser()?.id || '');
  let saved = {};
  try { saved = JSON.parse(window.localStorage.getItem(HEADER_CART_KEY)) || {}; } catch (_error) { /* Sem total guardado. */ }
  const count = userId && saved.user === userId ? Number(saved.count) || 0 : 0;
  // O celular tem o seu próprio topo, com botões próprios.
  document.querySelectorAll('[data-header-slot="actions"], [data-shell-context-actions]').forEach((slot) => {
    const phone = slot.hasAttribute('data-shell-context-actions');
    let button = slot.querySelector('[data-header-cart]');
    if (!count) { button?.remove(); return; }
    if (!button) {
      button = document.createElement(phone ? 'a' : 'button');
      if (phone) button.href = 'produtos.html?ver=carrinho';
      else {
        button.type = 'button';
        button.setAttribute('data-header-nav', 'produtos.html?ver=carrinho');
      }
      button.className = phone ? 'doke-mobile-shell__notification' : 'home-side-meta__alert';
      button.setAttribute('data-header-cart', '');
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.2 11h10.6L20 7H6"></path><circle cx="9" cy="19" r="1.4"></circle><circle cx="17" cy="19" r="1.4"></circle></svg><span class="header-cart__count" aria-hidden="true"></span>';
      // Depois dos outros botões, para não mudar a posição deles; no celular, antes do sino.
      slot.insertBefore(button, slot.querySelector(phone ? '.doke-mobile-shell__notification' : '.home-side-meta__profile-wrap'));
    }
    button.setAttribute('aria-label', `Carrinho: ${count} ${count === 1 ? 'item' : 'itens'}`);
    button.querySelector('.header-cart__count').textContent = count > 9 ? '9+' : String(count);
  });
};

const countHeaderCart = async () => {
  const api = window.DokeSupabase?.getClient();
  if (!api) { paintHeaderCart(); return; }
  try {
    const revision = headerCartRevision;
    const userId = (await api.auth.getSession()).data?.session?.user?.id;
    if (revision !== headerCartRevision) return;
    if (userId) {
      if (headerCartRequest?.api !== api || headerCartRequest.userId !== userId) {
        const current = { api, userId };
        headerCartRequest = current;
        current.result = (async () => {
          try {
            const { count, error } = await api.from('cart_items').select('variant_id', { count: 'exact', head: true });
            if (error) throw error;
            if (headerCartRequest === current) window.localStorage.setItem(HEADER_CART_KEY, JSON.stringify({ user: userId, count }));
          } catch (error) {
            if (headerCartRequest === current) headerCartRequest = null;
            throw error;
          }
        })();
      }
      await headerCartRequest.result;
    } else headerCartRequest = null;
  } catch (error) {
    console.warn('[Kontrat:header-cart]', error);
  }
  paintHeaderCart();
};

window.Doke = window.Doke || {};
window.Doke.syncOperationalBadges = syncSidebarOperationalBadges;

const updateSidebarActiveState = (pathOverride = null) => {
  const path = pathOverride || getCurrentPath();
  const registryActiveId = NAVIGATION_REGISTRY?.getActiveId?.(path) || "";
  const fallbackState = {
    home: path === "/inicio.html" || path === "/resultados.html" || path === "/detalhe-anuncio.html",
    orders: path === "/pedidos.html" || path === "/orcamento.html" || path === "/pagamento-profissional.html",
    messages: path === "/mensagens.html",
    notifications: path === "/notificacoes.html" || path === "/novidades.html",
    communities: path === "/comunidade.html" || path === "/comunidade-interna.html",
    products: path === "/produtos.html" || path === "/produto.html",
    profile: path === INTERNAL_PROFILE_PATH || path === "/meu-perfil.html" || path === "/perfil-cliente.html" || path === "/perfil-profissional.html" || path === "/tornar-profissional.html" || path === "/verificacao-profissional.html" || path === "/anunciar-servico.html",
    wallet: path === "/carteira.html",
    admin: path === "/admin.html" || path === "/admin-verificacao.html" || path === "/admin-anuncio-revisao.html" || path === "/admin-pedidos-operacao.html",
    settings: path === "/configuracoes.html"
  };
  // Perfil de outra pessoa: nenhum item do menu fica marcado (nem pelo caminho de reserva).
  const viewingOtherProfile = Boolean(NAVIGATION_REGISTRY?.isOtherPersonProfile?.(path));
  const isActive = (id) => viewingOtherProfile ? false : (registryActiveId ? registryActiveId === id : Boolean(fallbackState[id]));

  const stateMap = new Map([
    [".nav-link--home", isActive("home")],
    [".nav-link--orders", isActive("orders")],
    [".nav-link--messages", isActive("messages")],
    [".nav-link--notifications", isActive("notifications")],
    [".nav-link--communities", isActive("communities")],
    [".nav-link--products", isActive("products")],
    [".nav-link--profile", isActive("profile")],
    [".nav-link--wallet", isActive("wallet")],
    [".nav-link--admin", isActive("admin") && path !== "/admin-pedidos-operacao.html"],
    [".nav-link--admin-operations", path === "/admin-pedidos-operacao.html"],
    [".nav-link--settings", isActive("settings")]
  ]);

  document.querySelectorAll(".sidebar .nav-link").forEach((link) => {
    link.classList.remove("is-active");
    link.removeAttribute("aria-current");
  });

  stateMap.forEach((active, selector) => {
    document.querySelectorAll(selector).forEach((node) => {
      node.classList.toggle("is-active", active);
      if (active) node.setAttribute("aria-current", "page");
    });
  });
};

window.Doke.syncAccountNavigationState = (pathOverride = null) => {
  syncOwnerProfileLinks();
  updateSidebarActiveState(pathOverride);
};

const syncSettingsLinks = () => {
  document.querySelectorAll('.nav-link--settings, .nav-link--profile, .profile-dropdown__item').forEach((link) => {
    const text = (link.textContent || '').trim().toLowerCase();

    if (link.classList.contains('nav-link--settings') || text.includes('configurações')) {
      if (link.tagName === 'A') link.setAttribute('href', 'configuracoes.html');
    }

    if (link.classList.contains('nav-link--profile') || text.includes('meu perfil') || text === 'perfil') {
      if (link.tagName === 'A') link.setAttribute('href', getOwnerProfileHref());
    }
  });
};


const syncAuthUi = () => {
  syncSettingsLinks();
  syncOwnerProfileLinks();
  syncProfessionalOwnerProfileRoute();
  if (!authService) return;

  const avatar = document.querySelector(".avatar");
  const session = authService.getSession();

  if (avatar) {
    if (session && session.user) {
      avatar.textContent = session.user.initials || "K";
      avatar.title = session.user.email || session.user.phone || session.user.name;
    } else {
      avatar.textContent = "K";
      avatar.title = "Conta Kontrat";
    }
  }

};


let headerProfileLocation = null;

const formatLocality = (city, state) => city && state ? [city, state].join(", ") : "";

const syncHeaderLocation = () => {
  const user = window.Doke.session?.getCurrentUser?.();
  if (headerProfileLocation && headerProfileLocation.userId !== user?.id) headerProfileLocation = null;
  let address = null;
  let storedCity = "";
  try {
    storedCity = window.localStorage.getItem("doke.profileLocation") || "";
    address = JSON.parse(window.localStorage.getItem("doke.defaultServiceLocation") || "null");
  } catch {}
  const profile = user?.profile;
  const value = formatLocality(address?.cidade, address?.uf) || address?.titulo || address?.rua
    || headerProfileLocation?.value || formatLocality(profile?.city || user?.city, profile?.state || user?.state)
    || storedCity;
  document.querySelectorAll("[data-topbar-location-value]").forEach((node) => {
    const label = value || node.dataset.locationFallback || "Adicionar endereço";
    if (node.textContent !== label) node.textContent = label;
  });
};

window.Doke.syncHeaderLocation = syncHeaderLocation;
window.Doke.setHeaderProfileLocation = (userId, profile) => {
  if (!userId || userId !== window.Doke.session?.getCurrentUser?.()?.id) return;
  headerProfileLocation = { userId, value: formatLocality(profile?.city, profile?.state) };
  // Guardada para a próxima tela abrir já com a cidade; session.js apaga na troca de conta.
  try { if (headerProfileLocation.value) window.localStorage.setItem("doke.profileLocation", headerProfileLocation.value); } catch {}
  syncHeaderLocation();
};

document.addEventListener("doke:service-location-change", syncHeaderLocation);
document.addEventListener("doke:auth-session-change", syncHeaderLocation);
["doke:profile-reconciled", "doke:profile-updated"].forEach((name) => {
  window.addEventListener(name, ({ detail }) => {
    if (detail?.profile) window.Doke.setHeaderProfileLocation(detail.userId, detail.profile);
  });
});

const closeProfileMenu = () => {
  const profileMenu = document.querySelector("[data-profile-menu]");
  const profileMenuToggle = document.querySelector("[data-profile-menu-toggle]");
  if (!profileMenu || !profileMenuToggle) return;
  profileMenu.hidden = true;
  profileMenuToggle.setAttribute("aria-expanded", "false");
};

const closeSecondaryHeaderMenus = () => {
  const homeProfileMenu = document.querySelector("[data-home-profile-menu]");
  const homeAccountMenu = document.querySelector("[data-home-account-menu]");
  const homeProfileToggle = document.querySelector("[data-home-profile-menu-toggle]");
  const homeAccountToggle = document.querySelector("[data-home-account-menu-toggle]");

  if (homeProfileMenu) homeProfileMenu.hidden = true;
  if (homeAccountMenu) homeAccountMenu.hidden = true;
  homeProfileToggle?.setAttribute("aria-expanded", "false");
  homeAccountToggle?.setAttribute("aria-expanded", "false");
};

const toggleSecondaryHeaderMenu = (menuSelector, toggle) => {
  const menu = document.querySelector(menuSelector);
  if (!menu || !toggle) return;
  const shouldOpen = menu.hidden;
  closeSecondaryHeaderMenus();
  menu.hidden = !shouldOpen;
  toggle.setAttribute("aria-expanded", shouldOpen ? "true" : "false");
};

const closeMobileSearch = () => {
  body.classList.remove("mobile-search-active");
};

const HEADER_SEARCH_SELECTOR = ".app-header .home-side-meta__search-form";

const headerSearchPlaceholderForPage = () => {
  const page = document.body?.dataset?.page || "";
  const labels = {
    pedidos: "Buscar pedidos",
    notificacoes: "Buscar notificações",
    mensagens: "Buscar conversas",
    comunidade: "Buscar comunidades",
    carteira: "Buscar carteira",
    configuracoes: "Buscar configurações",
    ajuda: "Buscar ajuda"
  };
  return labels[page] || "Buscar serviço";
};

const ensureHeaderSearchDisclosure = (trigger) => {
  if (!trigger) return null;
  const group = trigger.closest(".home-side-meta__group, .app-header__group, [data-header-slot]");
  if (!group) return null;

  let form = group.querySelector(".home-side-meta__search-form");
  if (!form) {
    form = document.createElement("form");
    form.className = "home-side-meta__search-form";
    form.setAttribute("action", "resultados.html");
    form.setAttribute("role", "search");
    form.setAttribute("aria-label", trigger.getAttribute("aria-label") || "Busca rápida");

    const label = document.createElement("label");
    label.className = "home-side-meta__search-label doke-label";
    const id = `doke-header-search-${document.body?.dataset?.page || "page"}`;
    label.setAttribute("for", id);
    label.textContent = "Buscar";

    const input = document.createElement("input");
    input.id = id;
    input.className = "home-side-meta__search-input doke-input";
    input.type = "search";
    input.name = "q";
    input.placeholder = headerSearchPlaceholderForPage();
    input.autocomplete = "off";

    form.append(label, input);
    trigger.insertAdjacentElement("afterend", form);
  }

  if (!form.hasAttribute("data-header-search-disclosure")) {
    form.setAttribute("data-header-search-disclosure", "");
  }

  if (!form.querySelector(".home-side-meta__search-close")) {
    const close = document.createElement("button");
    close.type = "button";
    close.className = "home-side-meta__search-close doke-close-button doke-icon-btn doke-icon-btn--flat";
    close.setAttribute("aria-label", "Fechar busca");
    close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>';
    close.addEventListener("click", () => clearHeaderSearch(form));
    form.addEventListener("keydown", (event) => {
      if (event.key === "Escape") clearHeaderSearch(form);
    });
    form.append(close);
  }

  if (!form.getAttribute("action") && !form.querySelector("[data-notifications-search], [data-community-search]")) {
    form.setAttribute("action", "resultados.html");
  }

  return form;
};

const setHeaderSearchExpanded = (form, expanded) => {
  if (!form) return;
  const header = form.closest(".app-header");
  const trigger = header?.querySelector(".home-side-meta__search");
  form.classList.toggle("is-expanded", expanded);
  form.toggleAttribute("data-search-expanded", expanded);
  header?.classList.toggle("is-search-expanded", expanded);
  trigger?.setAttribute("aria-expanded", expanded ? "true" : "false");
};

// Limpa o texto (avisando a lista que filtra por ele) e fecha o campo.
const clearHeaderSearch = (form) => {
  const input = form.querySelector("input[type='search'], input[type='text']");
  if (input?.value) {
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  setHeaderSearchExpanded(form, false);
};

const closeHeaderSearchDisclosures = (except = null) => {
  document.querySelectorAll(HEADER_SEARCH_SELECTOR).forEach((form) => {
    if (form === except) return;
    const input = form.querySelector("input[type='search'], input[type='text']");
    if (String(input?.value || "").trim()) return;
    setHeaderSearchExpanded(form, false);
  });
};

const usesPageSearchOnlyMobile = () =>
  window.innerWidth <= 767 &&
  ["/pedidos.html", "/mensagens.html", "/notificacoes.html"].includes(getCurrentPath());

const navigateToSearchResults = (value) => {
  const cleanValue = String(value || "").trim();
  if (!cleanValue) return;

  const nextUrl = new URL("resultados.html", window.location.href);
  nextUrl.searchParams.set("q", cleanValue);

  if (window.DokeNavigate) {
    window.DokeNavigate(nextUrl.toString());
  } else {
    window.location.href = nextUrl.toString();
  }
};

const syncTopbarScrollState = () => {
  document.querySelector(".topbar")?.classList.toggle("is-scrolled", window.scrollY > 18);
};


const HEADER_ACTION_ROUTES = new Map([
  ["novidades", "novidades.html"],
  ["noticias", "novidades.html"],
  ["notícias", "novidades.html"],
  ["ajuda", "ajuda.html"],
  ["suporte", "ajuda.html"],
  ["ajuda e suporte", "ajuda.html"],
  ["notificacoes", "notificacoes.html"],
  ["notificações", "notificacoes.html"],
  ["pedidos", "pedidos.html"],
  ["comunidade", "comunidade.html"],
  ["mensagens", "mensagens.html"],
  ["carteira", "carteira.html"],
  ["admin", "admin.html"],
  ["configuracoes", "configuracoes.html"],
  ["configurações", "configuracoes.html"],
]);

const normalizeHeaderActionLabel = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

const resolveHeaderActionHref = (trigger) => {
  if (!trigger) return "";
  if (isAccountProfileNavigationTarget(trigger)) return getOwnerProfileHref();
  const explicitHref = trigger.getAttribute("data-header-nav") || trigger.getAttribute("href");
  if (explicitHref) return explicitHref;

  const label = normalizeHeaderActionLabel(
    trigger.getAttribute("aria-label") || trigger.textContent || ""
  );
  if (!label) return "";

  for (const [key, href] of HEADER_ACTION_ROUTES) {
    if (label === key || label.includes(key)) return href;
  }

  return "";
};

const navigateHeaderAction = (href) => {
  if (!href) return;
  const targetUrl = new URL(href, window.location.href);

  if (window.DokeNavigate && isInternalViewUrl(targetUrl.href) && !shouldBypassShellSwap(targetUrl.href)) {
    window.DokeNavigate(targetUrl.href);
    return;
  }

  window.location.href = targetUrl.href;
};

const normalizeHeaderActionButtons = () => {
  document.querySelectorAll(".home-side-meta__alert").forEach((button) => {
    if (!(button instanceof HTMLElement)) return;
    const href = resolveHeaderActionHref(button);
    if (!href) return;
    button.setAttribute("data-header-nav", href);
    if (button.tagName === "BUTTON" && !button.getAttribute("type")) {
      button.setAttribute("type", "button");
    }
  });
};


const BASE_SHELL_STYLE_PATTERNS = [
  /assets\/css\/core\/tokens\.css$/i,
  /assets\/css\/core\/base\.css$/i,
  /assets\/css\/core\/layout\.css$/i,
  /assets\/css\/core\/components\.css$/i
];

// Endereço igual ao da página, com a versão: diferente, o arquivo baixa duas vezes (test-preload-hints.js).
const INTERNAL_VIEW_STYLE_HINTS = {
  "/inicio.html": [
    "assets/css/components/search-panel.css?v=20261230-inicio-122",
    "assets/css/components/search-ai.css?v=20261230-inicio-167"
  ],
  "/resultados.html": [
    "assets/css/components/search-categories.css?v=20261230-inicio-61",
    "assets/css/components/search-panel.css?v=20261230-inicio-122",
    "assets/css/components/search-ai.css?v=20261230-inicio-167",
    "assets/css/components/profile-products.css?v=20261230-inicio-97",
    "assets/css/components/store-card.css?v=20261230-inicio-167",
    "assets/css/pages/home/products-row.css?v=20261230-inicio-18",
    "assets/css/pages/search-results.css?v=20261230-inicio-169"
  ],
  "/pedidos.html": [
    "assets/css/pages/pedidos-foundation.css?v=20261230-inicio-168",
    "assets/css/components/compare-proposals.css?v=20261230-cores-2",
    "assets/css/components/product-orders.css?v=20261230-inicio-87",
    "assets/css/components/overlays/test-payment-dialog.css?v=20261230-uma-versao-1"
  ],
  "/mensagens.html": [
    "assets/css/pages/messaging-foundation.css?v=20261230-inicio-170"
  ],
  "/notificacoes.html": [
    "assets/css/pages/notificacoes-foundation.css?v=20261230-inicio-168"
  ],
  "/ia.html": [
    "assets/css/pages/ia-foundation.css?v=20261230-inicio-167"
  ],
  "/novidades.html": [
    "assets/css/pages/novidades-foundation.css?v=20261230-inicio-136"
  ],
  "/ajuda.html": [
    "assets/css/pages/ajuda-foundation.css?v=20261230-inicio-168"
  ],
  "/carteira.html": [
    "assets/css/pages/carteira-foundation.css?v=20261230-inicio-170"
  ],
  "/admin.html": [
    "assets/css/components/profile-products.css?v=20261230-inicio-97",
    "assets/css/components/product-view.css?v=20261230-inicio-60",
    "assets/css/pages/admin-foundation.css?v=20261230-inicio-168"
  ],
  "/admin-pedidos-operacao.html": [
    "assets/css/pages/admin-foundation.css?v=20261230-inicio-168",
    "assets/css/pages/admin-order-operations.css?v=20261230-letra-1"
  ],
  "/comunidade.html": [
    "assets/css/pages/comunidade-foundation.css?v=20261230-inicio-168",
    "assets/css/pages/comunidade-ui-foundation.css?v=20261230-letra-1",
    "assets/css/pages/comunidade-post-shell-foundation.css?v=20261230-inicio-168"
  ],
  "/comunidade-interna.html": [
    "assets/css/pages/comunidade-interna-foundation.css?v=20261230-inicio-136"
  ],
  "/produtos.html": [
    "assets/css/pages/produtos-foundation.css?v=20261230-inicio-168",
    "assets/css/components/cart.css?v=20261230-inicio-31",
    "assets/css/components/product-orders.css?v=20261230-inicio-87",
    "assets/css/components/overlays/test-payment-dialog.css?v=20261230-uma-versao-1"
  ],
  "/perfil.html": [
    "assets/css/pages/profile-foundation.css?v=20261230-inicio-136"
  ],
  "/configuracoes.html": [
    "assets/css/pages/configuracoes-foundation.css?v=20261230-inicio-168"
  ],
  "/verificacao-profissional.html": [
    "assets/css/pages/verificacao-profissional-foundation.css?v=20261230-inicio-136"
  ],
  "/detalhe-anuncio.html": [
    "assets/css/pages/marketplace-detail-foundation.css?v=20261230-inicio-136",
    "assets/css/components/profile-products.css?v=20261230-inicio-97",
    "assets/css/components/store-card.css?v=20261230-inicio-167",
    "assets/css/pages/home/products-row.css?v=20261230-inicio-18"
  ]
};

const preloadedStyleHrefs = new Set();

const INTERNAL_VIEW_SCRIPT_HINTS = {
  "/inicio.html": [
    "assets/js/pages/search-data.js?v=20261230-inicio-166",
    "assets/js/pages/home/filters.js?v=20261214-cep-v1",
    "assets/js/pages/home/search.js",
    "assets/js/pages/search/ai-search.js?v=20261230-inicio-148",
    "assets/js/components/voice-search.js?v=20261230-inicio-117",
    "assets/js/components/search-guide.js?v=20261230-inicio-126",
    "assets/js/components/search-sections.js?v=20261230-inicio-122",
    "assets/js/pages/home/search-panel.js?v=20261230-inicio-162",
    "assets/js/components/cep-dialog.js?v=20261214-cep-v1",
    "assets/js/pages/home.js?v=20261230-inicio-115"
  ],
  "/resultados.html": [
    "assets/js/services/postal-code-service.js?v=20261230-inicio-47",
    "assets/js/services/search-demand-service.js?v=20261225-registro-v1",
    "assets/js/pages/search-data.js?v=20261230-inicio-166",
    "assets/js/components/publication-viewer.js?v=20261215-modal-v1",
    "assets/js/pages/home/workers.js?v=20261230-inicio-152",
    "assets/js/components/cep-dialog.js?v=20261214-cep-v1",
    "assets/js/pages/search/results-match.js?v=20261228-match-v1",
    "assets/js/pages/search/results-skeleton-shape.js?v=20261230-inicio-154",
    "assets/js/pages/search/ai-search.js?v=20261230-inicio-148",
    "assets/js/pages/search/product-results.js?v=20261230-inicio-162",
    "assets/js/pages/search-results.js?v=20261230-inicio-161",
    "assets/js/components/voice-search.js?v=20261230-inicio-117",
    "assets/js/components/search-guide.js?v=20261230-inicio-126",
    "assets/js/components/search-sections.js?v=20261230-inicio-122",
    "assets/js/pages/home/search-panel.js?v=20261230-inicio-162"
  ],
  "/pedidos.html": [
    "assets/js/components/load-failed.js?v=20261230-tentar-1",
    "assets/js/components/decline-reason-dialog.js?v=20261229-motivo-1",
    "assets/js/components/live-reload.js?v=20261229-motivo-1",
    "assets/js/components/profile-products.js?v=20261230-inicio-153",
    "assets/js/components/payment/test-payment-dialog.js?v=20261230-cpf-3",
    "assets/js/components/product-orders.js?v=20261230-inicio-168",
    "assets/js/components/orders-products.js?v=20261230-inicio-35",
    "assets/js/components/compare-proposals.js?v=20261229-revisao-v1",
    "assets/js/pages/pedidos.js?v=20261230-singular-1"
  ],
  "/mensagens.html": [
    "assets/js/components/chat-composer-tools.js?v=20261219-mais-v1",
    "assets/js/pages/mensagens.js?v=20261230-inicio-170"
  ],
  "/notificacoes.html": [
    "assets/js/pages/notificacoes.js?v=20261230-inicio-136"
  ],
  "/ia.html": [
    "assets/js/repositories/favorites-repository.js?v=20261224-textos-v1",
    "assets/js/services/favorites-service.js?v=20261230-uma-versao-1",
    "assets/js/components/service-favorites-controller.js?v=20261225-entrar-v3",
    "assets/js/core/service-price.js?v=20261230-preco-1",
    "assets/js/components/public-service-card.js?v=20261230-inicio-128",
    "assets/js/repositories/search-repository.js?v=20261230-inicio-150",
    "assets/js/pages/search-data.js?v=20261230-inicio-166",
    "assets/js/pages/search/ai-search.js?v=20261230-inicio-148",
    "assets/js/components/voice-search.js?v=20261230-inicio-117",
    "assets/js/components/profile-products.js?v=20261230-inicio-153",
    "assets/js/components/store-card.js?v=20261230-inicio-158",
    "assets/js/components/search-guide.js?v=20261230-inicio-126",
    "assets/js/components/search-guide-products.js?v=20261230-inicio-120",
    "assets/js/pages/ia.js?v=20261230-inicio-150"
  ],
  "/novidades.html": [
    "assets/js/components/load-failed.js?v=20261230-tentar-1",
    "assets/js/components/platform-news.js?v=20261219-novidades-v1",
    "assets/js/pages/novidades.js?v=20261230-paginas-1"
  ],
  "/ajuda.html": [
    "assets/js/ui/system-dialog.js?v=20261230-inicio-73",
    "assets/js/components/support-tickets.js?v=20261230-erro-claro-1",
    "assets/js/pages/ajuda.js?v=20261230-copiar-1",
    "assets/js/components/doke-lite-select.js?v=20261229-topo-1"
  ],
  "/carteira.html": [
    "assets/js/components/wallet-rentals.js?v=20261229-carteira-aluguel-1",
    "assets/js/pages/carteira.js?v=20261230-copiar-1"
  ],
  "/admin.html": [
    "assets/js/ui/admin-view-tabs.js?v=20261230-uma-versao-1",
    "assets/js/ui/system-dialog.js?v=20261230-inicio-73",
    "assets/js/pages/admin-publication-reports.js?v=20261230-inicio-168",
    "assets/js/pages/admin-search-demand.js?v=20261225-procuras-v1",
    "assets/js/components/support-tickets.js?v=20261230-erro-claro-1",
    "assets/js/pages/admin-support-tickets.js?v=20261219-aviso-v1",
    "assets/js/pages/admin.js?v=20261230-inicio-168",
    "assets/js/components/doke-lite-select.js?v=20261229-topo-1",
    "assets/js/components/platform-news.js?v=20261219-novidades-v1",
    "assets/js/pages/admin-news.js?v=20261230-erro-claro-1",
    "assets/js/components/media-lightbox.js?v=20261230-texto-seguro-1",
    "assets/js/pages/admin-certificates.js?v=20261225-padrao-v3",
    "assets/js/components/profile-products.js?v=20261230-inicio-153",
    "assets/js/components/product-view.js?v=20261229-semana-v1",
    "assets/js/pages/admin-products.js?v=20261229-aluguel-v1"
  ],
  "/admin-pedidos-operacao.html": [
    "assets/js/repositories/order-event-operations-repository.js?v=20260722-error-budget-v1",
    "assets/js/ui/admin-view-tabs.js?v=20261230-uma-versao-1",
    "assets/js/pages/admin-order-operations.js?v=20261230-textos-1"
  ],
  "/comunidade.html": [
    "assets/js/components/chat-composer-tools.js?v=20261219-mais-v1",
    "assets/js/components/chat-dialog.js?v=20261229-pedido-3",
    "assets/js/components/chat-audio-player.js?v=20261213-audio-button-v1",
    "assets/js/components/media-lightbox.js?v=20261230-texto-seguro-1",
    "assets/js/components/chat-message-menu.js?v=20261230-inicio-136",
    "assets/js/pages/comunidade.js?v=20261230-inicio-98"
  ],
  "/comunidade-interna.html": [
    "assets/js/pages/comunidade-interna.js?v=20261230-junto-1"
  ],
  "/perfil.html": [
    "assets/js/controllers/perfil-controller.js?v=20260501-stage31-domain-services"
  ],
  "/detalhe-anuncio.html": [
    "assets/js/components/profile-products.js?v=20261230-inicio-153",
    "assets/js/components/store-card.js?v=20261230-inicio-158",
    "assets/js/pages/home/products-row.js?v=20261230-inicio-1",
    "assets/js/pages/detalhe-anuncio.js?v=20261230-inicio-29"
  ],
  "/orcamento.html": [
    "assets/js/pages/orcamento.js?v=20261230-copiar-1"
  ],
  "/tornar-profissional.html": [
    "assets/js/pages/tornar-profissional.js?v=20261230-inicio-47"
  ],
  "/verificacao-profissional.html": [
    "assets/js/pages/verificacao-profissional.js?v=20261230-inicio-47"
  ]
};

const preloadedScriptHrefs = new Set();
const prefetchedInternalViews = new Map();


const hintInternalViewStyles = (href) => {
  const path = getCurrentPath(href);
  const hints = INTERNAL_VIEW_STYLE_HINTS[path] || [];

  hints.forEach((styleHref) => {
    const absolute = new URL(styleHref, window.location.href).href;
    if (preloadedStyleHrefs.has(absolute)) return;
    if (document.querySelector(`link[rel="preload"][as="style"][href="${styleHref}"]`)) {
      preloadedStyleHrefs.add(absolute);
      return;
    }

    const preload = document.createElement("link");
    preload.rel = "preload";
    preload.as = "style";
    preload.href = styleHref;
    preload.setAttribute("data-doke-style-hint", "true");
    preload.addEventListener("load", () => preloadedStyleHrefs.add(absolute), { once: true });
    preload.addEventListener("error", () => preloadedStyleHrefs.delete(absolute), { once: true });
    document.head.appendChild(preload);
    preloadedStyleHrefs.add(absolute);
  });
};


const hintInternalViewScripts = (href) => {
  const path = getCurrentPath(href);
  const hints = INTERNAL_VIEW_SCRIPT_HINTS[path] || [];

  hints.forEach((scriptHref) => {
    const absolute = new URL(scriptHref, window.location.href).href;
    if (preloadedScriptHrefs.has(absolute)) return;

    const preload = document.createElement("link");
    preload.rel = "preload";
    preload.as = "script";
    preload.href = scriptHref;
    preload.setAttribute("data-doke-script-hint", "true");
    document.head.appendChild(preload);
    preloadedScriptHrefs.add(absolute);
  });
};

const prefetchInternalViewDocument = (href) => {
  try {
    const url = new URL(href, window.location.href);
    const key = url.pathname + url.search;
    if (prefetchedInternalViews.has(key)) return;

    const request = fetch(key, {
      headers: { "X-Requested-With": "doke-shell" }
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Falha ao pré-carregar ${key}`);
        }
        return response.text();
      })
      .catch(() => null);

    prefetchedInternalViews.set(key, request);
  } catch {}
};

const warmInternalViewLink = (link) => {
  if (!link || !isInternalViewUrl(link.href) || shouldBypassShellSwap(link.href)) return;
  hintInternalViewStyles(link.href);
  hintInternalViewScripts(link.href);
  prefetchInternalViewDocument(link.href);
};

const getPrimaryNavigationLinks = () =>
  document.querySelectorAll('.sidebar a[href], .bottom-nav a[href], .doke-bottom-nav a[href], [data-header-nav][href]');

const warmPriorityInternalViews = () => {
  // Native navigation already owns its low-priority document prefetch.
  if (!isInstantShellNavigationEnabled()) return;
  [
    'perfil-profissional.html',
    'meu-perfil.html',
    'comunidade.html',
    'comunidade-interna.html'
  ].forEach((href) => {
    try {
      hintInternalViewStyles(href);
      hintInternalViewScripts(href);
      prefetchInternalViewDocument(href);
    } catch (error) {}
  });
};

const scheduleSidebarViewHints = () => {
  if (sidebarViewsHinted) return;
  sidebarViewsHinted = true;

  // Navegação de menu precisa parecer instantânea. Pré-aquecemos as telas
  // principais cedo, não apenas em hover, para evitar o clique frio.
  const warm = () => {
    getPrimaryNavigationLinks().forEach(warmInternalViewLink);
    warmPriorityInternalViews();
  };
  warm();
  window.setTimeout(warm, 350);
};

const syncStylesFromDocument = async (nextDoc) => {
  const currentHead = document.head;
  const existing = new Set(
    [...currentHead.querySelectorAll('link[rel="stylesheet"]')].map((node) => new URL(node.href, window.location.href).href)
  );

  const pending = [];
  const staged = [];

  nextDoc.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
    const href = link.getAttribute('href');
    if (!href) return;
    const absolute = new URL(href, window.location.href).href;
    if (BASE_SHELL_STYLE_PATTERNS.some((pattern) => pattern.test(absolute))) {
      return;
    }
    if (existing.has(absolute)) return;

    const clone = document.createElement('link');
    const originalMedia = link.getAttribute('media') || 'all';
    clone.rel = 'stylesheet';
    clone.href = href;
    clone.media = 'not all';
    clone.setAttribute('data-doke-dynamic-style', 'true');
    clone.setAttribute('data-doke-staged-style', 'true');
    clone.setAttribute('data-doke-original-media', originalMedia);

    const loaded = new Promise((resolve, reject) => {
      // Sem a folha, não trocar a tela: quem chama faz o carregamento completo.
      const fail = () => {
        window.clearTimeout(timeoutId);
        reject(new Error(`CSS da rota não carregou: ${href}`));
      };
      const timeoutId = window.setTimeout(fail, 5000);
      clone.addEventListener('load', () => {
        window.clearTimeout(timeoutId);
        resolve();
      }, { once: true });
      clone.addEventListener('error', fail, { once: true });
    });

    currentHead.appendChild(clone);
    existing.add(absolute);
    staged.push(clone);
    pending.push(loaded);
  });

  if (pending.length) {
    try {
      await Promise.all(pending);
    } catch (error) {
      discardStagedStyles(staged);
      throw error;
    }
  }

  return staged;
};

const activateStagedStyles = (stagedStyles = []) => {
  stagedStyles.forEach((node) => {
    if (!node?.isConnected) return;
    node.media = node.getAttribute('data-doke-original-media') || 'all';
    node.removeAttribute('data-doke-staged-style');
    node.removeAttribute('data-doke-original-media');
  });
};

const discardStagedStyles = (stagedStyles = []) => {
  stagedStyles.forEach((node) => {
    if (node?.isConnected && node.getAttribute('data-doke-staged-style') === 'true') {
      node.remove();
    }
  });
};

const canonicalRouteScriptKey = (src) => {
  try {
    const url = new URL(src, window.location.href);
    url.search = "";
    url.hash = "";
    return url.href;
  } catch {
    return String(src || "");
  }
};

const ensureScriptsFromDocument = async (nextDoc) => {
  const existingScripts = new Map([...document.querySelectorAll('script[src]')].map((node) => [canonicalRouteScriptKey(node.src), node]));
  const existing = new Set(existingScripts.keys());
  const scripts = [...nextDoc.querySelectorAll('script[src]')]
    .map((node) => node.getAttribute('src'))
    .filter(Boolean)
    .filter((src) => !/assets\/js\/core\/(?:navigation-lifecycle|app|stable-shell-router|social-page-router|runtime-config|feature-flags)\.js(?:\?.*)?$/i.test(src));

  for (const src of scripts) {
    const absolute = new URL(src, window.location.href).href;
    const key = canonicalRouteScriptKey(absolute);
    const existingScript = existingScripts.get(key);
    const shouldReloadCommunityRoomScript = /assets\/js\/pages\/comunidade-interna\.js$/i.test(key) && existingScript && existingScript.src !== absolute;
    if (existing.has(key) && !shouldReloadCommunityRoomScript) continue;
    if (shouldReloadCommunityRoomScript) {
      existingScript.remove();
      existing.delete(key);
      existingScripts.delete(key);
    }
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = false;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`Falha ao carregar script: ${src}`));
      document.body.appendChild(script);
      existing.add(key);
      existingScripts.set(key, script);
    });
  }
};

const syncShellFromDocument = (nextDoc) => {
  // Keep shell chrome stable across internal navigations to avoid
  // sidebar/header flicker, logo reload, and mobile-search jank.
  const currentScrim = document.querySelector('.mobile-scrim');
  const nextScrim = nextDoc.querySelector('.mobile-scrim');
  const currentTopbarRight = document.querySelector('.topbar__right');
  const nextTopbarRight = nextDoc.querySelector('.topbar__right');

  if (!currentScrim && nextScrim) {
    document.body.appendChild(nextScrim.cloneNode(true));
  }

  // The profile dropdown lives inside the stable shell header. Without
  // syncing this region, internal navigations keep showing stale menu
  // content until a full refresh.
  if (currentTopbarRight && nextTopbarRight) {
    currentTopbarRight.replaceWith(nextTopbarRight.cloneNode(true));
  }
};


const cleanupDynamicStyles = (nextDoc) => {
  const nextStyles = new Set(
    [...nextDoc.querySelectorAll('link[rel="stylesheet"]')]
      .map((node) => node.getAttribute("href"))
      .filter(Boolean)
      .map((href) => new URL(href, window.location.href).href)
  );

  document.querySelectorAll('link[rel="stylesheet"]').forEach((node) => {
    const absolute = new URL(node.href, window.location.href).href;
    if (BASE_SHELL_STYLE_PATTERNS.some((pattern) => pattern.test(absolute))) return;
    if (!nextStyles.has(absolute)) {
      node.remove();
    }
  });
};

const syncStandaloneUiFromDocument = (nextDoc) => {
  const currentModal = document.querySelector(".ui-modal");
  const nextModal = nextDoc.querySelector(".ui-modal");

  if (currentModal && !nextModal) {
    currentModal.remove();
    return;
  }

  if (!currentModal && nextModal) {
    document.body.appendChild(nextModal.cloneNode(true));
    return;
  }

  if (currentModal && nextModal) {
    currentModal.replaceWith(nextModal.cloneNode(true));
  }
};


const initChipRails = () => {
  document.querySelectorAll('[data-chip-arrow]').forEach((button) => {
    if (button.dataset.boundChipArrow === 'true') return;
    button.dataset.boundChipArrow = 'true';
    button.addEventListener('click', () => {
      const targetId = button.getAttribute('data-chip-target');
      const track = targetId ? document.getElementById(targetId) : null;
      if (!track) return;
      const direction = button.getAttribute('data-chip-arrow') === 'next' ? 1 : -1;
      const amount = Math.max(180, track.clientWidth * 0.55);
      track.scrollBy({ left: amount * direction, behavior: 'smooth' });
    });
  });
};

// Lista longa (cidades, por exemplo) ganha um campo para digitar; a busca ignora acentos.
const UI_SELECT_SEARCH_FROM = 15;
const normalizeUiSelectText = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

const createUiSelectSearch = (menu) => {
  const field = document.createElement("input");
  field.type = "search";
  field.className = "ui-select__search doke-input";
  field.placeholder = "Digite para procurar";
  field.setAttribute("aria-label", "Procurar na lista");
  field.autocomplete = "off";

  const empty = document.createElement("p");
  empty.className = "ui-select__empty";
  empty.textContent = "Nada com esse nome.";

  const filter = () => {
    const typed = normalizeUiSelectText(field.value);
    let shown = 0;
    menu.querySelectorAll(".ui-select__option").forEach((option) => {
      option.hidden = Boolean(typed) && !normalizeUiSelectText(option.textContent).includes(typed);
      if (!option.hidden) shown += 1;
    });
    empty.hidden = shown > 0;
  };

  // O campo mora dentro de formulários de filtro: o que se digita nele não é uma escolha.
  field.addEventListener("input", (event) => { event.stopPropagation(); filter(); });
  field.addEventListener("change", (event) => event.stopPropagation());
  field.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const typed = normalizeUiSelectText(field.value);
    if (!typed) return;
    const found = [...menu.querySelectorAll(".ui-select__option:not([hidden])")];
    // O nome que começa com o que foi digitado vale mais que o que só contém.
    (found.find((option) => normalizeUiSelectText(option.textContent).startsWith(typed)) || found[0])?.click();
  });

  return { field, empty, filter };
};

const createUiSelectApi = () => {
  const registry = new Map();

  const pruneDisconnected = () => {
    registry.forEach((instance, select) => {
      if (select.isConnected && instance.root.isConnected) return;
      registry.delete(select);
    });
  };

  const closeAll = (exceptSelect = null) => {
    pruneDisconnected();
    registry.forEach((instance, select) => {
      if (exceptSelect && select === exceptSelect) return;
      instance.root.classList.remove("is-open");
      instance.menu.hidden = true;
      instance.trigger.setAttribute("aria-expanded", "false");
    });
  };

  const refreshInstance = (select) => {
    const instance = registry.get(select);
    if (!instance) return;

    const selectedOption = select.options[select.selectedIndex];
    instance.label.textContent = selectedOption?.textContent || select.options[0]?.textContent || "";
    instance.root.classList.toggle("has-value", Boolean(select.value));
    instance.menu.replaceChildren();
    const searchable = select.options.length > UI_SELECT_SEARCH_FROM;
    if (searchable) {
      instance.search = instance.search || createUiSelectSearch(instance.menu);
      instance.menu.append(instance.search.field);
    }

    [...select.options].forEach((option) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ui-select__option";
      button.textContent = option.textContent;
      button.dataset.value = option.value;

      if (option.value === select.value) {
        button.classList.add("is-selected");
      }

      button.addEventListener("click", () => {
        select.value = option.value;
        refreshInstance(select);
        closeAll();
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });

      instance.menu.appendChild(button);
    });

    if (searchable) {
      instance.menu.append(instance.search.empty);
      instance.search.filter();
    }
  };

  const isSelectElement = (node) => node instanceof HTMLSelectElement;

  const refresh = (target = document) => {
    pruneDisconnected();

    if (isSelectElement(target)) {
      refreshInstance(target);
      return;
    }

    const root = target && typeof target.querySelectorAll === "function" ? target : document;
    enhanceAll(root);
    pruneDisconnected();

    registry.forEach((instance, select) => {
      if (root === document || root === select || root.contains(select) || root.contains(instance.root)) {
        refreshInstance(select);
      }
    });
  };

  const enhance = (select) => {
    pruneDisconnected();
    if (!select || registry.has(select)) return select;

    const wrapper = document.createElement("div");
    wrapper.className = "ui-select";

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "ui-select__trigger";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    trigger.innerHTML = `
      <span class="ui-select__label"></span>
      <span class="ui-select__caret" aria-hidden="true"></span>
    `;

    const menu = document.createElement("div");
    menu.className = "ui-select__menu";
    menu.hidden = true;

    select.classList.add("ui-select__native");
    select.parentNode.insertBefore(wrapper, select);
    wrapper.appendChild(select);
    wrapper.appendChild(trigger);
    wrapper.appendChild(menu);

    const instance = {
      root: wrapper,
      trigger,
      menu,
      label: trigger.querySelector(".ui-select__label")
    };

    registry.set(select, instance);

    trigger.addEventListener("click", () => {
      const isOpen = !menu.hidden;
      closeAll(select);
      menu.hidden = isOpen;
      wrapper.classList.toggle("is-open", !isOpen);
      trigger.setAttribute("aria-expanded", String(!isOpen));
      if (!isOpen && instance.search) {
        instance.search.field.value = "";
        instance.search.filter();
        // No toque, o teclado só abre se a pessoa encostar no campo.
        if (window.matchMedia("(pointer: fine)").matches) instance.search.field.focus({ preventScroll: true });
        // No celular o campo sobe, para a lista e o teclado caberem abaixo dele.
        else wrapper.scrollIntoView({ block: "start", behavior: "smooth" });
      }
    });

    select.addEventListener("change", () => {
      refreshInstance(select);
    });

    refreshInstance(select);
    return select;
  };

  const enhanceAll = (root = document) => {
    root.querySelectorAll("select[data-ui-select]").forEach((select) => {
      enhance(select);
    });
  };

  document.addEventListener("pointerdown", (event) => {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest("a[href]");
  if (!link || !isInternalViewUrl(link.href) || shouldBypassShellSwap(link.href)) return;
  warmInternalViewLink(link);
}, { passive: true, capture: true });

document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest(".ui-select")) return;
    closeAll();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeAll();
    }
  });

  return { enhance, enhanceAll, refresh, closeAll };
};

window.DokeUiSelect = window.DokeUiSelect || createUiSelectApi();

const initDokeUiSelects = () => {
  window.DokeUiSelect?.enhanceAll?.(document);
  window.DokeUiSelect?.refresh?.(document);
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initDokeUiSelects, { once: true });
} else {
  initDokeUiSelects();
}

const PRESERVED_HTML_CLASS_NAMES = ["doke-js-mobile", "doke-js-desktop", "doke-mobile-shell-ready", "doke-mobile-shell-pending", SIDEBAR_COLLAPSED_HTML_CLASS, SIDEBAR_EXPANDED_HTML_CLASS, SIDEBAR_STATE_READY_HTML_CLASS];
const PRESERVED_BODY_ATTRS = [];

const ROUTE_TRANSIENT_CLASSES = [
  "before-after-preview-open",
  "budget-modal-open",
  "community-modal-open",
  "detail-budget-open",
  "doke-help-drawer-open",
  "doke-mobile-drawer-open",
  "doke-mobile-overlay-open",
  "has-modal-open",
  "home-address-modal-open",
  "home-filter-sheet-open",
  "home-inline-filters-open",
  "home-search-overlay-active",
  "is-media-lightbox-open",
  "is-route-instant-swap",
  "is-shell-swapping",
  "is-messages-header-search-open",
  "is-search-open",
  "is-wallet-modal-open",
  "messages-thread-is-open",
  "mobile-home-drawer-open",
  "mobile-search-active",
  "news-detail-open",
  "order-feedback-active",
  "orders-chat-open",
  "orders-detail-open",
  "orders-overlay-open",
  "payment-finish-modal-open",
  "payment-modal-open",
  "pro-review-modal-open",
  "results-filters-open",
  "results-filters-open-from-home",
  "search-open",
  "ui-modal-open",
  "worker-modal-open",
  "worker-preview-open"
];

const ROUTE_SCROLL_LOCK_STYLE_PROPS = ["overflow", "overflow-x", "overflow-y", "height", "min-height", "max-height", "position", "top", "left", "right", "width"];

const clearInlineRouteScrollLocks = (node) => {
  if (!node?.style) return;
  ROUTE_SCROLL_LOCK_STYLE_PROPS.forEach((prop) => node.style.removeProperty(prop));
};

const clearRouteTransientState = () => {
  ROUTE_TRANSIENT_CLASSES.forEach((className) => {
    document.documentElement.classList.remove(className);
    body.classList.remove(className);
  });

  clearInlineRouteScrollLocks(document.documentElement);
  clearInlineRouteScrollLocks(body);

  document.documentElement.style.removeProperty("--messages-shell-sidebar-width");
  document.documentElement.style.removeProperty("--messages-app-inline-size");

  [".app-shell", ".page", ".page__content", ".page__content-inner", ".shell-home__workspace", ".doke-page-shell", ".messages-shell-content", ".messages-app"].forEach((selector) => {
    document.querySelectorAll(selector).forEach(clearInlineRouteScrollLocks);
  });
};

const runRouteLeavingCleanup = (toPath) => {
  const fromPath = getCurrentPath();
  try {
    document.dispatchEvent(new CustomEvent("doke:route-leaving", { detail: { from: fromPath, to: toPath, router: "core-app-shell-swap" } }));
  } catch {}

  if (fromPath === MESSAGES_VIEW_PATH && typeof window.DokeCleanupMessages === "function") {
    try {
      window.DokeCleanupMessages({ from: fromPath, to: toPath, router: "core-app-shell-swap" });
    } catch (error) {
      console.error("[Doke:cleanup:messages]", error);
    }
  }

  clearRouteTransientState();
};

const syncElementAttributesFromDocument = (target, source, { preserveAttrs = [], preserveClasses = [] } = {}) => {
  if (!target || !source) return;

  const preservedAttrs = new Map();
  preserveAttrs.forEach((name) => {
    if (target.hasAttribute(name)) preservedAttrs.set(name, target.getAttribute(name));
  });

  [...target.attributes].forEach((attr) => {
    if (preserveAttrs.includes(attr.name)) return;
    target.removeAttribute(attr.name);
  });

  [...source.attributes].forEach((attr) => {
    if (attr.name === "class") return;
    if (preserveAttrs.includes(attr.name) && preservedAttrs.has(attr.name)) return;
    target.setAttribute(attr.name, attr.value);
  });

  preservedAttrs.forEach((value, name) => target.setAttribute(name, value));

  const preservedClassNames = preserveClasses.filter((className) => target.classList.contains(className));
  target.className = "";
  source.classList.forEach((className) => {
    if (!preserveClasses.includes(className)) target.classList.add(className);
  });
  preservedClassNames.forEach((className) => target.classList.add(className));
};

const syncDocumentStateFromDocument = (nextDoc) => {
  syncElementAttributesFromDocument(document.documentElement, nextDoc.documentElement, {
    preserveClasses: PRESERVED_HTML_CLASS_NAMES
  });

  syncElementAttributesFromDocument(body, nextDoc.body, {
    preserveAttrs: PRESERVED_BODY_ATTRS,
    preserveClasses: PRESERVED_BODY_STATE_CLASSES
  });

  // Re-apply persisted shell state after the route body contract is replaced.
  if (window.localStorage.getItem(THEME_STORAGE_KEY) === "dark") {
    body.classList.add("theme-dark");
  } else {
    body.classList.remove("theme-dark");
  }
  syncSidebarCollapsedState();
  clearRouteTransientState();
};

const suppressRouteTransitionsBriefly = () => {
  body.classList.add("is-route-instant-swap");
  window.setTimeout(() => body.classList.remove("is-route-instant-swap"), 90);
};

const runViewInitializer = (label, initializer) => {
  if (typeof initializer !== "function") return;
  try {
    initializer();
  } catch (error) {
    console.error(`[Doke:init:${label}]`, error);
  }
};

const syncLucideIcons = () => {
  if (!window.lucide?.createIcons) {
    // Optional icon library must not block the application or authentication startup.
    document.querySelector('script[src*="unpkg.com/lucide"]')?.addEventListener("load", syncLucideIcons, { once: true });
    return;
  }
  try {
    window.lucide.createIcons();
  } catch (error) {
    console.error("[Doke:init:lucide]", error);
  }
};

const initializeCurrentView = () => {
  body.dataset.currentViewPath = getCurrentPath();
  renderSharedSidebar();
  updateSidebarActiveState();
  syncAuthUi();
  syncProfessionalSettingsIdentity();
  updateSidebarActiveState();
  syncTopbarScrollState();
  syncHeaderLocation();
  syncSidebarOperationalBadges();
  countHeaderCart();
  if (usesPageSearchOnlyMobile()) {
    closeMobileSearch();
  }
  runViewInitializer("home", window.DokeInitHome);
  runViewInitializer("search-results", window.DokeInitSearchResults);
  runViewInitializer("detail", window.DokeInitDetailPage);
  runViewInitializer("budget", window.DokeInitBudget);
  runViewInitializer("orders", window.DokeInitOrders);
  runViewInitializer("messages", window.DokeInitMessages);
  runViewInitializer("payment", window.DokeInitPayment);
  runViewInitializer("order-finalize", window.DokeInitOrderFinalize);
  runViewInitializer("review", window.DokeInitReview);
  runViewInitializer("notifications", window.DokeInitNotifications);
  runViewInitializer("community", window.DokeInitCommunity);
  runViewInitializer("community-room", window.DokeInitCommunityRoom);
  runViewInitializer("wallet", window.DokeInitWallet);
  runViewInitializer("profile", window.DokeInitProfile);
  runViewInitializer("owner-profile", window.DokeInitOwnerProfile);
  runViewInitializer("client-profile", window.DokeInitClientProfile);
  runViewInitializer("settings", window.DokeInitSettings);
  runViewInitializer("professional-profile", window.DokeInitProfessionalProfile);
  syncLucideIcons();
  runViewInitializer("mobile-shell", window.DokeMobileAppShell?.refresh);

  try {
    initChipRails();
  } catch (error) {
    console.error("[Doke:init:chip-rails]", error);
  }

  try {
    scheduleSidebarViewHints();
  } catch (error) {
    console.error("[Doke:init:view-hints]", error);
  }
};

const waitForNextPaint = () =>
  new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(resolve);
    });
  });

const ROUTE_SCROLL_RESET_SELECTORS = [
  '.app-shell',
  '.page',
  '.page__content',
  '.page__content-inner',
  '[data-shell-main]',
  '.shell-home__workspace',
  '.doke-page-shell',
  '.orders-shell-content',
  '.notifications-page',
  '.communities-page',
  '.settings-shell-content'
];

const setScrollInstantly = (node) => {
  if (!node) return;
  try {
    node.scrollTop = 0;
    node.scrollLeft = 0;
  } catch {}
};

const resetRouteScrollPosition = () => {
  clearRouteTransientState();
  const html = document.documentElement;
  const previousHtmlBehavior = html.style.scrollBehavior;
  const previousBodyBehavior = body.style.scrollBehavior;
  html.style.scrollBehavior = 'auto';
  body.style.scrollBehavior = 'auto';

  const reset = () => {
    try { window.scrollTo(0, 0); } catch {}
    setScrollInstantly(document.scrollingElement);
    setScrollInstantly(html);
    setScrollInstantly(body);
    ROUTE_SCROLL_RESET_SELECTORS.forEach((selector) => {
      document.querySelectorAll(selector).forEach(setScrollInstantly);
    });
  };

  reset();
  window.requestAnimationFrame(() => {
    reset();
    window.requestAnimationFrame(() => {
      reset();
      html.style.scrollBehavior = previousHtmlBehavior;
      body.style.scrollBehavior = previousBodyBehavior;
    });
  });
};

const swapView = async (href, options = {}) => {
  const {
    replace = false,
    preserveScroll = false,
    restoreScroll = false,
    skipHistory = false
  } = options;
  const lifecycleRouteId = Number(options.lifecycleRouteId || 0) || (navigationLifecycle?.route?.begin?.({
    from: window.location.href,
    to: href,
    source: options.source || 'legacy-shell',
    replace,
    restore: restoreScroll,
    adapter: options.lifecycleAdapter || 'legacy-shell'
  }) || 0);
  const url = new URL(href, window.location.href);
  const cacheKey = url.pathname + url.search;
  let stagedStyles = [];

  runRouteLeavingCleanup(getCurrentPath(url.href));
  body.classList.add("is-shell-swapping");
  suppressRouteTransitionsBriefly();
  hintInternalViewStyles(url.toString());

  try {
    let html = await prefetchedInternalViews.get(cacheKey);

    if (!html) {
      const response = await fetch(cacheKey, {
        headers: { "X-Requested-With": "doke-shell" }
      });

      if (!response.ok) {
        throw new Error(`Falha ao carregar ${url.pathname}`);
      }

      html = await response.text();
    } else {
      prefetchedInternalViews.delete(cacheKey);
    }

    const parser = new DOMParser();
    const nextDoc = parser.parseFromString(html, "text/html");
    const nextShell = nextDoc.querySelector(".app-shell");
    const currentShell = document.querySelector(".app-shell");

    if (!nextShell || !currentShell) {
      window.location.href = url.toString();
      return;
    }

    stagedStyles = await syncStylesFromDocument(nextDoc);

    const nextShellNode = nextShell.cloneNode(true);
    const currentSidebar = currentShell.querySelector(":scope > .sidebar");
    const nextSidebar = nextShellNode.querySelector(":scope > .sidebar");

    if (currentSidebar && nextSidebar) {
      nextSidebar.replaceWith(currentSidebar);
    }

    // Critical section: body classes, app shell, topbar and page content move
    // together. Swapping only .page leaves route-specific chrome/styles stale
    // and causes the F5-only layout correction bug.
    syncDocumentStateFromDocument(nextDoc);
    syncStandaloneUiFromDocument(nextDoc);
    currentShell.replaceWith(nextShellNode);
    syncHeaderLocation();
    activateStagedStyles(stagedStyles);

    cleanupDynamicStyles(nextDoc);
    document.title = nextDoc.title || document.title;
    await ensureScriptsFromDocument(nextDoc);
    closeProfileMenu();
    closeMobileSearch();

    if (!skipHistory) {
      if (replace) {
        window.history.replaceState({ href: url.toString() }, "", url.toString());
      } else {
        window.history.pushState({ href: url.toString() }, "", url.toString());
      }
    }
    if (lifecycleRouteId) {
      navigationLifecycle?.route?.commit?.(lifecycleRouteId, {
        adapter: options.lifecycleAdapter || 'legacy-shell',
        skipHistory
      });
    }

    if (!preserveScroll && !restoreScroll) {
      resetRouteScrollPosition();
    }

    try {
      initializeCurrentView();
      document.dispatchEvent(new CustomEvent("doke:route-ready", { detail: { href: url.toString(), path: getCurrentPath(url.href) } }));
      if (restoreScroll && navigationLifecycle?.scroll) {
        await navigationLifecycle.scroll.restore(url.toString());
      } else if (!preserveScroll) {
        resetRouteScrollPosition();
      }
      if (lifecycleRouteId) {
        navigationLifecycle?.route?.ready?.(lifecycleRouteId, {
          state: 'ready',
          to: getCurrentPath(url.href),
          adapter: options.lifecycleAdapter || 'legacy-shell'
        });
      }
    } catch (error) {
      console.error("[Doke:swap:init-after-replace]", error);
      if (lifecycleRouteId) {
        navigationLifecycle?.route?.fail?.(lifecycleRouteId, error, {
          to: getCurrentPath(url.href),
          adapter: options.lifecycleAdapter || 'legacy-shell',
          phase: 'initializer'
        });
      }
    }
  } catch (error) {
    discardStagedStyles(stagedStyles);
    if (lifecycleRouteId) {
      navigationLifecycle?.route?.fail?.(lifecycleRouteId, error, {
        to: getCurrentPath(url.href),
        adapter: options.lifecycleAdapter || 'legacy-shell'
      });
    }
    throw error;
  } finally {
    // Release the legacy shell gate immediately. Waiting for the next paint
    // can leave route content hidden if the initializer is expensive.
    body.classList.remove("is-shell-swapping");
    clearRouteTransientState();
    window.requestAnimationFrame(() => {
      clearRouteTransientState();
    });
  }
};

const legacyShellNavigate = (href, options = {}) => {
  if (shouldBypassShellSwap(href)) {
    if (options.replace) {
      window.location.replace(href);
      return Promise.resolve(true);
    }
    window.location.href = href;
    return Promise.resolve(true);
  }

  try {
    updateSidebarActiveState(getCurrentPath(href));
    closeProfileMenu();
    closeMobileSearch();
  } catch {}

  return swapView(href, options).catch((error) => {
    console.error('[Doke:navigation]', error);
    if (options.replace) {
      window.location.replace(href);
      return false;
    }
    window.location.href = href;
    return false;
  });
};

if (navigationLifecycle?.navigation?.registerAdapter) {
  navigationLifecycle.navigation.registerAdapter('legacy-shell', {
    navigate: legacyShellNavigate,
    warm: (href) => {
      hintInternalViewStyles(href);
      hintInternalViewScripts(href);
      return prefetchInternalViewDocument(href);
    },
    canHandle: (href) => (
      isInstantShellNavigationEnabled()
      && isInternalViewUrl(href)
      && !shouldBypassShellSwap(href)
    )
  }, { priority: 20 });
} else {
  window.DokeNavigate = legacyShellNavigate;
}

document.addEventListener("submit", (event) => {
  if (document.body.classList.contains("search-results-body")) return;
  const searchForm = event.target.closest("[data-global-topbar-search]");
  if (!searchForm) return;

  const searchInput = searchForm.querySelector('input[type="search"], input[type="text"]');
  const query = searchInput?.value || "";
  if (!String(query).trim()) return;

  event.preventDefault();
  closeMobileSearch();
  navigateToSearchResults(query);
});

document.addEventListener("keydown", (event) => {
  if (document.body.classList.contains("search-results-body")) return;
  const activeInput = event.target.closest('[data-global-topbar-search] input[type="search"], [data-global-topbar-search] input[type="text"]');
  if (!activeInput) return;

  if (event.key === "Escape") {
    const searchForm = activeInput.closest('[data-global-topbar-search]');
    if (window.innerWidth > 760 && document.body.classList.contains('home-index-shell') && !String(activeInput.value || '').trim()) {
      searchForm?.classList.remove('is-expanded');
    }
    activeInput.blur();
    return;
  }

  if (event.key !== "Enter") return;

  const query = activeInput.value || "";
  if (!String(query).trim()) return;

  event.preventDefault();
  closeMobileSearch();
  navigateToSearchResults(query);
});

normalizeHeaderActionButtons();


document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  const trigger = event.target.closest("[data-header-nav], .home-side-meta__alert");
  if (!trigger) return;
  if (trigger.matches(".home-side-meta__search, [data-mobile-home-menu-open], [data-home-profile-menu-toggle], [data-home-account-menu-toggle]")) return;

  const href = resolveHeaderActionHref(trigger);
  if (!href) return;

  event.preventDefault();
  event.stopPropagation();
  if (typeof event.stopImmediatePropagation === "function") {
    event.stopImmediatePropagation();
  }
  navigateHeaderAction(href);
}, true);

document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  if (document.body.classList.contains("search-results-body")) {
    document.body.classList.remove("mobile-search-active", "home-search-overlay-active");
  }
  const submitButton = event.target.closest("[data-global-topbar-submit]");
  if (submitButton) {
    const searchForm = submitButton.closest("[data-global-topbar-search]");
    const searchInput = searchForm?.querySelector('input[type="search"], input[type="text"]');
    const query = searchInput?.value || "";
    const isDesktopHomeTopbar = window.innerWidth > 760 && document.body.classList.contains("home-index-shell") && searchForm?.closest(".topbar--location");

    if (isDesktopHomeTopbar && searchForm && !searchForm.classList.contains("is-expanded")) {
      event.preventDefault();
      searchForm.classList.add("is-expanded");
      window.setTimeout(() => searchInput?.focus(), 0);
      return;
    }

    if (String(query).trim()) {
      event.preventDefault();
      closeMobileSearch();
      navigateToSearchResults(query);
      return;
    }
  }

  const expandedDesktopSearch = document.querySelector('.home-index-shell .topbar--location [data-global-topbar-search].is-expanded');
  if (expandedDesktopSearch && !event.target.closest('[data-global-topbar-search]')) {
    const expandedInput = expandedDesktopSearch.querySelector('input[type="search"], input[type="text"]');
    if (!String(expandedInput?.value || '').trim()) {
      expandedDesktopSearch.classList.remove('is-expanded');
    }
  }

  const locationTrigger = event.target.closest("[data-location-trigger]");
  if (locationTrigger) {
    event.preventDefault();
    // Em Resultados não há janela de endereço: a localização é escolhida nos filtros.
    const modalButton = document.querySelector("[data-address-open]") || document.querySelector("[data-results-filters-open]");
    modalButton?.click();
    return;
  }


  const quickSearchTrigger = event.target.closest(".home-side-meta__search");
  if (quickSearchTrigger) {
    event.preventDefault();
    const form = ensureHeaderSearchDisclosure(quickSearchTrigger);
    const input = form?.querySelector("input[type='search'], input[type='text']");
    if (form && input) {
      const isOpen = form.classList.contains("is-expanded");
      const value = String(input.value || "").trim();
      closeHeaderSearchDisclosures(form);
      if (isOpen && value) {
        navigateToSearchResults(value);
        return;
      }
      setHeaderSearchExpanded(form, true);
      window.setTimeout(() => input.focus(), 0);
    }
    return;
  }

  const headerSearchSubmit = event.target.closest(".home-side-meta__search-form button[type='submit']");
  if (headerSearchSubmit) {
    const form = headerSearchSubmit.closest(".home-side-meta__search-form");
    const input = form?.querySelector("input[type='search'], input[type='text']");
    const value = String(input?.value || "").trim();
    if (value && form?.getAttribute("action")?.includes("resultados.html")) {
      event.preventDefault();
      navigateToSearchResults(value);
      return;
    }
  }

  if (!event.target.closest(".home-side-meta__search, .home-side-meta__search-form")) {
    closeHeaderSearchDisclosures();
  }

  const cta = event.target.closest(".service-card__cta, .doke-ad-card__cta");
  if (cta) {
    event.preventDefault();
    window.DokeNavigate?.("detalhe-anuncio.html");
    return;
  }

  const headerNavTrigger = event.target.closest("[data-header-nav], .home-side-meta__alert");
  if (headerNavTrigger) {
    const href = resolveHeaderActionHref(headerNavTrigger);
    if (href) {
      event.preventDefault();
      navigateHeaderAction(href);
      return;
    }
  }

  const link = event.target.closest("a[href]");
  if (!link) return;
  if (link.target && link.target !== "_self") return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (!isInternalViewUrl(link.href)) return;
  if (shouldBypassShellSwap(link.href)) return;

  event.preventDefault();
  window.DokeNavigate(link.href);
});

document.addEventListener("pointerenter", (event) => {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest("a[href]");
  if (!link || !isInternalViewUrl(link.href) || shouldBypassShellSwap(link.href)) return;
  hintInternalViewStyles(link.href);
}, true);

document.addEventListener("focusin", (event) => {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest("a[href]");
  if (!link || !isInternalViewUrl(link.href) || shouldBypassShellSwap(link.href)) return;
  hintInternalViewStyles(link.href);
});

document.addEventListener("touchstart", (event) => {
  const link = event.target.closest("a[href]");
  if (!link || !isInternalViewUrl(link.href) || shouldBypassShellSwap(link.href)) return;
  hintInternalViewStyles(link.href);
  hintInternalViewScripts(link.href);
  prefetchInternalViewDocument(link.href);
}, { passive: true });

document.addEventListener("mouseover", (event) => {
  const link = event.target.closest("a[href]");
  if (!link || !isInternalViewUrl(link.href) || shouldBypassShellSwap(link.href)) return;
  hintInternalViewStyles(link.href);
  hintInternalViewScripts(link.href);
  prefetchInternalViewDocument(link.href);
}, { passive: true });

document.addEventListener("focusin", (event) => {
  const link = event.target.closest("a[href]");
  if (!link || !isInternalViewUrl(link.href) || shouldBypassShellSwap(link.href)) return;
  hintInternalViewStyles(link.href);
  hintInternalViewScripts(link.href);
  prefetchInternalViewDocument(link.href);
});

if (!navigationLifecycle) {
  window.addEventListener("popstate", () => {
    if (!isInstantShellNavigationEnabled()) return;

    const href = window.location.href;
    if (shouldBypassShellSwap(href)) {
      window.location.reload();
      return;
    }

    swapView(href, { replace: true, preserveScroll: true, skipHistory: true }).catch((error) => {
      console.error('[Doke:navigation:popstate]', error);
      window.location.reload();
    });
  });
}

document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest('a[href]');
  if (!isAccountProfileNavigationTarget(link)) return;
  const href = getOwnerProfileHref();
  if (!href || link.getAttribute('href') === href) return;
  link.setAttribute('href', href);
}, { capture: true });

document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  const toggleButton = event.target.closest("[data-sidebar-toggle]");
  if (toggleButton) {
    if (isMobileSidebarViewport()) {
      body.classList.remove("sidebar-collapsed");
    }
    if (!body.classList.contains("sidebar-open")) { closeMobileSearch(); }
    body.classList.toggle("sidebar-open");
    return;
  }

  const collapseButton = event.target.closest("[data-sidebar-collapse]");
  if (collapseButton) {
    if (isMobileSidebarViewport()) {
      body.classList.remove("sidebar-collapsed");
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, "false");
      return;
    }
    const nextCollapsed = !body.classList.contains("sidebar-collapsed");
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, nextCollapsed ? "true" : "false");
    syncSidebarCollapsedState();
    return;
  }

  if (event.target.closest("[data-sidebar-scrim]")) {
    body.classList.remove("sidebar-open");
    return;
  }

  const themeToggleButton = event.target.closest("[data-theme-toggle]");
  if (themeToggleButton) {
    body.classList.toggle("theme-dark");
    window.localStorage.setItem(
      THEME_STORAGE_KEY,
      body.classList.contains("theme-dark") ? "dark" : "light"
    );
    return;
  }

  const profileMenuToggle = event.target.closest("[data-profile-menu-toggle]");
  const profileMenu = document.querySelector("[data-profile-menu]");
  if (profileMenuToggle && profileMenu) {
    event.stopPropagation();
    const isOpen = profileMenu.hidden === false;
    profileMenu.hidden = isOpen;
    profileMenuToggle.setAttribute("aria-expanded", isOpen ? "false" : "true");
    return;
  }

  const homeProfileMenuToggle = event.target.closest("[data-home-profile-menu-toggle]");
  if (homeProfileMenuToggle) {
    event.preventDefault();
    event.stopPropagation();
    toggleSecondaryHeaderMenu("[data-home-profile-menu]", homeProfileMenuToggle);
    return;
  }

  const homeAccountMenuToggle = event.target.closest("[data-home-account-menu-toggle]");
  if (homeAccountMenuToggle) {
    event.preventDefault();
    event.stopPropagation();
    toggleSecondaryHeaderMenu("[data-home-account-menu]", homeAccountMenuToggle);
    return;
  }

  if (event.target.closest("[data-profile-menu], [data-home-profile-menu], [data-home-account-menu]")) {
    event.stopPropagation();
    return;
  }

  closeProfileMenu();
  closeSecondaryHeaderMenus();

  const sidebarLogoutButton = document.querySelector("[data-sidebar-logout]");
  if (event.target.closest("[data-profile-logout]") && sidebarLogoutButton) {
    sidebarLogoutButton.click();
    return;
  }

  if (event.target.closest("[data-mobile-search-open]")) {
    if (document.body.classList.contains("search-results-body") || usesPageSearchOnlyMobile()) {
      closeMobileSearch();
      return;
    }
    body.classList.remove("sidebar-open");
    body.classList.add("mobile-search-active");
    window.setTimeout(() => {
      document.querySelector(".topbar-search input")?.focus();
    }, 0);
    return;
  }

  if (event.target.closest("[data-mobile-search-close]")) {
    closeMobileSearch();
  }
});

window.addEventListener("resize", () => {
  if (!isMobileSidebarViewport()) {
    body.classList.remove("sidebar-open");
  }

  if (window.innerWidth > 760) {
    closeMobileSearch();
  }
});

window.addEventListener("scroll", syncTopbarScrollState, { passive: true });

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeProfileMenu();
    closeSecondaryHeaderMenus();
    closeMobileSearch();
    closeHeaderSearchDisclosures();
  }
});

initializeCurrentView();

countHeaderCart();
document.addEventListener('doke:cart-changed', () => {
  headerCartRevision += 1;
  headerCartRequest = null;
  countHeaderCart();
});
window.addEventListener('storage', (event) => {
  if (event.key === HEADER_CART_KEY) paintHeaderCart();
});
['doke:auth-session-change', 'doke:supabase-client-ready', 'doke:supabase-sdk-ready'].forEach((eventName) => {
  document.addEventListener(eventName, () => { countHeaderCart(); });
});

['doke:notification-created', 'doke:notification-updated', 'doke:notifications-synced', 'doke:message-sent', 'doke:order-created', 'doke:order-status-changed', 'doke:auth-session-change', 'doke:auth-surface-ready'].forEach((eventName) => {
  document.addEventListener(eventName, () => {
    syncSidebarOperationalBadges();
    syncSidebarAdminLink();
    syncOwnerProfileLinks();
    syncProfessionalSettingsIdentity();
    updateSidebarActiveState();
    syncProfessionalOwnerProfileRoute();
  });
});
window.addEventListener('storage', () => {
  syncProfessionalSettingsIdentity();
  syncSidebarOperationalBadges();
  syncSidebarAdminLink();
  syncOwnerProfileLinks();
  updateSidebarActiveState();
  syncProfessionalOwnerProfileRoute();
});
window.setTimeout(() => {
  syncProfessionalSettingsIdentity();
  syncOwnerProfileLinks();
  updateSidebarActiveState();
  warmPriorityInternalViews();
  syncProfessionalOwnerProfileRoute();
}, 0);
