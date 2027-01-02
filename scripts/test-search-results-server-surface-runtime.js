'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(
  path.resolve(__dirname, '../assets/js/pages/search/server-results-surface.js'),
  'utf8'
);

function element(name) {
  let text = '';
  const node = {
    name,
    hidden: false,
    disabled: false,
    dataset: {},
    attributes: new Map(),
    children: [],
    setAttribute(key, value) { this.attributes.set(key, String(value)); },
    getAttribute(key) { return this.attributes.get(key) || null; },
    querySelector() { return null; },
    appendChild(child) { this.children.push(child); return child; },
    get childCount() { return this.children.length; },
    set innerHTML(value) {
      if (value === '') this.children = [];
    },
    get innerHTML() { return ''; }
  };
  Object.defineProperty(node, 'textContent', {
    enumerable: true,
    configurable: false,
    get() { return text; },
    set(value) {
      text = String(value == null ? '' : value);
      if (text === '') node.children = [];
    }
  });
  return node;
}

function createRuntime(options = {}) {
  const events = [];
  const calls = [];
  const responses = options.responses || [
    {
      authority: 'public.search_public_services_v1',
      contractVersion: '1.0.0',
      items: [{ id: 'service-a' }, { id: 'service-b' }],
      page: { pageSize: 12, hasNext: true, nextCursor: 'cursor-1' }
    },
    {
      authority: 'public.search_public_services_v1',
      contractVersion: '1.0.0',
      items: [{ id: 'service-b' }, { id: 'service-c' }],
      page: { pageSize: 12, hasNext: false, nextCursor: null }
    }
  ];
  let responseIndex = 0;
  const queryPage = async (request) => {
    calls.push(JSON.parse(JSON.stringify(request)));
    if (options.fail) {
      const error = new Error('RPC unavailable');
      error.code = 'DOKE_SEARCH_AUTHORITY_UNAVAILABLE';
      throw error;
    }
    return responses[Math.min(responseIndex++, responses.length - 1)];
  };

  class CustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init && init.detail || {};
    }
  }

  const document = {
    dispatchEvent(event) { events.push(event); },
    querySelector() { return null; },
    addEventListener() {}
  };

  const context = {
    console,
    Promise,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    JSON,
    CustomEvent,
    URLSearchParams,
    document,
    window: null,
    Doke: {
      services: { search: { queryPage } },
      serviceFavoritesController: { hydrate() { context.favoriteHydrations += 1; } }
    },
    favoriteHydrations: 0
  };
  context.window = context;
  vm.createContext(context);
  // As palavras de problema vêm dos dados da busca; só esse trecho, o resto do arquivo monta a tela.
  const data = require('fs').readFileSync(require('path').join(__dirname, '../assets/js/pages/search-data.js'), 'utf8').replace(/\r\n/g, '\n');
  const part = (from, to) => data.slice(data.indexOf(from), data.indexOf(to));
  vm.runInContext(`(() => { ${part('  const normalize = ', '  // Quem descreve o problema')}${part('  // Quem descreve o problema', '  const getSearchHistory')}window.DokeSearchData = { problemCategory }; })();`, context);
  vm.runInContext(source, context, { filename: 'server-results-surface.js' });

  const ui = {
    grid: element('grid'),
    loadMoreButton: element('loadMoreButton'),
    pagination: element('pagination'),
    count: element('count'),
    title: element('title'),
    description: element('description'),
    inlineEmpty: element('inlineEmpty'),
    states: [],
    chips: [],
    settled: 0,
    refreshed: 0,
    hydrationErrors: []
  };

  const resultContext = {
    query: 'eletricista',
    filters: {
      categories: ['Eletricista'],
      state: 'BA',
      city: 'Salvador',
      neighborhood: 'Centro',
      minRating: 4.5,
      guaranteed: true,
      emergency: false,
      online: false,
      availableToday: true
    },
    grid: ui.grid,
    loadMoreButton: ui.loadMoreButton,
    pagination: ui.pagination,
    count: ui.count,
    title: ui.title,
    description: ui.description,
    inlineEmpty: ui.inlineEmpty,
    createCard(item) { return { serviceId: item.id }; },
    setResultsState(value) { ui.states.push(value); },
    settleHydration() { ui.settled += 1; },
    failHydration(error) { ui.hydrationErrors.push(error); },
    refreshPreviews() { ui.refreshed += 1; },
    renderActiveChips(query, filters, count) { ui.chips.push({ query, filters, count }); }
  };

  return { context, calls, events, ui, resultContext };
}

