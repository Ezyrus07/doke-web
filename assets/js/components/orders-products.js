// "Pedidos" (o que contratei) e "Vendas" usam o mesmo arquivo; nos dois, produto e aluguel têm aba própria.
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
    const title = sales ? 'Vendas' : 'Pedidos';
    document.title = 'Kontrat | ' + title;
    const name = page.querySelector('.orders-page-header__hero-name');
    if (name) name.textContent = title;
    const heading = page.querySelector('[data-orders-title]');
    if (heading) heading.textContent = title;
    // Serviços, produtos e aluguéis ficam em abas separadas, nunca na mesma lista.
    const rentals = page.querySelector('[data-orders-rentals]');
    const bar = page.querySelector('[data-orders-kind]');
    const show = (kind) => {
      page.dataset.kind = kind;
      section.hidden = kind !== 'products';
      rentals.hidden = kind !== 'rentals';
      bar.querySelectorAll('button').forEach((button) => {
        const active = button.dataset.kind === kind;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });
    };
    bar.onclick = (event) => { const button = event.target.closest('[data-kind]'); if (button) show(button.dataset.kind); };
    const asked = new URLSearchParams(root.location.search).get('tipo');
    show({ produtos: 'products', alugueis: 'rentals' }[asked] || 'services');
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
    renderRentals(api, rentals, bar, sales);
    const list = section.querySelector('[data-orders-products-list]');
    const empty = section.querySelector('[data-orders-products-empty]');
    empty.textContent = sales ? 'Você ainda não vendeu produtos.' : 'Você ainda não comprou produtos.';
    const changed = (total) => {
      empty.hidden = total > 0;
      const waiting = list.querySelectorAll('.orders-product__card--action').length;
      const count = bar.querySelector('[data-orders-kind-waiting]');
      count.textContent = String(waiting);
      count.hidden = !waiting;
    };
    try {
      await root.KontratProductOrders.render(list, api, { sales, changed });
    } catch (error) {
      console.warn('[KontratOrdersProducts]', error);
      const message = document.createElement('p');
      message.className = 'doke-error-state';
      message.textContent = 'Não foi possível carregar os pedidos de produtos. Atualize a página.';
      list.replaceChildren(message);
    }
  }

  async function renderRentals(api, section, bar, sales) {
    if (!root.KontratRentalBox) return;
    const list = section.querySelector('[data-orders-rentals-list]');
    const empty = section.querySelector('[data-orders-rentals-empty]');
    empty.textContent = sales ? 'Ninguém pediu seus itens para alugar ainda.' : 'Você ainda não pediu nenhum aluguel.';
    const changed = (total) => {
      empty.hidden = total > 0;
      const waiting = list.querySelectorAll('.orders-product__card--action').length;
      const count = bar.querySelector('[data-orders-kind-rentals]');
      count.textContent = String(waiting);
      count.hidden = !waiting;
    };
    try {
      const viewer = (await api.auth.getSession()).data?.session?.user?.id;
      if (!viewer) { list.replaceChildren(); changed(0); return; }
      await root.KontratRentalBox.renderList(list, api, viewer, { sides: [sales ? 'received' : 'asked'], changed });
    } catch (error) {
      console.warn('[KontratOrdersProducts:rentals]', error);
      const message = document.createElement('p');
      message.className = 'doke-error-state';
      message.textContent = 'Não foi possível carregar os aluguéis. Atualize a página.';
      list.replaceChildren(message);
    }
  }

  root.KontratOrdersProducts = Object.freeze({ render });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render, { once: true });
  else render();
  document.addEventListener('doke:route-ready', render);
  document.addEventListener('doke:auth-session-change', render);
})(window);
