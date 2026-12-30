/* Busca aberta da página inicial. No celular, tocar no campo abre uma tela com recentes, o que dá para
   pedir de novo e sugestões; no computador, a lista que já existe ganha o símbolo do guia. */
(() => {
  if (window.KontratSearchPanel) return;

  const FIELD = '#doke-shell-search-input';
  const SUGGESTIONS = ['Eletricista', 'Encanador', 'Pintura', 'Limpeza', 'Frete', 'Aulas'];
  const ICON = {
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>'
  };
  let run = 0;

  // Roxo com azul marca o guia como ajuda inteligente. Cada botão leva o próprio degradê: o de um botão
  // escondido não pinta o outro.
  const guideIcon = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2563eb"/><stop offset="1" stop-color="#7c3aed"/></linearGradient></defs><path fill="url(#${id})" d="M10 3l2 5.5 5.5 2-5.5 2L10 18l-2-5.500-5.500-2 5.500-2zM18.500 14l1 2.500 2.500 1-2.500 1-1 2.500-1-2.500-2.500-1 2.500-1z"/></svg>`;

  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };
  const button = (className, label, icon, attribute) => {
    const element = node('button', className);
    element.type = 'button';
    element.setAttribute('aria-label', label);
    element.setAttribute(attribute, '');
    element.innerHTML = icon;
    return element;
  };
  const panel = () => document.querySelector('[data-search-panel]');
  const go = (url) => (window.DokeNavigate ? window.DokeNavigate(url) : window.location.assign(url));

  // O cabeçalho é refeito a cada página: os botões entram de novo quando faltam.
  function controls() {
    const form = document.querySelector('form[data-shell-search]');
    if (form && !form.querySelector('[data-search-panel-close]')) {
      form.prepend(button('search-panel__back', 'Fechar a busca', ICON.back, 'data-search-panel-close'));
      form.querySelector('.doke-mobile-shell__field').after(button('search-guide-open', 'Guia: não sabe o que procurar?', guideIcon('search-guide-mobile'), 'data-search-guide-open'));
    }
    const submit = document.querySelector('.home-search-hero__button');
    if (submit && !submit.parentElement.querySelector('[data-search-guide-open]')) {
      submit.before(button('search-guide-open', 'Guia: não sabe o que procurar?', guideIcon('search-guide-desktop'), 'data-search-guide-open'));
    }
  }

  function section(title, action) {
    const box = node('section', 'search-panel__section');
    const header = node('div', 'search-panel__header');
    header.append(node('h2', '', title));
    if (action) header.append(action);
    box.append(header);
    return box;
  }

  function renderRecent(box) {
    const terms = window.DokeSearchData?.getSearchHistory() || [];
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
      row.innerHTML = ICON.clock;
      row.append(node('span', '', term));
      filled.append(row);
    });
    box.append(...filled.childNodes);
  }

  const rows = async (query) => {
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  };

  async function hired(api, me) {
    const orders = await rows(api.from('orders').select('id,title,service_id,professional_id,client_id,status')
      .eq('client_id', me).eq('status', 'completed').order('updated_at', { ascending: false }).limit(3));
    return orders.flatMap((order) => {
      const href = order.service_id ? `detalhe-anuncio.html?id=${encodeURIComponent(order.service_id)}&orcamento=1`
        : order.professional_id ? `perfil.html?id=${encodeURIComponent(order.professional_id)}` : '';
      return href ? [{ title: order.title || 'Serviço', href }] : [];
    });
  }

  async function bought(api, me) {
    const orders = (await rows(api.from('product_orders').select('id,buyer_id,received_at,refunded_at')
      .eq('buyer_id', me).order('created_at', { ascending: false }).limit(20)))
      .filter((order) => order.received_at && !order.refunded_at).slice(0, 3);
    if (!orders.length) return [];
    const items = await rows(api.from('product_order_items').select('order_id,product_id,name').in('order_id', orders.map((order) => order.id)));
    return items.filter((item) => item.product_id)
      .map((item) => ({ title: item.name || 'Produto', href: `produto.html?id=${encodeURIComponent(item.product_id)}` }));
  }

  async function renderAgain(box) {
    const turn = ++run;
    const api = window.DokeSupabase?.getClient();
    const me = api && (await api.auth.getSession()).data?.session?.user?.id;
    if (!me) return;
    // Uma leitura que falhe não esconde a outra.
    const found = await Promise.allSettled([hired(api, me), bought(api, me)]);
    if (turn !== run || !box.isConnected) return;
    found.filter((result) => result.status === 'rejected').forEach((result) => console.warn('[KontratSearchPanel]', result.reason));
    const seen = new Set();
    const items = found.flatMap((result) => result.value || []).filter((item) => !seen.has(item.href) && seen.add(item.href)).slice(0, 3);
    if (!items.length) return;
    const filled = section('Pedir de novo');
    items.forEach((item) => {
      const link = node('a', 'search-panel__again', item.title);
      link.href = item.href;
      filled.append(link);
    });
    box.append(...filled.childNodes);
    box.hidden = false;
  }

  function open() {
    controls();
    if (panel()) return;
    const form = document.querySelector('form[data-shell-search]');
    if (!form) return;
    window.scrollTo(0, 0);
    document.body.classList.add('kontrat-search-open');
    const root = node('div', 'search-panel');
    root.setAttribute('data-search-panel', '');
    root.style.top = `${Math.round(form.getBoundingClientRect().bottom)}px`;
    const recent = node('section', 'search-panel__section');
    const again = node('section', 'search-panel__section');
    again.setAttribute('data-search-again', '');
    again.hidden = true;
    const suggestions = section('Sugestões');
    const chips = node('div', 'search-panel__chips');
    SUGGESTIONS.forEach((term) => {
      const chip = node('button', 'doke-chip', term);
      chip.type = 'button';
      chip.dataset.searchTerm = term;
      chips.append(chip);
    });
    suggestions.append(chips);
    renderRecent(recent);
    root.append(recent, again, suggestions);
    document.body.append(root);
    renderAgain(again).catch((error) => console.warn('[KontratSearchPanel]', error));
  }

  function close() {
    run += 1;
    panel()?.remove();
    document.body.classList.remove('kontrat-search-open');
  }

  document.addEventListener('focusin', (event) => {
    if (event.target.matches?.(FIELD)) open();
    else if (event.target.matches?.('#main-site-search')) controls();
  });

  document.addEventListener('click', (event) => {
    const target = event.target.closest?.('[data-search-panel-close], [data-search-guide-open], [data-search-clear-history], [data-search-term], .search-panel__again');
    if (!target) return;
    if (target.matches('[data-search-panel-close]')) {
      close();
      document.querySelector(FIELD)?.blur();
    } else if (target.matches('[data-search-guide-open]')) {
      event.preventDefault();
      window.KontratSearchGuide?.open(target);
    } else if (target.matches('[data-search-clear-history]')) {
      window.DokeSearchData?.saveSearchHistory([]);
      renderRecent(target.closest('.search-panel__section'));
    } else if (target.matches('.search-panel__again')) {
      close();
    } else if (target.closest('[data-search-panel]')) {
      const term = target.dataset.searchTerm;
      window.DokeSearchData?.addSearchHistory(term);
      close();
      go(`resultados.html?q=${encodeURIComponent(term)}`);
    }
  });

  document.addEventListener('submit', (event) => {
    if (!event.target.matches?.('form[data-shell-search]')) return;
    const term = event.target.querySelector(FIELD)?.value.trim();
    if (!term) return;
    window.DokeSearchData?.addSearchHistory(term);
    close();
  }, true);

  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !document.querySelector('dialog[open]')) close(); });
  document.addEventListener('doke:route-ready', () => { close(); controls(); });
  window.addEventListener('popstate', close);

  window.KontratSearchPanel = Object.freeze({ open, close });
  controls();
})();