(async () => {
  const runtime = createRuntime();
  const surface = runtime.context.Doke.searchResultsServerSurface;
  assert(surface, 'server results surface must register');

  await surface.render(runtime.resultContext);
  assert.strictEqual(runtime.calls.length, 1, 'initial render must issue one canonical request');
  assert.strictEqual(runtime.calls[0].pageSize, 12);
  assert.strictEqual(runtime.calls[0].serviceMode, 'any');
  assert.strictEqual(runtime.calls[0].cursor, '');
  assert.deepStrictEqual(Array.from(runtime.calls[0].categories), ['Eletricista']);
  assert.strictEqual(runtime.ui.grid.childCount, 2);
  assert.strictEqual(runtime.ui.count.textContent, '2');
  assert.strictEqual(runtime.ui.loadMoreButton.hidden, false, 'cursor continuation must be visible');
  assert.strictEqual(runtime.ui.pagination.hidden, false);
  assert(runtime.ui.states.includes('results'));

  await surface.loadMore();
  assert.strictEqual(runtime.calls.length, 2, 'load more must issue exactly one next-page request');
  assert.strictEqual(runtime.calls[1].cursor, 'cursor-1');
  assert.strictEqual(runtime.ui.grid.childCount, 3, 'duplicate cursor rows must not be appended');
  assert.strictEqual(runtime.ui.count.textContent, '3');
  assert.strictEqual(runtime.ui.loadMoreButton.hidden, true, 'continuation must hide at the final page');
  assert.strictEqual(surface.getSnapshot().hasNext, false);
  assert.strictEqual(runtime.context.favoriteHydrations, 2);

  runtime.resultContext.query = 'consultoria';
  runtime.resultContext.filters.online = true;
  await surface.render(runtime.resultContext);
  assert.strictEqual(runtime.calls.length, 3);
  assert.strictEqual(runtime.calls[2].serviceMode, 'online');
  assert.strictEqual(runtime.calls[2].cursor, '');
  assert.strictEqual(runtime.ui.grid.childCount, 2, 'new searches must replace prior results');

  // Busca vazia: o problema descrito leva à categoria.
  const nothing = { items: [], page: { pageSize: 12, hasNext: false, nextCursor: null } };
  for (const [query, label] of [['Torneira pingando', 'Ver serviços de Encanador'], ['Tomada não funciona', 'Ver serviços de Eletricista'], ['abacaxi', 'Explorar serviços'], ['abacaxi', 'Explorar serviços com estes filtros']]) {
    const filtered = label.endsWith('filtros');
    const empty = createRuntime({ responses: [nothing, nothing, nothing] });
    const link = element('explore');
    empty.resultContext.query = query;
    const parts = { '[data-results-explore]': link, '[data-results-empty-title]': element('title'), '[data-results-empty-text]': element('text'), '[data-results-empty-reset]': element('reset') };
    parts['[data-results-empty-text]'].textContent = 'Tente ampliar a categoria.';
    empty.resultContext.filters = { searchType: 'services', categories: [], minRating: filtered ? 4 : 0, online: false };
    empty.resultContext.inlineEmpty.querySelector = (selector) => parts[selector] || null;
    await empty.context.Doke.searchResultsServerSurface.render(empty.resultContext);
    assert.strictEqual(link.textContent, label, query);
    if (label.includes('Encanador')) {
      assert.strictEqual(link.getAttribute('href'), 'resultados.html?q=Encanador');
      assert.strictEqual(parts['[data-results-empty-text]'].textContent, 'Parece um serviço de Encanador.');
      assert.strictEqual(parts['[data-results-empty-reset]'].hidden, true);
    }
    if (query === 'abacaxi') {
      // Sem filtro, o texto não fala em filtros nem oferece limpá-los.
      assert.strictEqual(parts['[data-results-empty-text]'].textContent, filtered ? 'Tente ampliar a categoria.' : 'Tente o nome do serviço, como pintura ou limpeza.');
      assert.strictEqual(parts['[data-results-empty-reset]'].hidden, !filtered);
    }
  }

  // Só a categoria escolhida e nada publicado: o aviso diz isso, sem falar em filtros.
  {
    const empty = createRuntime({ responses: [nothing, nothing, nothing] });
    const parts = { '[data-results-explore]': element('explore'), '[data-results-empty-title]': element('title'), '[data-results-empty-text]': element('text'), '[data-results-empty-reset]': element('reset') };
    empty.resultContext.query = '';
    empty.resultContext.filters = { searchType: 'services', categories: ['Elétrica'], minRating: 0, online: false };
    empty.resultContext.inlineEmpty.querySelector = (selector) => parts[selector] || null;
    empty.context.DokeSearchData = { categoryLabel: () => 'Eletricista', problemCategory: () => '' };
    await empty.context.Doke.searchResultsServerSurface.render(empty.resultContext);
    assert.strictEqual(parts['[data-results-empty-title]'].textContent, 'Ainda não há anúncios de Eletricista.');
    assert.strictEqual(parts['[data-results-empty-text]'].textContent, 'Registre o que procura ou veja outros serviços.');
    assert.strictEqual(parts['[data-results-empty-reset]'].hidden, true);
  }

  // Nos anúncios reais não aparece aviso técnico no topo.
  {
    const real = createRuntime();
    const note = element('note');
    real.context.document.querySelector = (selector) => (selector === '[data-search-authority-note]' ? note : null);
    await real.context.Doke.searchResultsServerSurface.render(real.resultContext);
    assert.strictEqual(note.hidden, true);
  }

  const failure = createRuntime({ fail: true });
  await assert.rejects(
    () => failure.context.Doke.searchResultsServerSurface.render(failure.resultContext),
    (error) => error && error.code === 'DOKE_SEARCH_AUTHORITY_UNAVAILABLE'
  );
  assert.strictEqual(failure.calls.length, 1);
  assert.strictEqual(failure.ui.grid.childCount, 0);
  assert(failure.ui.states.includes('error'), 'remote failure must expose an error state');
  assert.strictEqual(failure.ui.hydrationErrors.length, 1);
  const errorEvent = failure.events.find((event) => event.type === 'doke:search-server-error');
  assert(errorEvent, 'canonical failure event must be emitted');
  assert.strictEqual(errorEvent.detail.fallbackUsed, false, 'remote failure cannot use a local catalog fallback');

  const sourceContract = source;
  assert(!sourceContract.includes('localStorage'));
  assert(!sourceContract.includes('sessionStorage'));
  assert(!sourceContract.includes('getServiceMatches'));
  assert(!sourceContract.includes('services.services.list'));
  assert(sourceContract.includes('searchApi().queryPage(request)'));

  console.log('[SEARCH-A05] canonical server results surface runtime: PASS');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
