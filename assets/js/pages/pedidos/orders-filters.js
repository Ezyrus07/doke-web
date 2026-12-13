/* Doke pedidos — filters.
   Responsibility: bind existing filter buttons to the orders state store. */
(function () {
  const ns = (window.DokeOrders = window.DokeOrders || {});
  const data = ns.data;

  // Panel visibility and focus belong to the action-panel controller.
  const closePanel = () => window.DokeOrdersActionPanels?.close();

  const bind = () => {
    document.addEventListener('click', (event) => {
      if (!document.body?.classList.contains('orders-page-shell')) return;
      const item = event.target.closest('[data-filter]');
      if (item) {
        event.preventDefault();
        ns.state.setFilter(item.dataset.filter || 'all');
        return;
      }

      if (event.target.closest('[data-doke-panel-close]')) {
        closePanel();
      }
    }, true);

    document.addEventListener('keydown', (event) => {
      if (!document.body?.classList.contains('orders-page-shell')) return;
      if (event.key === 'Escape') closePanel();
    }, true);
  };

  ns.filters = Object.freeze({
    bind,
    closePanel
  });
})();
