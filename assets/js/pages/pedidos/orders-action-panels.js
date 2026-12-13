/* Pedidos action panels v3
   Final controller for the desktop/mobile action panels.
   It runs after the legacy pedidos scripts and forces the real hidden state. */
(function () {
  const SELECTORS = {
    controls: '#orders-action-controls',
    selectPanel: '[data-orders-select-panel]',
    selectToggle: '[data-orders-select-toggle]',
  };

  let activeControls = null;
  let bindings = null;

  const bind = () => {
    if (!document.body?.classList.contains('orders-page-shell')) return;

    const controls = document.querySelector(SELECTORS.controls);
    const selectPanel = document.querySelector(SELECTORS.selectPanel);

    if (!controls || !selectPanel) return;
    if (activeControls === controls && bindings && !bindings.signal.aborted) return;
    bindings?.abort();
    bindings = new AbortController();
    const { signal } = bindings;
    activeControls = controls;

    const selectToggles = Array.from(document.querySelectorAll(SELECTORS.selectToggle));

    const setButtons = (buttons, active) => {
      buttons.forEach((button) => {
        button.setAttribute('aria-expanded', active ? 'true' : 'false');
        button.classList.toggle('is-active', active);
      });
    };

    const syncBodyState = () => {
      document.body.classList.toggle('has-orders-action-panel-open', !controls.hidden);
    };

    const syncSelectionMode = (active) => {
      document.querySelector('.orders-page')?.dispatchEvent(new CustomEvent('doke:orders-selection-panel', {
        bubbles: true,
        detail: { active }
      }));
    };

    let returnFocus = null;

    const hide = () => {
      const restoreFocus = !controls.hidden && controls.contains(document.activeElement);
      controls.hidden = true;
      selectPanel.hidden = true;
      controls.dataset.activePanel = '';
      setButtons(selectToggles, false);
      syncBodyState();
      syncSelectionMode(false);
      if (restoreFocus && returnFocus?.isConnected && returnFocus.getClientRects().length) {
        returnFocus.focus({ preventScroll: true });
      }
    };

    const show = () => {
      if (!controls.hidden && !selectPanel.hidden) {
        hide();
        return;
      }

      const focused = document.activeElement;
      returnFocus = focused instanceof HTMLElement && (selectToggles.includes(focused) || focused.matches('[data-shell-select]'))
        ? focused : selectToggles.find((button) => button.getClientRects().length) || null;
      controls.hidden = false;
      selectPanel.hidden = false;
      controls.dataset.activePanel = 'select';

      setButtons(selectToggles, true);
      syncBodyState();
      syncSelectionMode(true);

      if (!document.body.classList.contains('doke-mobile-shell-mounted')) {
        selectPanel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    };

    window.DokeOrdersActionPanels = {
      close: hide,
      toggleSelect: show,
      openSelect: () => {
        if (controls.hidden || selectPanel.hidden) show();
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

    controls.addEventListener('click', (event) => {
      const close = event.target.closest('[data-doke-panel-close]');
      if (close && controls.contains(close)) {
        event.preventDefault();
        hide();
      }
    }, { signal });

    document.addEventListener('keydown', (event) => {
      if (controls.isConnected && event.key === 'Escape' && !controls.hidden) hide();
    }, { capture: true, signal });

    document.addEventListener('click', (event) => {
      if (!controls.isConnected || controls.hidden) return;
      if (event.target.closest(SELECTORS.selectToggle + ', [data-shell-select]')) return;
      if (event.target.closest(SELECTORS.controls)) return;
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
