/* Busca aberta do Início e de Resultados. No celular, tocar no campo abre uma tela com recentes, o que dá para
   pedir de novo e as categorias de serviço; no computador, a lista que já existe ganha o símbolo do guia. */
(() => {
  if (window.KontratSearchPanel) return;

  const FIELD = '#doke-shell-search-input';
  const ICON = {
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>'
  };
  const parts = window.KontratSearchSections;
  let run = 0;

  // Roxo com azul marca o guia como ajuda inteligente. Cada botão leva o próprio degradê: o de um botão
  // escondido não pinta o outro.

  const { node, section, rows, bought } = parts;
  const button = (className, label, icon, attribute) => {
    const element = node('button', className);
    element.type = 'button';
    element.setAttribute('aria-label', label);
    element.setAttribute(attribute, '');
    element.innerHTML = icon;
    return element;
  };
  const panel = () => document.querySelector('[data-search-panel]');
  // A estrela sozinha não diz o que faz: dentro da busca o guia vai escrito por extenso.
  const guideRow = (star) => {
    const row = button('search-panel__guide', 'Não sabe o nome? Conte o problema', window.KontratAI.icon(star), 'data-search-guide-open');
    row.append(node('span', '', 'Não sabe o nome? Conte o problema'));
    return row;
  };
  const inShop = () => Boolean(window.DokeSearchData?.inProducts?.());
  const go = (url) => (window.DokeNavigate ? window.DokeNavigate(url) : window.location.assign(url));

  // O cabeçalho é refeito a cada página: os botões entram de novo quando faltam.
  function controls() {
    const form = document.querySelector('form[data-shell-search]');
    // O exemplo do campo do cabeçalho fala do que se procura ali.
    if (inShop()) form?.querySelector(FIELD)?.setAttribute('placeholder', 'Ex: bolo, furadeira...');
    if (form && !form.querySelector('[data-search-panel-close]')) {
      form.prepend(button('search-panel__back', 'Fechar a busca', ICON.back, 'data-search-panel-close'));
    }
    // O guia só existe no Início.
    if (form && window.KontratAI && !form.querySelector('[data-search-guide-open]')) {
      form.querySelector('.doke-mobile-shell__field').after(button('search-guide-open', 'Guia: não sabe o que procurar?', window.KontratAI.icon('search-guide-mobile'), 'data-search-guide-open'));
    }
    // O campo do Início e o da tela de resultados têm os mesmos botões.
    const submit = document.querySelector(':is([data-searchbox], [data-results-search-form]) .home-search-hero__button');
    if (submit && !submit.parentElement.querySelector('[data-search-guide-open]')) {
      submit.before(button('search-guide-open', 'Guia: não sabe o que procurar?', window.KontratAI.icon('search-guide-desktop'), 'data-search-guide-open'));
    }
    if (submit && !submit.parentElement.querySelector('.search-voice')) {
      const field = submit.parentElement.querySelector('input');
      const mic = window.KontratVoice?.button('search-voice', field, () => field.form.requestSubmit());
      if (mic) submit.before(mic);
    }
    const list = window.KontratAI && document.querySelector('[data-searchbox] [data-search-dropdown]');
    if (list && !list.querySelector('[data-search-guide-open]')) list.prepend(guideRow('search-guide-row'));
  }

  const renderRecent = (box) => parts.renderRecent(box, window.DokeSearchData?.getSearchHistory() || []);

  async function hired(api, me) {
    const orders = await rows(api.from('orders').select('id,title,service_id,professional_id,client_id,status')
      .eq('client_id', me).eq('status', 'completed').order('updated_at', { ascending: false }).limit(3));
    return orders.flatMap((order) => {
      const href = order.service_id ? `detalhe-anuncio.html?id=${encodeURIComponent(order.service_id)}&orcamento=1`
        : order.professional_id ? `perfil.html?id=${encodeURIComponent(order.professional_id)}` : '';
      return href ? [{ title: order.title || 'Serviço', href }] : [];
    });
  }

  async function renderAgain(box) {
    const turn = ++run;
    const api = window.DokeSupabase?.getClient();
    const me = api && (await api.auth.getSession()).data?.session?.user?.id;
    if (!me) return;
    // Uma leitura que falhe não esconde a outra.
    const found = await Promise.allSettled(inShop() ? [bought(api, me)] : [hired(api, me), bought(api, me)]);
    if (turn !== run || !box.isConnected) return;
    found.filter((result) => result.status === 'rejected').forEach((result) => console.warn('[KontratSearchPanel]', result.reason));
    parts.renderAgain(box, inShop() ? 'Comprar de novo' : 'Pedir de novo', found.flatMap((result) => result.value || []));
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
    const complete = node('section', 'search-panel__section');
    complete.setAttribute('data-search-complete', '');
    complete.hidden = true;
    const recent = node('section', 'search-panel__section');
    const again = node('section', 'search-panel__section');
    again.setAttribute('data-search-again', '');
    again.hidden = true;
    // As categorias são as mesmas da lista do computador: uma só fonte, no Início.
    const categories = document.querySelector('[data-search-categories]')?.cloneNode(true);
    if (categories) {
      categories.className = 'search-panel__section search-categories';
      categories.hidden = false;
      categories.querySelector('.search-dropdown__section-header').replaceWith(...section(categories.querySelector('strong').textContent).childNodes);
    }
    renderRecent(recent);
    root.append(...(window.KontratAI ? [guideRow('search-guide-panel')] : []), complete, recent, again, ...(categories ? [categories] : []));
    document.body.append(root);
    follow();
    suggest();
    renderAgain(again).catch((error) => console.warn('[KontratSearchPanel]', error));
  }

  // Escrevendo, as sugestões tomam o lugar dos recentes e das categorias.
  function suggest() {
    const box = panel()?.querySelector('[data-search-complete]');
    if (!box) return;
    const typed = document.querySelector(FIELD)?.value.trim() || '';
    if (typed.length >= 2) window.DokeSearchData?.loadTitles?.(suggest);
    parts.renderComplete(box, typed.length < 2 ? [] : window.DokeSearchData?.getSuggestionMatches(typed) || []);
    panel().classList.toggle('is-typing', !box.hidden);
  }

  // Com o teclado aberto o iPhone rola a página mesmo travada: ela volta, e a tela continua colada no campo.
  function follow() {
    const root = panel();
    const form = document.querySelector('form[data-shell-search]');
    if (!root || !form) return;
    if (window.scrollY || window.visualViewport?.offsetTop) window.scrollTo({ top: 0, behavior: 'instant' });
    root.style.top = `${Math.round(form.getBoundingClientRect().bottom)}px`;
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

  document.addEventListener('input', (event) => { if (event.target.matches?.(FIELD)) suggest(); });

  document.addEventListener('click', (event) => {
    const target = event.target.closest?.('[data-search-panel-close], [data-search-panel] [data-search-clear-history], [data-search-term], .search-panel__again, [data-search-panel] .search-categories__item');
    if (!target) return;
    if (target.matches('[data-search-panel-close]')) {
      close();
      document.querySelector(FIELD)?.blur();
    } else if (target.matches('[data-search-clear-history]')) {
      window.DokeSearchData?.saveSearchHistory([]);
      renderRecent(target.closest('.search-panel__section'));
    } else if (target.matches('.search-panel__again, .search-categories__item')) {
      close();
    } else if (target.closest('[data-search-panel]')) {
      const term = target.dataset.searchTerm;
      window.DokeSearchData?.addSearchHistory(term);
      close();
      go(`resultados.html?${inShop() ? 'area=produtos&' : ''}q=${encodeURIComponent(term)}`);
    }
  });

  // Quem procura tocando no desenho também quer achar de novo depois. Na captura, porque o roteador do
  // site trata o clique no link antes de ele chegar aqui embaixo.
  document.addEventListener('click', (event) => {
    const item = event.target.closest?.('[data-search-panel] .search-categories__item');
    // Na loja a categoria não é um termo de busca: não vira recente.
    if (item && !inShop()) window.DokeSearchData?.addSearchHistory(item.textContent.trim());
  }, true);

  document.addEventListener('submit', (event) => {
    if (!event.target.matches?.('form[data-shell-search]')) return;
    const term = event.target.querySelector(FIELD)?.value.trim();
    if (!term) return;
    window.DokeSearchData?.addSearchHistory(term);
    close();
  }, true);

  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !document.querySelector('dialog[open]')) close(); });
  document.addEventListener('doke:route-ready', () => { close(); controls(); });
  // Virar o aparelho refaz o cabeçalho: os botões da busca voltam.
  document.addEventListener('doke:mobile-shell-rendered', controls);
  window.addEventListener('popstate', close);
  window.addEventListener('scroll', follow, { passive: true });
  window.visualViewport?.addEventListener('resize', follow, { passive: true });
  window.visualViewport?.addEventListener('scroll', follow, { passive: true });

  window.KontratSearchPanel = Object.freeze({ open, close });
  controls();
})();
