/* Pedidos action panels v3
   Final controller for the desktop/mobile action panels.
   It runs after the legacy pedidos scripts and forces the real hidden state. */
(function () {
  const SELECTORS = {
    bar: '[data-orders-selection-bar]',
    selectToggle: '[data-orders-select-toggle]',
  };

  let activeBar = null;
  let bindings = null;

  const bind = () => {
    if (!document.body?.classList.contains('orders-page-shell')) return;

    const bar = document.querySelector(SELECTORS.bar);

    if (!bar) return;
    if (activeBar === bar && bindings && !bindings.signal.aborted) return;
    bindings?.abort();
    bindings = new AbortController();
    const { signal } = bindings;
    activeBar = bar;

    const selectToggles = Array.from(document.querySelectorAll(SELECTORS.selectToggle));

    const setButtons = (buttons, active) => {
      buttons.forEach((button) => {
        button.setAttribute('aria-expanded', active ? 'true' : 'false');
        button.classList.toggle('is-active', active);
      });
    };

    const syncBodyState = () => {
      document.body.classList.toggle('has-orders-action-panel-open', !bar.hidden);
    };

    const syncSelectionMode = (active) => {
      document.querySelector('.orders-page')?.dispatchEvent(new CustomEvent('doke:orders-selection-panel', {
        bubbles: true,
        detail: { active }
      }));
    };

    let returnFocus = null;

    const hide = () => {
      const restoreFocus = !bar.hidden && bar.contains(document.activeElement);
      bar.hidden = true;
      setButtons(selectToggles, false);
      syncBodyState();
      syncSelectionMode(false);
      if (restoreFocus && returnFocus?.isConnected && returnFocus.getClientRects().length) {
        returnFocus.focus({ preventScroll: true });
      }
    };

    const show = () => {
      if (!bar.hidden) {
        hide();
        return;
      }

      const focused = document.activeElement;
      returnFocus = focused instanceof HTMLElement && (selectToggles.includes(focused) || focused.matches('[data-shell-select]'))
        ? focused : selectToggles.find((button) => button.getClientRects().length) || null;
      bar.hidden = false;

      setButtons(selectToggles, true);
      syncBodyState();
      syncSelectionMode(true);
    };

    window.DokeOrdersActionPanels = {
      close: hide,
      toggleSelect: show,
      openSelect: () => {
        if (bar.hidden) show();
      }
    };

    selectToggles.forEach((button) => {
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        show();
      }, { capture: true, signal });
    });

    bar.addEventListener('click', (event) => {
      const close = event.target.closest('[data-doke-panel-close]');
      if (close && bar.contains(close)) {
        event.preventDefault();
        hide();
      }
    }, { signal });

    document.addEventListener('keydown', (event) => {
      if (bar.isConnected && event.key === 'Escape' && !bar.hidden) hide();
    }, { capture: true, signal });

    document.addEventListener('click', (event) => {
      if (!bar.isConnected || bar.hidden) return;
      if (event.target.closest(SELECTORS.selectToggle + ', [data-shell-select]')) return;
      if (event.target.closest(SELECTORS.bar)) return;
      // Marcar um pedido não é clicar fora: a seleção continua.
      if (event.target.closest('.orders-list .order-card')) return;
      hide();
    }, { signal });
  };

  window.DokeInitOrdersActionPanels = bind;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind, { once: true });
  } else {
    bind();
  }
})();
