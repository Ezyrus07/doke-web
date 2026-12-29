// Pedidos tem dois lados, Me pediram (?aba=vendas) e Eu pedi; nos dois, produto e aluguel têm aba própria.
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
    // Quem só compra não tem o que escolher.
    const sides = page.querySelector('[data-orders-side]');
    sides.hidden = root.DokeNavigationRegistry?.isProfessionalUser() !== true;
    sides.querySelectorAll('a').forEach((link) => {
      const active = (link.dataset.side === 'sales') === sales;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    // Serviço tem aba própria; produto e aluguel dividem a outra, como em Compras e aluguéis da página de Produtos.
    const rentals = page.querySelector('[data-orders-rentals]');
    const bar = page.querySelector('[data-orders-kind]');
    const head = page.querySelector('.orders-head');
    bar.querySelector('[data-orders-kind-label]').textContent = sales ? 'Vendas e aluguéis' : 'Compras e aluguéis';
    const agenda = page.querySelector('[data-orders-agenda]');
    // O botão da agenda vira a saída dela e devolve a pessoa à aba de onde veio.
    const agendaButton = head.querySelector('button[data-kind="agenda"]');
    let last = 'services';
    const show = (kind) => {
      if (kind !== 'agenda') last = kind;
      agendaButton.textContent = kind === 'agenda' ? 'Voltar aos pedidos' : 'Agenda';
      page.dataset.kind = kind;
      section.hidden = rentals.hidden = kind !== 'items';
      agenda.hidden = kind !== 'agenda';
      const client = root.DokeSupabase?.getClient();
      if (kind === 'agenda' && client) root.KontratOrdersAgenda?.render(agenda, client);
      // Trocar de lado mantém a aba em que a pessoa está.
      sides.querySelectorAll('a').forEach((link) => {
        const query = [link.dataset.side === 'sales' ? 'aba=vendas' : '', kind === 'services' ? '' : 'tipo=' + (kind === 'items' ? 'itens' : 'agenda')].filter(Boolean).join('&');
        link.setAttribute('href', 'pedidos.html' + (query ? '?' + query : ''));
      });
      bar.querySelectorAll('button[data-kind]').forEach((button) => {
        const active = button.dataset.kind === kind;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });
    };
    head.onclick = (event) => { const button = event.target.closest('button[data-kind]'); if (button) show(button === agendaButton && page.dataset.kind === 'agenda' ? last : button.dataset.kind); };
    // Os avisos antigos pedem produtos ou aluguéis pelo nome.
    const asked = new URLSearchParams(root.location.search).get('tipo');
    show(asked === 'agenda' ? 'agenda' : ['itens', 'produtos', 'alugueis'].includes(asked) ? 'items' : 'services');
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
    const rentalsList = rentals.querySelector('[data-orders-rentals-list]');
    const empty = section.querySelector('[data-orders-products-empty]');
    empty.textContent = sales ? 'Você ainda não vendeu nem alugou nada.' : 'Você ainda não comprou nem alugou nada.';
    // Um número e um aviso de vazio para as duas listas, só depois que as duas chegaram.
    const totals = {};
    const changed = (name) => (total) => {
      totals[name] = total;
      empty.hidden = !('products' in totals && 'rentals' in totals) || totals.products + totals.rentals > 0;
      const waiting = [list, rentalsList].reduce((sum, box) => sum + box.querySelectorAll('.orders-product__card--action').length, 0);
      const count = bar.querySelector('[data-orders-kind-waiting]');
      count.textContent = String(waiting);
      count.hidden = !waiting;
    };
    const failed = (box, name, error, text) => {
      console.warn('[KontratOrdersProducts:' + name + ']', error);
      const message = document.createElement('p');
      message.className = 'doke-error-state';
      message.textContent = text;
      box.replaceChildren(message);
    };
    renderRentals(api, rentalsList, sales, changed('rentals'))
      .catch((error) => failed(rentalsList, 'rentals', error, 'Não foi possível carregar os aluguéis. Atualize a página.'));
    try {
      await root.KontratProductOrders.render(list, api, { sales, changed: changed('products') });
    } catch (error) {
      failed(list, 'products', error, 'Não foi possível carregar os pedidos de produtos. Atualize a página.');
    }
  }

  async function renderRentals(api, list, sales, changed) {
    if (!root.KontratRentalBox) { changed(0); return; }
    const viewer = (await api.auth.getSession()).data?.session?.user?.id;
    if (!viewer) { list.replaceChildren(); changed(0); return; }
    await root.KontratRentalBox.renderList(list, api, viewer, { sides: [sales ? 'received' : 'asked'], changed });
  }

  root.KontratOrdersProducts = Object.freeze({ render });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render, { once: true });
  else render();
  document.addEventListener('doke:route-ready', render);
  document.addEventListener('doke:auth-session-change', render);
})(window);
