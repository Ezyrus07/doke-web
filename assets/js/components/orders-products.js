// Pedidos de produto dentro de "Pedidos": o mesmo lugar dos serviços, com o filtro Todos, Serviços e Produtos.
// Quem nunca comprou nem vendeu produto não vê nada disto.
(function (root) {
  'use strict';
  if (root.KontratOrdersProducts) return;

  async function render() {
    const section = document.querySelector('[data-orders-products]');
    const bar = document.querySelector('[data-orders-kind]');
    const api = root.DokeSupabase?.getClient();
    if (!section || !bar || !api || !root.KontratProductOrders) return;
    const page = section.closest('.orders-page');
    const list = section.querySelector('[data-orders-products-list]');
    const asked = new URLSearchParams(root.location.search).get('tipo') === 'produtos';
    const show = (kind) => {
      page.dataset.kind = kind;
      bar.querySelectorAll('button').forEach((button) => {
        const active = button.dataset.kind === kind;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });
    };
    bar.onclick = (event) => { const button = event.target.closest('[data-kind]'); if (button) show(button.dataset.kind); };
    show(asked ? 'products' : 'all');
    if (asked) { bar.hidden = false; section.hidden = false; }
    const changed = ({ total, waiting }) => {
      bar.hidden = section.hidden = !total && !asked;
      const count = bar.querySelector('[data-orders-kind-waiting]');
      count.textContent = String(waiting);
      count.hidden = !waiting;
    };
    try {
      await root.KontratProductOrders.render(list, api, changed);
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
