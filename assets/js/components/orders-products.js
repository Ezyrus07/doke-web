// "Minhas compras" e "Vendas": o mesmo arquivo de pedidos, um lado de cada vez, com serviços e produtos.
(function (root) {
  'use strict';
  if (root.KontratOrdersProducts) return;

  let watching = false;

  async function render() {
    const section = document.querySelector('[data-orders-products]');
    if (!section) return;
    const page = section.closest('.orders-page');
    const sales = root.DokeNavigationRegistry?.isSalesView() === true;
    page.dataset.side = sales ? 'sales' : 'purchases';
    const wallet = page.querySelector('[data-orders-wallet]');
    if (wallet) wallet.hidden = !sales;
    const title = sales ? 'Vendas' : 'Minhas compras';
    document.title = 'Kontrat | ' + title;
    const name = page.querySelector('.orders-page-header__hero-name');
    if (name) name.textContent = title;
    const heading = page.querySelector('[data-orders-title]');
    if (heading) heading.textContent = sales ? 'Vendas' : 'Compras';
    // Os filtros da página valem também para os produtos.
    const state = root.DokeOrders?.state;
    if (state && !watching) {
      watching = true;
      state.subscribe(({ filter }) => {
        const current = document.querySelector('.orders-page');
        if (current) current.dataset.ordersFilter = filter;
      });
    }
    page.dataset.ordersFilter = state?.getState().filter || 'all';

    const api = root.DokeSupabase?.getClient();
    if (!api || !root.KontratProductOrders) return;
    const list = section.querySelector('[data-orders-products-list]');
    // O esqueleto só aparece para quem tinha pedido de produto deste lado na última visita.
    const remember = 'kontrat.orders.products.' + page.dataset.side;
    if (root.localStorage.getItem(remember)) {
      list.replaceChildren(root.KontratProductOrders.skeleton());
      section.hidden = false;
    }
    const changed = (total) => {
      section.hidden = !total;
      if (total) root.localStorage.setItem(remember, '1');
      else root.localStorage.removeItem(remember);
    };
    try {
      await root.KontratProductOrders.render(list, api, { sales, changed });
    } catch (error) {
      console.warn('[KontratOrdersProducts]', error);
      section.hidden = false;
      const message = document.createElement('p');
      message.className = 'doke-error-state';
      message.textContent = 'Não foi possível carregar os pedidos de produtos. Atualize a página.';
      list.replaceChildren(message);
    }
  }

  root.KontratOrdersProducts = Object.freeze({ render });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render, { once: true });
  else render();
  document.addEventListener('doke:route-ready', render);
  document.addEventListener('doke:auth-session-change', render);
})(window);
