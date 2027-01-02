/* Partes da busca aberta que o Início e a Loja mostram do mesmo jeito: título, recentes e o que já foi comprado. */
(() => {
  if (window.KontratSearchSections) return;

  const CLOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>';
  const LENS = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/></svg>';
  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };

  function section(title, action) {
    const box = node('section', 'search-panel__section');
    const header = node('div', 'search-panel__header');
    header.append(node('h2', '', title));
    if (action) header.append(action);
    box.append(header);
    return box;
  }

  // Sem nada pesquisado, a parte fica escondida.
  function renderRecent(box, terms) {
    box.replaceChildren();
    box.hidden = !terms.length;
    if (!terms.length) return;
    const clear = node('button', 'doke-btn doke-btn--link', 'Limpar');
    clear.type = 'button';
    clear.setAttribute('data-search-clear-history', '');
    const filled = section('Recentes', clear);
    terms.forEach((term) => {
      const row = node('button', 'search-panel__recent');
      row.type = 'button';
      row.dataset.searchTerm = term;
      row.innerHTML = CLOCK;
      row.append(node('span', '', term));
      filled.append(row);
    });
    box.append(...filled.childNodes);
  }

  // Enquanto a pessoa escreve: o que completa o texto, um por linha.
  function renderComplete(box, items) {
    box.replaceChildren(...items.map((item) => {
      const row = node('button', 'search-panel__recent');
      row.type = 'button';
      row.dataset.searchTerm = item.value;
      row.innerHTML = item.type === 'history' ? CLOCK : LENS;
      row.append(node('span', '', item.label));
      return row;
    }));
    box.hidden = !items.length;
  }

  const rows = async (query) => {
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  };

  // Produtos que a pessoa recebeu e não devolveu, para comprar outra vez.
  async function bought(api, me) {
    const orders = (await rows(api.from('product_orders').select('id,buyer_id,received_at,refunded_at')
      .eq('buyer_id', me).order('created_at', { ascending: false }).limit(20)))
      .filter((order) => order.received_at && !order.refunded_at).slice(0, 3);
    if (!orders.length) return [];
    const items = await rows(api.from('product_order_items').select('order_id,product_id,name').in('order_id', orders.map((order) => order.id)));
    return items.filter((item) => item.product_id)
      .map((item) => ({ title: item.name || 'Produto', href: `produto.html?id=${encodeURIComponent(item.product_id)}` }));
  }

  // Cria os atalhos de "de novo" sem repetir o mesmo endereço.
  function renderAgain(box, title, items) {
    const seen = new Set();
    const unique = items.filter((item) => !seen.has(item.href) && seen.add(item.href)).slice(0, 3);
    box.replaceChildren();
    box.hidden = !unique.length;
    if (!unique.length) return;
    const filled = section(title);
    unique.forEach((item) => {
      const link = node('a', 'search-panel__again', item.title);
      link.href = item.href;
      filled.append(link);
    });
    box.append(...filled.childNodes);
  }

  window.KontratSearchSections = Object.freeze({ node, section, rows, renderRecent, renderComplete, renderAgain, bought });
})();
