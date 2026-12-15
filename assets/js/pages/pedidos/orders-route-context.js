/* Orders route context: resume the order named by ?order= after authorized list hydration.
   Page-only presentation. The server/repository remains the sole source of visible orders. */
(() => {
  'use strict';

  if (window.__dokeOrdersRouteContextBound) return;
  window.__dokeOrdersRouteContextBound = true;

  let hydrated = false;
  let highlighted = null;
  let focused = null;
  let listContext = null;
  let detailOrderId = '';
  let lastListHref = null;
  const ns = (window.DokeOrders = window.DokeOrders || {});
  const lifecycle = window.DokeNavigationLifecycle;
  const isDetailRoute = (value = window.location.href) => new URL(value, window.location.href).searchParams.get('view') === 'details';
  const isDetailActive = () => document.body?.classList.contains('orders-page-detail-mode') === true;

  const rootForPage = () => document.body?.dataset.page === 'pedidos'
    ? document.querySelector('.orders-page')
    : null;

  const routeOrderId = () => {
    const ids = new URLSearchParams(window.location.search).getAll('order');
    const id = ids.length === 1 ? ids[0].trim() : '';
    return id.length <= 256 ? id : '';
  };

  const clearHighlight = () => {
    if (!highlighted) return;
    highlighted.classList.remove('is-route-highlighted');
    highlighted.removeAttribute('aria-current');
    if (highlighted.dataset.ordersRouteTabindex === 'added') {
      highlighted.removeAttribute('tabindex');
      delete highlighted.dataset.ordersRouteTabindex;
    }
    highlighted = null;
    focused = null;
  };

  const clearFeedback = () => {
    document.querySelectorAll('[data-orders-route-feedback]').forEach((element) => element.remove());
  };

  const reset = () => {
    ns.details?.dismissPage?.();
    clearHighlight();
    clearFeedback();
  };

  const reportUnavailable = (root) => {
    let feedback = root.querySelector('[data-orders-route-feedback]');
    if (!feedback) {
      feedback = document.createElement('p');
      feedback.dataset.ordersRouteFeedback = '';
      feedback.className = 'orders-route-feedback doke-page-section';
      feedback.setAttribute('role', 'status');
      const list = root.querySelector('.orders-list');
      if (!list) return;
      list.before(feedback);
    }
    feedback.textContent = 'Este pedido não está disponível nesta conta. Confira a lista abaixo.';
  };

  const focusVisibleCard = (card, list) => {
    if (!card.isConnected || card.hidden || list.hidden || card.getAttribute('aria-hidden') === 'true') return;
    if (card === focused) return;

    // Restore route focus only when the browser is on its neutral page focus.
    // Never override a control that the user has focused while hydration settles.
    const active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement &&
        active !== card && active.tagName !== 'MAIN' &&
        !active.hasAttribute?.('data-doke-main-landmark')) return;

    if (!card.hasAttribute('tabindex')) {
      card.tabIndex = -1;
      card.dataset.ordersRouteTabindex = 'added';
    }
    card.focus({ preventScroll: true });
    card.scrollIntoView?.({ block: 'center', behavior: 'auto' });
    focused = card;
  };

  const sync = () => {
    const root = rootForPage();
    const orderId = routeOrderId();
    if (root && !isDetailRoute()) lastListHref = window.location.href;
    if (!root || (!orderId && !isDetailRoute())) {
      reset();
      return;
    }
    if (!hydrated) return;

    const list = root.querySelector('.orders-list');
    if (!list) return;
    if (isDetailRoute()) {
      if (!['ready', 'empty'].includes(root.dataset.viewState)) return;
      clearHighlight();
      clearFeedback();
      const matches = Array.from(list.querySelectorAll('.order-card[data-id]'))
        .filter((candidate) => orderId && candidate.dataset.id === orderId);
      detailOrderId = orderId;
      const page = ns.details?.presentPage?.(matches.length === 1 ? matches[0] : null);
      const active = document.activeElement;
      if (active === document.body || active === document.documentElement || active?.tagName === 'MAIN') {
        page?.querySelector('[data-detail-title]')?.focus({ preventScroll: true });
      }
      return;
    }
    ns.details?.dismissPage?.();
    const card = Array.from(list.querySelectorAll('.order-card[data-id]'))
      .find((candidate) => candidate.dataset.id === orderId);

    if (!card) {
      clearHighlight();
      reportUnavailable(root);
      return;
    }

    clearFeedback();
    if (highlighted !== card) {
      clearHighlight();
      highlighted = card;
      card.classList.add('is-route-highlighted');
      card.setAttribute('aria-current', 'location');
    }
    window.requestAnimationFrame(() => {
      if (highlighted === card && rootForPage() === root && routeOrderId() === orderId) {
        focusVisibleCard(card, list);
      }
    });
  };

  const listHref = () => {
    if (listContext) return listContext.href;
    if (lastListHref) return lastListHref;
    const url = new URL(window.location.href);
    url.searchParams.delete('view');
    url.searchParams.delete('order');
    return url.href;
  };

  const captureListContext = (href, trigger, id) => ({
    href,
    trigger,
    id: String(id || ''),
    list: rootForPage()?.querySelector('.orders-list'),
    filter: ns.state?.getState().filter,
    search: rootForPage()?.querySelector('.orders-header-search input')?.value || ''
  });

  const restoreListContext = async () => {
    const context = listContext;
    const root = rootForPage();
    if (!root) return;
    if (context && context.list !== root.querySelector('.orders-list')) {
      if (context.filter) ns.state?.setFilter(context.filter);
      const search = root.querySelector('.orders-header-search input');
      if (search) {
        search.value = context.search;
        search.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const headerSearch = document.querySelector('[data-orders-header-search] input');
      if (headerSearch) headerSearch.value = context.search;
      context.list = root.querySelector('.orders-list');
    }
    const restored = await lifecycle.scroll.restore(context?.href || window.location.href);
    if (listContext !== context || !root.isConnected || isDetailRoute()) return;
    const card = Array.from(root.querySelectorAll('.order-card[data-id]'))
      .find((candidate) => candidate.dataset.id === (context?.id || detailOrderId));
    const visible = (element) => element?.isConnected && element.getClientRects().length && !element.disabled;
    const fallback = [...(card?.querySelectorAll('[data-order-open="details"]') || [])].find(visible);
    const focus = visible(context?.trigger) ? context.trigger : fallback;
    focus?.focus({ preventScroll: restored });
    listContext = null;
  };

  const openDetail = (id, trigger) => {
    if (!rootForPage()) return;
    if (!isDetailActive()) listContext = captureListContext(window.location.href, trigger, id);
    const url = new URL(window.location.href);
    url.searchParams.set('order', String(id));
    url.searchParams.set('view', 'details');
    return window.DokeNavigate(url.href);
  };

  const backToList = () => {
    if (window.history.state?.dokeOrdersDetailFromList === true) {
      return lifecycle.navigation.back(listHref());
    }
    return window.DokeNavigate(listHref(), { replace: true });
  };

  ns.detailRoute = Object.freeze({ open: openDetail, back: backToList, isActive: isDetailActive });

  lifecycle?.navigation.registerAdapter('orders-detail-view', {
    canHandle(href) {
      const url = new URL(href, window.location.href);
      return Boolean(rootForPage() && hydrated && ns.details?.presentPage &&
        url.origin === window.location.origin && url.pathname === window.location.pathname &&
        (isDetailRoute(url.href) || isDetailActive()));
    },
    async navigate(href, options) {
      const toDetail = isDetailRoute(href);
      const wasDetail = isDetailActive();
      if (toDetail && !wasDetail && !listContext) {
        listContext = captureListContext(options.source === 'popstate' ? listHref() : window.location.href, document.activeElement, new URL(href).searchParams.get('order'));
      }
      if (!toDetail && wasDetail && !listContext) {
        listContext = captureListContext(href, null, detailOrderId);
      }
      if (!options.skipHistory) {
        const state = Object.assign({}, window.history.state, {
          dokeOrdersDetailFromList: toDetail && (wasDetail ? window.history.state?.dokeOrdersDetailFromList === true : true)
        });
        window.history[(options.replace || (wasDetail && toDetail)) ? 'replaceState' : 'pushState'](state, '', href);
      }
      sync();
      lifecycle.route.commit(options.lifecycleRouteId, { to: '/pedidos.html' });
      if (toDetail) {
        // The detail is a dialog over the list, so the list keeps its scroll.
        document.querySelector('[data-orders-detail-page] [data-detail-title]')?.focus({ preventScroll: true });
      }
      lifecycle.route.ready(options.lifecycleRouteId, { to: '/pedidos.html', state: 'ready' });
      return true;
    }
  }, { priority: 200 });

  document.addEventListener('doke:orders-list-hydrated', () => {
    hydrated = true;
    sync();
  });
  document.addEventListener('doke:page-hydration-ready', (event) => {
    if (event.detail?.page === 'pedidos') sync();
  });
  document.addEventListener('doke:orders-list-error', () => {
    hydrated = false;
    reset();
  });

  document.addEventListener('doke:auth-session-change', () => {
    listContext = null;
    lastListHref = null;
    detailOrderId = '';
    hydrated = false;
    reset();
  });
  document.addEventListener('doke:route-leaving', (event) => {
    if (event.detail?.from === '/pedidos.html') {
      hydrated = false;
      reset();
    }
  });
  // The stable-shell route may focus its main landmark after the order list
  // becomes ready. Re-establish the requested order's focus only on that
  // route's terminal settlement, without changing global navigation policy.
  document.addEventListener('doke:navigation-lifecycle-route', (event) => {
    const detail = event.detail || {};
    if (detail.to !== '/pedidos.html' || !['ready', 'empty'].includes(detail.state)) return;
    if (!isDetailRoute() && listContext) {
      const context = listContext;
      // Restore the card after the shared navigation focus has settled.
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
        if (listContext === context && rootForPage() && !isDetailRoute()) {
          restoreListContext().catch((error) => console.error('[DokeOrdersDetail:restore]', error));
        }
      }));
      return;
    }
    if (isDetailRoute()) {
      const active = document.activeElement;
      if (active?.tagName === 'MAIN' || active === document.body) {
        document.querySelector('[data-orders-detail-page] [data-detail-title]')?.focus({ preventScroll: true });
      }
      return;
    }
    if (!highlighted || !rootForPage() || !routeOrderId()) return;
    focused = null;
    sync();

    // The navigation layer may restore main-landmark focus after its ready
    // event. Correct it once, after that frame, only if focus is still on
    // the main landmark. Never steal focus from a user-chosen control.
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      const card = highlighted;
      const main = document.activeElement;
      if (!card?.isConnected || !rootForPage()?.contains(card)) return;
      if (!routeOrderId() || routeOrderId() !== card.dataset.id) return;
      if (!(main?.tagName === 'MAIN' || main?.hasAttribute?.('data-doke-main-landmark'))) return;
      focused = null;
      sync();
    }));
  });

  const onInitialPage = () => {
    const root = rootForPage();
    const list = root?.querySelector('.orders-list');
    if (list?.dataset.localOrdersRendered === 'true' && document.body.dataset.ordersAudience) {
      hydrated = true;
      sync();
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onInitialPage, { once: true });
  } else {
    onInitialPage();
  }
})();
