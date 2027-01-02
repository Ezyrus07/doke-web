window.DokeInitSearchResults = function DokeInitSearchResults() {
  window.DokeSearchResultsCleanup?.();

  // Uma frase ("pintor na Pituba hoje") vira filtros no endereço antes de a página ler o que procurar.
  if (window.KontratAI?.needs(window.location.search)) {
    const path = window.location.pathname;
    window.KontratAI.apply().then(() => { if (window.location.pathname === path) window.DokeInitSearchResults(); });
    return;
  }

  const routeController = new AbortController();
  const { signal } = routeController;
  const searchData = window.DokeSearchData || {};
  const params = new URLSearchParams(window.location.search);
  const uiSelectApi = window.DokeUiSelect;

  const queryAny = (...selectors) => {
    for (const selector of selectors) {
      const node = document.querySelector(selector);
      if (node) return node;
    }
    return null;
  };

  const queryAllAny = (...selectors) => {
    for (const selector of selectors) {
      const nodes = [...document.querySelectorAll(selector)];
      if (nodes.length) return nodes;
    }
    return [];
  };

  const els = {
    resultsSearchForm: queryAny('[data-results-search-form]', '[data-results-topbar-search]', '[data-global-topbar-search]'),
    resultsSearchInput: queryAny('[data-results-search-input]', '[data-results-topbar-search] input[type="search"]', '[data-global-topbar-search] input[type="search"]'),
    resultsSearchBox: queryAny('[data-results-searchbox]', '[data-results-topbar-search]', '[data-global-topbar-search]'),
    resultsSearchDropdown: queryAny('[data-results-search-dropdown]'),
    resultsRecommendationsSection: queryAny('[data-results-recommendations-section]'),
    resultsHistorySection: queryAny('[data-results-history-section]'),
    resultsSearchHistoryList: queryAny('[data-results-search-history-list]'),
    resultsCategoriesSection: queryAny('[data-results-search-dropdown] [data-search-categories]'),
    resultsSearchResultsList: queryAny('[data-results-search-results-list]'),
    resultsSearchEmpty: queryAny('[data-results-search-empty]'),
    resultsSearchClear: queryAny('[data-results-search-clear]'),
    topbarSearchForm: queryAny('[data-results-topbar-search]', '[data-global-topbar-search]'),
    topbarSearchInput: queryAny('[data-results-topbar-search] input[type="search"]', '[data-results-topbar-input]', '[data-global-topbar-search] input[type="search"]'),
    resultsFiltersOpenButtons: queryAllAny('[data-results-filters-open]'),
    resultsFiltersCloseButton: queryAny('[data-results-filters-close]'),
    resultsFiltersBackdrop: queryAny('[data-results-filters-backdrop]'),
    searchModeInputs: queryAllAny('input[name="searchType"]'),
    filtersForm: queryAny('[data-results-filters-form]'),
    categoryList: queryAny('[data-results-category-list]', '[data-results-catégory-list]'),
    stateSelect: queryAny('[data-results-state-select]', '[data-results-staté-select]'),
    citySelect: queryAny('[data-results-city-select]'),
    neighborhoodSelect: queryAny('[data-results-neighborhood-select]'),



    loadingState: queryAny('[data-results-loading]'),
    resultsGrid: queryAny('[data-results-grid]'),
    resultsPagination: queryAny('[data-results-pagination]'),
    resultsLoadMore: queryAny('[data-results-load-more]'),
    resultsEmptyTitle: queryAny('[data-results-empty-title]'),
    resultsEmptyText: queryAny('[data-results-empty-text]'),
    resultsInlineEmpty: queryAny('[data-results-inline-empty]'),
    resultsActiveChips: queryAny('[data-results-active-chips]'),
    resultsEmptyReset: queryAny('[data-results-empty-reset]'),
    resultsSummary: queryAny('[data-results-summary]'),
    resultsUsersSection: queryAny('[data-results-users]'),
    resultsUsersGrid: queryAny('[data-results-users-grid]'),
    resultsVideosSection: queryAny('[data-results-videos]'),
    resultsVideosGrid: queryAny('[data-results-videos-grid]'),
    resultsBeforeAfterSection: queryAny('[data-results-before-after]'),
    resultsBeforeAfterGrid: queryAny('[data-results-before-after-grid]'),
    resultsTitle: queryAny('[data-results-title]'),
    resultsDescription: queryAny('[data-results-description]'),
    resultsCount: queryAny('[data-results-count]'),










    stateHosts: queryAllAny('[data-results-state]')
  };

  if (!els.resultsSearchForm || !els.resultsSearchInput || !els.filtersForm || !els.resultsGrid) {
    return;
  }

  const resultsBoundary = queryAny('[data-state-boundary="resultados"]');
  const queryCards = els.loadingState?.querySelector('[data-results-query-cards]');
  const initialCards = resultsBoundary?.querySelector('[data-results-hydration-skeleton] .results-hydration-skeleton__cards');
  if (queryCards && initialCards && !queryCards.childElementCount) {
    queryCards.replaceChildren(...[...initialCards.children].map((card) => card.cloneNode(true)));
  }
  window.KontratResultsSkeletonShape?.();
  const resultsHydration = (() => {
    if (!resultsBoundary || !window.DokePageHydration?.create) return null;
    if (resultsBoundary.__dokeResultsHydration) return resultsBoundary.__dokeResultsHydration;
    const hydration = window.DokePageHydration.create({
      page: 'resultados',
      root: resultsBoundary,
      loadingSelectors: ['[data-state-loading]'],
      emptySelectors: ['[data-state-empty]'],
      errorSelectors: ['[data-state-error]'],
      skeletonSelectors: ['[data-results-hydration-skeleton]'],
      readySelectors: ['[data-results-hydration-ready]'],
      skeletonMode: 'hard-load',
      readyPolicy: 'after-skeleton',
      preserveReadyDuringHydration: true,
      revealReadyOnEmpty: false,
      waitFor: ['dom', 'render'],
      minDuration: 0,
      maxDuration: 8000,
      onRetry: () => retryResults(),
      // The page shell remains useful when a search has zero cards; the
      // inline empty state inside the results layout owns that condition.
      hasItems: () => true
    });
    resultsBoundary.__dokeResultsHydration = hydration;
    hydration.start();
    hydration.mark('dom');
    return hydration;
  })();

  let initialResultsHydrationSettled = false;
  const settleResultsHydration = () => {
    if (!resultsBoundary) return;
    resultsBoundary.dataset.dataState = 'ready';
    resultsBoundary.dataset.resultsUiReady = 'true';
    if (initialResultsHydrationSettled) {
      resultsHydration?.hideEmpties?.();
      resultsHydration?.syncReady?.(true);
      return;
    }
    initialResultsHydrationSettled = true;
    resultsHydration?.mark?.('render');
  };

  const failResultsHydration = (error) => {
    resultsHydration?.error?.(error, { source: 'search-results-renderer' });
  };

  const normalize = searchData.normalize || ((value = '') => String(value || '').toLowerCase());
  const serverResultsSurface = window.Doke?.searchResultsServerSurface;
  const resultsPresentationAdapter = window.Doke?.searchResultsDomAdapter?.install?.();
  const getShortVideoMatches = searchData.getShortVideoMatches || (() => []);
  const addSearchHistory = searchData.addSearchHistory || (() => {});
  const getSearchHistory = searchData.getSearchHistory || (() => []);
  const saveSearchHistory = searchData.saveSearchHistory || (() => {});
  const getSuggestionMatches = searchData.getSuggestionMatches || (() => []);
  const recommendations = searchData.recommendations || [];
  const categories = searchData.categories || searchData.catégories || [];
  const locationOptions = searchData.locationOptions || {};
  const states = locationOptions.states || locationOptions.statés || [];
  const citiesByState = locationOptions.citiesByState || locationOptions.citiesByStaté || {};
  const neighborhoodsByCity = locationOptions.neighborhoodsByCity || {};



  let activeSearchIndex = -1;
  let activeSearchMode = 'services';
  let previewController = null;
  let filtersHandle = null;
  let filtersPortal = null;
  let filtersObserver = null;

  window.DokeSearchResultsCleanup = () => {
    routeController.abort();
    filtersObserver?.disconnect();
    filtersHandle?.close({ reason: 'route-change', restoreFocus: false });
    restoreFiltersAvailability();
    shellFilterAttributes.forEach((values, node) => values.forEach(([name, value]) => {
      if (value == null) node.removeAttribute(name);
      else node.setAttribute(name, value);
    }));
    document.body.classList.remove('results-filters-open', 'results-filters-open-from-home');
    document.documentElement.classList.remove('results-filters-open', 'results-filters-open-from-home');
    previewController?.abort();
    previewController = null;
    serverResultsSurface?.cancel?.();
    resultsPresentationAdapter?.cleanup?.();
    closeResultsSearchDropdown();
  };


  const searchItemIcon = (type = 'search') => {
    if (type === 'history') {
      return '<svg viewBox="0 0 24 24"><path d="M12 7.5v5l3 2"></path><path d="M4.8 12a7.2 7.2 0 1 0 2.1-5.1"></path><path d="M4.8 5.7v3.6h3.6"></path></svg>';
    }
    return '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"></circle><path d="m20 20-4.2-4.2"></path></svg>';
  };

  const createSuggestionButton = ({ label, meta, value, type = 'search' }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'search-suggestion';
    button.dataset.value = value || label;
    button.innerHTML = `
      <span class="search-suggestion__main">
        <span class="search-suggestion__icon" aria-hidden="true">${searchItemIcon(type)}</span>
        <span class="search-suggestion__text">
          <span class="search-suggestion__label"></span>
          <span class="search-suggestion__meta"></span>
        </span>
      </span>
    `;
    // O termo pode vir de um link: entra como texto, nunca como código.
    button.querySelector('.search-suggestion__label').textContent = label;
    button.querySelector('.search-suggestion__meta').textContent = meta || '';
    return button;
  };

  const renderResultsHistory = () => {
    if (!els.resultsSearchHistoryList) return 0;
    const history = getSearchHistory();
    els.resultsSearchHistoryList.innerHTML = '';
    history.forEach((item) => {
      els.resultsSearchHistoryList.appendChild(searchData.recentRow(item, () => {
        syncResultsSearchDropdown();
        els.resultsSearchInput?.focus();
      }));
    });
    return history.length;
  };

  const renderResultsSuggestions = (query = '') => {
    if (!els.resultsSearchResultsList) return 0;
    els.resultsSearchResultsList.innerHTML = '';
    activeSearchIndex = -1;

    const cleanQuery = String(query || '').trim();
    if (cleanQuery.length < 2) {
      return 0;
    }

    const matches = getSuggestionMatches(cleanQuery);
    matches.forEach((item) => {
      els.resultsSearchResultsList.appendChild(createSuggestionButton(item));
    });

    return matches.length;
  };

  const syncResultsSearchSections = (query = '', typing = false) => {
    const cleanQuery = String(query || '').trim();
    const historyCount = els.resultsSearchHistoryList?.children.length || 0;
    const suggestionCount = els.resultsSearchResultsList?.children.length || 0;
    const hasQuery = cleanQuery.length >= 2;

    // Como no Início: as categorias saem enquanto a pessoa digita. Tocar no campo já preenchido traz de volta.
    if (els.resultsCategoriesSection) {
      els.resultsCategoriesSection.hidden = typing && hasQuery;
    }

    if (els.resultsHistorySection) {
      // Match index.html: empty input shows recent searches; typed queries prioritize suggestions/results.
      els.resultsHistorySection.hidden = historyCount === 0 || hasQuery;
    }

    if (els.resultsRecommendationsSection) {
      // Matched autocomplete rows live in the “Resultados” section.
      els.resultsRecommendationsSection.hidden = suggestionCount === 0 || !hasQuery;
    }

    if (els.resultsSearchEmpty) {
      // resultados.html already renders its own fallback cards/empty state.
      // The autocomplete should stay compact and never duplicate an empty-results panel.
      els.resultsSearchEmpty.hidden = true;
    }
  };

  const openResultsSearchDropdown = () => {
    if (!els.resultsSearchDropdown || !els.resultsSearchInput) return;
    els.resultsSearchDropdown.hidden = false;
    els.resultsSearchBox?.classList.add('is-search-open');
    els.resultsSearchInput.setAttribute('aria-expanded', 'true');
  };

  function closeResultsSearchDropdown() {
    if (!els.resultsSearchDropdown || !els.resultsSearchInput) return;
    els.resultsSearchDropdown.hidden = true;
    els.resultsSearchBox?.classList.remove('is-search-open');
    els.resultsSearchInput.setAttribute('aria-expanded', 'false');
    activeSearchIndex = -1;
  }

  const syncResultsSearchDropdown = (event) => {
    if (!els.resultsSearchDropdown || !els.resultsSearchInput) return;

    // Nomes dos itens à venda: chegando depois, a lista é refeita se a pessoa ainda está no campo.
    if (searchData.inProducts?.() && els.resultsSearchInput.value.trim().length >= 2) {
      searchData.loadTitles(() => { if (document.activeElement === els.resultsSearchInput) syncResultsSearchDropdown({ type: 'input' }); });
    }
    renderResultsHistory();
    renderResultsSuggestions(els.resultsSearchInput.value);
    syncResultsSearchSections(els.resultsSearchInput.value, event?.type === 'input');

    const shouldOpen = Boolean(
      (els.resultsRecommendationsSection && !els.resultsRecommendationsSection.hidden) ||
      (els.resultsHistorySection && !els.resultsHistorySection.hidden) ||
      (els.resultsCategoriesSection && !els.resultsCategoriesSection.hidden)
    );

    if (shouldOpen) {
      openResultsSearchDropdown();
      return;
    }

    closeResultsSearchDropdown();
  };

  const getVisibleResultsSearchOptions = () => {
    if (!els.resultsSearchDropdown || els.resultsSearchDropdown.hidden) return [];
    return [...els.resultsSearchDropdown.querySelectorAll('.search-suggestion:not([hidden]), .search-chip:not([hidden])')];
  };

  const getSearchMode = () =>
    els.searchModeInputs.find((input) => input.checked)?.value || activeSearchMode || 'services';

  const setSearchMode = (mode = 'services') => {
    activeSearchMode = ['services', 'products', 'users', 'workers', 'before-after'].includes(mode) ? mode : 'services';
    els.searchModeInputs.forEach((input) => {
      input.checked = input.value === activeSearchMode;
    });
    syncResultsMode(activeSearchMode);
    const selectedInput = els.searchModeInputs.find((input) => input.checked);
    const selectedOption = selectedInput?.closest('label');
    if (selectedOption && window.matchMedia('(max-width: 760px)').matches) {
      window.requestAnimationFrame(() => {
        const rail = selectedOption.closest('.search-scope');
        if (!rail) return;
        const endPadding = 18;
        const targetLeft = selectedOption.offsetLeft + selectedOption.offsetWidth - rail.clientWidth + endPadding;
        rail.scrollTo({ left: Math.max(0, targetLeft), behavior: 'auto' });
      });
    }
  };

  const syncResultsMode = (mode = getSearchMode()) => {
    const safeMode = ['services', 'products', 'users', 'workers', 'before-after'].includes(mode) ? mode : 'services';
    resultsLayout?.setAttribute('data-results-mode', safeMode);
    els.resultsGrid?.setAttribute('data-results-mode', safeMode);
    // No celular os filtros saem do layout para a folha: o modo vai junto no formulário.
    els.filtersForm?.setAttribute('data-results-mode', safeMode);
  };

  const refreshResultPreviews = () => {
    previewController?.abort();
    previewController = new AbortController();
    const previewSignal = previewController.signal;
    window.DokeHomeWorkers?.create({ signal: previewSignal });
  };

  const fillSelectOptions = (select, values, placeholder) => {
    if (!select) return;
    const current = select.value;
    // A cidade e o bairro podem vir de um link: entram como texto, nunca como código.
    select.replaceChildren(new Option(placeholder, ''), ...(values || []).map((value) => new Option(String(value), String(value))));
    if ([...select.options].some((option) => option.value === current)) {
      select.value = current;
    }
    uiSelectApi?.refresh(select);
  };

  const enhanceResultsSelects = () => {
    uiSelectApi?.enhanceAll(document);
    [els.stateSelect, els.citySelect, els.neighborhoodSelect].forEach((select) => {
      if (select) uiSelectApi?.refresh(select);
    });
  };

  const getSelectedCategoriesFromParams = () => {
    const raw = [
      ...params.getAll('category'),
      ...params.getAll('categories'),
      ...params.getAll('catégory'),
      ...params.getAll('catégorie')
    ];

    return [...new Set(raw.map((value) => String(value || '').trim()).filter(Boolean))];
  };

  const renderCategoryFilters = () => {
    if (!els.categoryList) return;

    const selected = getSelectedCategoriesFromParams();
    els.categoryList.innerHTML = categories
      .map((category) => {
        const checked = selected.some((item) => normalize(item) === normalize(category));
        return `
          <label class="results-category-chip">
            <input type="checkbox" name="categories" value="${category}" ${checked ? 'checked' : ''} />
            <span>${searchData.categoryLabel?.(category) || category}</span>
          </label>
        `;
      })
      .join('');
  };

  const withValue = (values, value) => (!value || values.includes(value) ? values : [...values, value]);

  const showCities = (selected) => {
    const uf = els.stateSelect?.value || '';
    if (!uf || !searchData.loadCities) return;
    searchData.loadCities(uf).then((cities) => {
      if (els.stateSelect.value !== uf) return;
      const current = els.citySelect?.value || selected;
      fillSelectOptions(els.citySelect, withValue(cities, current), 'Qualquer cidade');
      if (current && els.citySelect) {
        els.citySelect.value = current;
        uiSelectApi?.refresh(els.citySelect);
      }
    });
  };

  const showNeighborhoods = (selected) => {
    const uf = els.stateSelect?.value || '';
    const city = els.citySelect?.value || '';
    if (!uf || !city || !searchData.loadNeighborhoods) return;
    searchData.loadNeighborhoods(uf, city).then((list) => {
      if (els.stateSelect.value !== uf || els.citySelect.value !== city) return;
      const current = els.neighborhoodSelect?.value || selected;
      fillSelectOptions(els.neighborhoodSelect, withValue(list, current), 'Qualquer bairro');
      if (current && els.neighborhoodSelect) {
        els.neighborhoodSelect.value = current;
        uiSelectApi?.refresh(els.neighborhoodSelect);
      }
    });
  };

  const bootstrapLocationSelects = () => {
    fillSelectOptions(els.stateSelect, states, 'Qualquer estado');

    const stateValue = params.get('state') || params.get('staté') || '';
    if (els.stateSelect && stateValue) {
      els.stateSelect.value = stateValue;
      uiSelectApi?.refresh(els.stateSelect);
    }

    const cityValue = params.get('city') || '';
    fillSelectOptions(els.citySelect, withValue(citiesByState[els.stateSelect?.value || ''] || [], cityValue), 'Qualquer cidade');
    if (els.citySelect && cityValue) {
      els.citySelect.value = cityValue;
      uiSelectApi?.refresh(els.citySelect);
    }
    showCities(cityValue);

    const neighborhoodValue = params.get('neighborhood') || '';
    fillSelectOptions(els.neighborhoodSelect, withValue(neighborhoodsByCity[els.citySelect?.value || ''] || [], neighborhoodValue), 'Qualquer bairro');
    showNeighborhoods(neighborhoodValue);
    if (els.neighborhoodSelect && neighborhoodValue) {
      els.neighborhoodSelect.value = neighborhoodValue;
      uiSelectApi?.refresh(els.neighborhoodSelect);
    }

    const minRatingSelect = els.filtersForm.querySelector('select[name="minRating"]');
    const minRatingValue = params.get('minRating') || '';
    if (minRatingSelect && minRatingValue) {
      minRatingSelect.value = minRatingValue;
      uiSelectApi?.refresh(minRatingSelect);
    }

    ['guaranteed', 'emergency', 'online', 'availableToday'].forEach((name) => {
      const input = els.filtersForm.querySelector(`[name="${name}"]`);
      if (input) input.checked = params.get(name) === '1';
    });
  };

  const syncInputs = (value) => {
    if (els.resultsSearchInput) els.resultsSearchInput.value = value;
    if (els.topbarSearchInput) els.topbarSearchInput.value = value;
  };

  const applySearchSuggestion = (value) => {
    const cleanValue = String(value || '').trim();
    if (!cleanValue) return;
    syncInputs(cleanValue);
    closeResultsSearchDropdown();
    setQuery(cleanValue);
    loadResults();
  };

  const setResultsState = (state) => {
    if (resultsPresentationAdapter) return;
    const isLoading = state === 'loading';
    const isEmpty = state === 'empty';

    els.stateHosts.forEach((host) => {
      host.dataset.resultsState = state;
      host.setAttribute('aria-busy', isLoading ? 'true' : 'false');
    });

    if (els.loadingState) els.loadingState.hidden = !isLoading;
    if (els.resultsGrid) els.resultsGrid.hidden = isLoading;
    if (els.resultsInlineEmpty) els.resultsInlineEmpty.hidden = !isEmpty;
  };

  const presentLocalResults = ({ mode, query, count, filters }) =>
    resultsPresentationAdapter?.commitLocal?.({ mode, query, count, filters, sections: {} }) || null;

  const resultsLayout = queryAny('[data-results-layout]');
  const RESULTS_FILTERS_DESKTOP_MEDIA = '(min-width: 961px)';
  const filtersDesktopMedia = typeof window.matchMedia === 'function'
    ? window.matchMedia(RESULTS_FILTERS_DESKTOP_MEDIA)
    : null;
  const isDesktopFilters = () => filtersDesktopMedia ? filtersDesktopMedia.matches : window.innerWidth > 960;
  const filtersPanel = queryAny('[data-results-pane="filters"]');
  let shellFilterButton = null;
  const shellFilterAttributes = new Map();
  const filtersAvailability = ['inert', 'aria-hidden'].map((name) => [name, filtersPanel?.getAttribute(name)]);
  const restoreFiltersAvailability = () => {
    if (!filtersPanel) return;
    filtersAvailability.forEach(([name, value]) => {
      if (value == null) filtersPanel.removeAttribute(name);
      else filtersPanel.setAttribute(name, value);
    });
  };

  const syncFiltersOverlay = () => {
    const touchOpen = !signal.aborted && !isDesktopFilters() && document.body.classList.contains('results-filters-open');
    shellFilterButton = queryAny('[data-shell-filter]');
    if (!signal.aborted && shellFilterButton) {
      if (!shellFilterAttributes.has(shellFilterButton)) {
        shellFilterAttributes.set(shellFilterButton, ['aria-expanded', 'aria-controls'].map((name) => [name, shellFilterButton.getAttribute(name)]));
      }
      shellFilterButton.setAttribute('aria-expanded', String(touchOpen));
      if (filtersPanel?.id) shellFilterButton.setAttribute('aria-controls', filtersPanel.id);
    }
    if (isDesktopFilters() || signal.aborted) restoreFiltersAvailability();
    else if (filtersPanel) {
      filtersPanel.inert = !touchOpen;
      filtersPanel.setAttribute('aria-hidden', String(!touchOpen));
    }
    if (!touchOpen) {
      filtersHandle?.close({ restoreFocus: !signal.aborted && !isDesktopFilters() });
      return;
    }
    if (filtersHandle || filtersPortal) return;
    const api = window.Doke?.overlayExperience;
    const panel = queryAny('[data-results-pane="filters"]');
    const surface = panel?.querySelector('.results-panel');
    if (!api || !surface) return;
    const trigger = [document.activeElement, shellFilterButton, ...els.resultsFiltersOpenButtons].find((node) => {
      if (!node?.matches?.('[data-shell-filter], [data-results-filters-open]') || !node.isConnected) return false;
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden';
    });
    // Keep dialog semantics off the surface: global dialog sizing would change its geometry.
    const root = document.createElement('div');
    root.dataset.resultsFiltersOverlay = '';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', panel.getAttribute('aria-label') || 'Filtros da busca');
    const positions = [panel, els.resultsFiltersBackdrop].filter(Boolean).map((node) => {
      const marker = document.createComment('results-filters-position');
      node.before(marker);
      root.appendChild(node);
      return { node, marker };
    });
    filtersPortal = root;
    document.body.appendChild(root);
    const restore = () => {
      filtersHandle = null;
      positions.forEach(({ node, marker }) => marker.replaceWith(node));
      root.remove();
      filtersPortal = null;
    };
    try {
      filtersHandle = api.open({
        id: 'results-touch-filters', kind: 'sheet', root, surface, trigger,
        initialFocus: els.resultsFiltersCloseButton,
        onRequestClose: () => syncFilterUi(false),
        onAfterClose: restore,
      });
    } catch (error) {
      restore();
      syncFilterUi(false);
      console.error('[resultados] Falha ao registrar filtros acessíveis.', error);
    }
  };
  // search-data owns Escape and can close the UI before the overlay key handler runs.
  filtersObserver = new MutationObserver(syncFiltersOverlay);
  filtersObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  const syncFilterUi = (isOpen) => {
    els.resultsFiltersOpenButtons.forEach((button) => button.setAttribute('aria-expanded', String(isOpen)));
    if (resultsLayout) {
      resultsLayout.classList.toggle('is-filters-open', isOpen && isDesktopFilters());
      resultsLayout.classList.toggle('is-filters-collapsed', !isOpen && isDesktopFilters());
    }
    if (els.resultsFiltersBackdrop) els.resultsFiltersBackdrop.hidden = !(!isDesktopFilters() && isOpen);
    document.body.classList.toggle('results-filters-open', !isDesktopFilters() && isOpen);
    document.documentElement.classList.remove('results-filters-open');
    document.body.classList.toggle('results-filters-collapsed', !isOpen && isDesktopFilters());
  };

  const openMobileFilters = () => {
    syncFilterUi(true);
  };

  const closeMobileFilters = () => {
    syncFilterUi(false);
  };

  const toggleFilters = () => {
    const currentlyOpen = isDesktopFilters()
      ? els.resultsFiltersOpenButtons.some((button) => button.getAttribute('aria-expanded') === 'true')
      : document.body.classList.contains('results-filters-open');
    syncFilterUi(!currentlyOpen);
  };

  const setQuery = (value) => {
    const cleanValue = String(value || '').trim();
    params.set('type', getSearchMode());

    if (cleanValue) {
      params.set('q', cleanValue);
      addSearchHistory(cleanValue);
    } else {
      params.delete('q');
    }

    syncInputs(cleanValue);
    window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
    return cleanValue;
  };

  const persistFiltersToParams = (filters) => {
    params.set('type', filters.searchType || getSearchMode());
    params.delete('category');
    params.delete('categories');
    params.delete('state');
    params.delete('city');
    params.delete('neighborhood');
    params.delete('minRating');
    ['guaranteed', 'emergency', 'online', 'availableToday'].forEach((name) => params.delete(name));

    filters.categories.forEach((category) => params.append('category', category));
    if (filters.state) params.set('state', filters.state);
    if (filters.city) params.set('city', filters.city);
    if (filters.neighborhood) params.set('neighborhood', filters.neighborhood);
    if (filters.minRating) params.set('minRating', String(filters.minRating));
    ['guaranteed', 'emergency', 'online', 'availableToday'].forEach((name) => {
      if (filters[name]) params.set(name, '1');
    });
  };

  const getFilters = () => {
    const formData = new FormData(els.filtersForm);
    return {
      searchType: getSearchMode(),
      categories: [...formData.getAll('categories')].map((value) => String(value || '').trim()).filter(Boolean),
      state: String(formData.get('state') || formData.get('staté') || '').trim(),
      city: String(formData.get('city') || '').trim(),
      neighborhood: String(formData.get('neighborhood') || '').trim(),
      minRating: Number(formData.get('minRating') || 0),
      guaranteed: formData.get('guaranteed') === 'on',
      emergency: formData.get('emergency') === 'on',
      online: formData.get('online') === 'on',
      availableToday: formData.get('availableToday') === 'on'
    };
  };

  const formatCount = (value) => String(Math.max(0, Number(value) || 0));

  // Vários fluxos escrevem o número; a palavra ao lado acompanha todos eles.
  const countWord = els.resultsCount?.nextElementSibling;
  if (countWord) {
    new MutationObserver(() => {
      countWord.textContent = els.resultsCount.textContent.trim() === '1' ? 'resultado' : 'resultados';
    }).observe(els.resultsCount, { childList: true, characterData: true, subtree: true });
  }

  let publicationsRequest = 0;

  // Na busca de Produtos, as abas Workers e Publicações trazem só o que é de produto.
  const ofProducts = () => Boolean(window.KontratProductResults?.active());

  // Publicações reais, filtradas pela descrição.
  const renderPublications = async (query, filters) => {
    const request = ++publicationsRequest;
    const publications = window.KontratPublications;
    const stale = () => request !== publicationsRequest || getSearchMode() !== 'before-after' || !els.resultsGrid.isConnected;
    if (els.resultsTitle) els.resultsTitle.textContent = query ? `Publicações para "${query}"` : 'Publicações em destaque';
    const about = ofProducts() ? 'Fotos de produtos à venda e para alugar.' : 'Trabalhos publicados por profissionais.';
    if (els.resultsDescription) els.resultsDescription.textContent = about;
    if (els.resultsCount) els.resultsCount.textContent = '…'; // o número da aba anterior não vale aqui
    els.resultsGrid.replaceChildren(...Array.from({ length: 4 }, window.DokeProfessionalPortfolio.renderSkeleton));
    setResultsState('loading');
    let posts = [];
    let failed = false;
    try {
      posts = await publications.load(24, undefined, { video: false, products: ofProducts() });
    } catch {
      failed = true;
    }
    if (stale()) return;
    const wanted = normalize(query).replace(/publicacoes|antes e depois|antes depois/g, '').trim();
    const found = wanted ? posts.filter((post) => normalize(post.description).includes(wanted)) : posts;
    els.resultsGrid.replaceChildren(...found.map(publications.card));
    const presented = presentLocalResults({ mode: 'before-after', query, count: found.length, filters });
    if (!presented) {
      if (els.resultsTitle) els.resultsTitle.textContent = query ? `Publicações para "${query}"` : 'Publicações em destaque';
      if (els.resultsCount) els.resultsCount.textContent = formatCount(found.length);
      setResultsState(found.length ? 'results' : 'empty');
    }
    if (els.resultsDescription) {
      if (failed) els.resultsDescription.textContent = 'Não foi possível carregar as publicações.';
      else els.resultsDescription.textContent = found.length ? about : 'Não encontramos publicações com esse termo.';
    }
    renderActiveChips(query, filters, found.length);
    settleResultsHydration();
  };

  // Quem anuncia o que foi buscado: "pintura" acha os pintores, não só quem tem a palavra no nome ou no vídeo.
  const advertisers = async (query) => {
    const term = String(query || '').replace(/workers?|v[ií]deos?/gi, '').trim();
    if (!term) return [];
    try {
      const page = await window.Doke.repositories.search.queryPage({ query: term, pageSize: 24 });
      return [...new Set(page.items.map((item) => item.providerId).filter(Boolean))];
    } catch {
      return [];
    }
  };

  const renderWorkers = async (query, filters) => {
    const request = ++publicationsRequest;
    const stale = () => request !== publicationsRequest || getSearchMode() !== 'workers' || !els.resultsGrid.isConnected;
    if (els.resultsTitle) els.resultsTitle.textContent = query ? `Workers para "${query}"` : 'Workers em destaque';
    const about = ofProducts() ? 'Vídeos curtos de produtos à venda e para alugar.' : 'Vídeos curtos publicados por profissionais.';
    if (els.resultsDescription) els.resultsDescription.textContent = about;
    if (els.resultsCount) els.resultsCount.textContent = '…'; // o número da aba anterior não vale aqui
    els.resultsGrid.replaceChildren(...Array.from({ length: 4 }, window.DokeHomeWorkers.skeleton));
    setResultsState('loading');
    let posts = [];
    let authors = new Map();
    let offering = new Set();
    let failed = false;
    try {
      [posts, offering] = await Promise.all([
        window.KontratPublications.load(24, undefined, { video: true, products: ofProducts() }),
        // Quem anuncia o serviço buscado só vale para vídeo de serviço.
        ofProducts() ? new Set() : advertisers(query).then((ids) => new Set(ids))
      ]);
      authors = await window.DokeHomeWorkers.people(posts);
    } catch {
      failed = true;
    }
    if (stale()) return;
    const wanted = normalize(query).replace(/workers?|videos?/g, '').trim();
    const found = wanted
      ? posts.filter((post) => normalize(post.description).includes(wanted) || offering.has(post.professional_id))
      : posts;
    els.resultsGrid.replaceChildren(...found.map((post) => window.DokeHomeWorkers.card(post, found, authors)));
    const presented = presentLocalResults({ mode: 'workers', query, count: found.length, filters });
    if (!presented) {
      if (els.resultsTitle) els.resultsTitle.textContent = query ? `Workers para "${query}"` : 'Workers em destaque';
      if (els.resultsCount) els.resultsCount.textContent = formatCount(found.length);
      setResultsState(found.length ? 'results' : 'empty');
    }
    if (els.resultsDescription) {
      if (failed) els.resultsDescription.textContent = 'Não foi possível carregar os vídeos.';
      else els.resultsDescription.textContent = found.length ? about : 'Não encontramos workers com esse termo.';
    }
    renderActiveChips(query, filters, found.length);
    settleResultsHydration();
  };

  // Perfis reais de profissionais.
  const renderUsers = async (query, filters) => {
    const request = ++publicationsRequest;
    const stale = () => request !== publicationsRequest || getSearchMode() !== 'users' || !els.resultsGrid.isConnected;
    // O título já é o da aba escolhida, em vez de ficar o da aba anterior enquanto carrega.
    if (els.resultsTitle) els.resultsTitle.textContent = query ? `Usuários para "${query}"` : 'Usuários em destaque';
    if (els.resultsDescription) els.resultsDescription.textContent = 'Profissionais da Kontrat.';
    if (els.resultsCount) els.resultsCount.textContent = '…'; // o número da aba anterior não vale aqui
    els.resultsGrid.replaceChildren(...Array.from({ length: 4 }, window.DokeProfessionalCard.skeleton));
    setResultsState('loading');
    let people = [];
    let failed = false;
    try {
      // Primeiro quem bate pelo nome; depois quem anuncia o serviço.
      const [named, offering] = await Promise.all([
        window.DokeFollowsRepository.searchProfessionals(query),
        advertisers(query)
      ]);
      const known = new Set(named.map((person) => person.user_id));
      people = named.concat(await window.DokeFollowsRepository.professionalsByIds(offering.filter((id) => !known.has(id))));
    } catch {
      failed = true;
    }
    if (stale()) return;
    els.resultsGrid.replaceChildren(...people.map((person) => {
      const card = window.DokeProfessionalCard.create(person);
      card.classList.add('professional-showcase-card--results', 'results-user-card');
      return card;
    }));
    const presented = presentLocalResults({ mode: 'users', query, count: people.length, filters });
    if (!presented) {
      if (els.resultsTitle) els.resultsTitle.textContent = query ? `Usuários para "${query}"` : 'Usuários em destaque';
      if (els.resultsCount) els.resultsCount.textContent = formatCount(people.length);
      setResultsState(people.length ? 'results' : 'empty');
    }
    if (els.resultsDescription) {
      if (failed) els.resultsDescription.textContent = 'Não foi possível carregar os perfis.';
      else els.resultsDescription.textContent = people.length
        ? 'Profissionais da Kontrat.'
        : 'Não encontramos profissionais para essa busca.';
    }
    renderActiveChips(query, filters, people.length);
    settleResultsHydration();
  };

  const renderActiveChips = (query, filters, count) => {
    if (!els.resultsActiveChips) return;

    const chips = [];
    // The visible search pill already communicates the current query. Keep this
    // rail for secondary filters only to avoid duplicate “Busca: ...” chips.
    if (filters.categories.length) chips.push(...filters.categories.map((category) => searchData.categoryLabel?.(category) || category));
    if (filters.state) chips.push(filters.state);
    if (filters.city) chips.push(filters.city);
    if (filters.neighborhood) chips.push(filters.neighborhood);
    if (filters.guaranteed) chips.push('Com garantia');
    if (filters.emergency) chips.push('Atendimento emergencial');
    if (filters.online) chips.push('Online');
    if (filters.availableToday) chips.push('Disponível hoje');
    if (filters.minRating) chips.push(`Nota mínima ${String(filters.minRating).replace('.', ',')}`);

    els.resultsActiveChips.hidden = !chips.length;
    els.resultsActiveChips.replaceChildren(...chips.map((chip) => Object.assign(document.createElement('span'), { className: 'results-active-chip', textContent: chip })));
  };

  const renderRelatedSections = () => {
    if (resultsPresentationAdapter?.clearRelatedSections) {
      resultsPresentationAdapter.clearRelatedSections();
      return;
    }
    const hide = (section, grid) => {
      if (grid) grid.innerHTML = '';
      if (section) section.hidden = true;
    };

    hide(els.resultsUsersSection, els.resultsUsersGrid);
    hide(els.resultsVideosSection, els.resultsVideosGrid);
    hide(els.resultsBeforeAfterSection, els.resultsBeforeAfterGrid);
  };

  const renderResults = () => {
    window.KontratResultsMatch?.show([], els.resultsGrid);
    // O que a busca de produtos mudou volta ao normal antes de cada aba.
    document.querySelector('[data-results-product-chip]')?.replaceChildren();
    [els.resultsEmptyTitle, els.resultsEmptyText].forEach((node) => { if (node?.dataset.defaultText) node.textContent = node.dataset.defaultText; });
    if (els.resultsEmptyReset) els.resultsEmptyReset.hidden = false;
    const query = String(params.get('q') || '').trim();
    const filters = getFilters();
    syncResultsMode(filters.searchType);
    persistFiltersToParams(filters);
    window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);

    const isUserSearch = filters.searchType === 'users';
    const isWorkerSearch = filters.searchType === 'workers';
    const isBeforeAfterSearch = filters.searchType === 'before-after';

    renderRelatedSections();

    if (filters.searchType !== 'services') {
      serverResultsSurface?.deactivate?.({
        loadMoreButton: els.resultsLoadMore,
        pagination: els.resultsPagination
      });
    }

    if (filters.searchType === 'products') {
      publicationsRequest += 1;
      if (els.resultsActiveChips) els.resultsActiveChips.hidden = true;
      return window.KontratProductResults.render({
        query, form: els.filtersForm, grid: els.resultsGrid, count: els.resultsCount, title: els.resultsTitle,
        description: els.resultsDescription, setResultsState, settle: settleResultsHydration,
        present: (found) => presentLocalResults({ mode: 'products', query, count: found, filters }),
        refresh: (select) => uiSelectApi?.refresh(select)
      });
    }

    if (isUserSearch) {
      renderUsers(query, filters);
      return;
    }

    if (isWorkerSearch) {
      renderWorkers(query, filters);
      return;
    }

    if (isBeforeAfterSearch) {
      renderPublications(query, filters);
      return;
    }

    if (!serverResultsSurface?.render) {
      const error = new Error('Não foi possível carregar agora. Recarregue a página e tente de novo.');
      error.code = 'DOKE_SEARCH_AUTHORITY_UNAVAILABLE';
      const ticket = resultsPresentationAdapter?.begin?.({ mode: 'services', operation: 'initial', query, filters });
      if (ticket) {
        resultsPresentationAdapter.fail(ticket, { mode: 'services', query, errorCode: error.code });
      } else {
        setResultsState('error');
      }
      failResultsHydration(error);
      console.error('[resultados] Autoridade canônica de busca indisponível.', error);
      return Promise.reject(error);
    }

    return serverResultsSurface.render({
      query,
      filters,
      grid: els.resultsGrid,
      loadMoreButton: els.resultsLoadMore,
      pagination: els.resultsPagination,
      count: els.resultsCount,
      title: els.resultsTitle,
      description: els.resultsDescription,
      inlineEmpty: els.resultsInlineEmpty,
      createCard: window.Doke.publicServiceCard.create,
      setResultsState,
      settleHydration: settleResultsHydration,
      failHydration: failResultsHydration,
      refreshPreviews: refreshResultPreviews,
      renderActiveChips,
      presentation: resultsPresentationAdapter
    }).then((items) => {
      window.KontratResultsMatch?.show(items, els.resultsGrid);
      return items;
    }).catch((error) => {
      console.error('[resultados] Falha ao consultar a busca canônica.', error);
      return [];
    });
  };

  const retryResults = () => {
    if (signal.aborted || !resultsHydration?.restart()) return;
    initialResultsHydrationSettled = false;
    resultsHydration.mark('dom');
    const request = serverResultsSurface?.retry ? serverResultsSurface.retry() : renderResults();
    Promise.resolve(request).catch(failResultsHydration);
  };

  const loadResults = (fresh = false) => {
    void fresh;
    return Promise.resolve(renderResults()).catch((error) => {
      setResultsState('error');
      failResultsHydration(error);
      console.error('[resultados] Falha ao carregar os resultados.', error);
      return [];
    });
  };

  const handleSearchSubmit = (event, sourceInput) => {
    event.preventDefault();
    if (window.KontratAI?.hints(sourceInput?.value)) {
      closeResultsSearchDropdown();
      window.KontratAI.restart(sourceInput.value);
      window.DokeInitSearchResults();
      return;
    }
    const query = setQuery(sourceInput?.value || '');
    if (!query && sourceInput) sourceInput.focus();
    closeResultsSearchDropdown();
    loadResults();
    if (isDesktopFilters()) {
      syncFilterUi(true);
    }
  };

  window.KontratProductResults?.adapt(els.filtersForm);
  const initialQuery = String(params.get('q') || '');
  const initialType = String(params.get('type') || '').trim().replace(/^publications$/, 'before-after');
  const inferredType = (() => {
    const normalizedQuery = normalize(initialQuery);
    if (initialType) return initialType;
    if (/\bworkers?\b|\bvideos?\b/.test(normalizedQuery)) return 'workers';
    if (normalizedQuery.includes('antes e depois') || normalizedQuery.includes('antes depois') || normalizedQuery.includes('publicacoes') || normalizedQuery.includes('publicações')) return 'before-after';
    return window.KontratProductResults?.active() ? 'products' : 'services';
  })();
  syncInputs(initialQuery);
  setSearchMode(inferredType);
  renderCategoryFilters();
  enhanceResultsSelects();
  bootstrapLocationSelects();
  renderResultsHistory();
  renderResultsSuggestions(els.resultsSearchInput.value);
  syncResultsSearchSections(els.resultsSearchInput.value);
  closeResultsSearchDropdown();
  loadResults();
  syncFilterUi(isDesktopFilters());
  syncFiltersOverlay();

  els.resultsSearchForm.addEventListener('submit', (event) => handleSearchSubmit(event, els.resultsSearchInput), { signal });
  els.topbarSearchForm?.addEventListener('submit', (event) => handleSearchSubmit(event, els.topbarSearchInput), { signal });

  els.resultsSearchInput?.addEventListener('focus', syncResultsSearchDropdown, { signal });
  els.resultsSearchInput?.addEventListener('click', syncResultsSearchDropdown, { signal });
  els.resultsSearchInput?.addEventListener('input', () => {
    syncResultsSearchDropdown({ type: 'input' });
  }, { signal });

  els.resultsSearchInput?.addEventListener('keydown', (event) => {
    const options = getVisibleResultsSearchOptions();

    if (event.key === 'ArrowDown' && options.length) {
      event.preventDefault();
      activeSearchIndex = Math.min(activeSearchIndex + 1, options.length - 1);
      options.forEach((option, index) => option.classList.toggle('is-active', index === activeSearchIndex));
      options[activeSearchIndex]?.scrollIntoView({ block: 'nearest' });
    }

    if (event.key === 'ArrowUp' && options.length) {
      event.preventDefault();
      activeSearchIndex = Math.max(activeSearchIndex - 1, 0);
      options.forEach((option, index) => option.classList.toggle('is-active', index === activeSearchIndex));
      options[activeSearchIndex]?.scrollIntoView({ block: 'nearest' });
    }

    if (event.key === 'Enter' && activeSearchIndex >= 0 && options[activeSearchIndex]) {
      event.preventDefault();
      applySearchSuggestion(options[activeSearchIndex].dataset.value || options[activeSearchIndex].textContent || '');
    }

    if (event.key === 'Escape') {
      closeResultsSearchDropdown();
    }
  }, { signal });

  els.resultsSearchDropdown?.addEventListener('click', (event) => {
    const action = event.target.closest('.search-suggestion, .search-chip');
    if (!action) return;
    applySearchSuggestion(action.dataset.value || action.textContent || '');
  }, { signal });

  document.addEventListener('click', (event) => {
    if (!event.target.closest('[data-results-searchbox]')) {
      closeResultsSearchDropdown();
    }
  }, { signal });

  els.resultsSearchClear?.addEventListener('click', () => {
    saveSearchHistory([]);
    syncResultsSearchDropdown();
  }, { signal });
  els.resultsFiltersOpenButtons.forEach((button) => button.addEventListener('click', toggleFilters, { signal }));
  els.resultsFiltersCloseButton?.addEventListener('click', toggleFilters, { signal });
  els.resultsFiltersBackdrop?.addEventListener('click', closeMobileFilters, { signal });
  window.addEventListener('resize', () => {
    if (isDesktopFilters()) {
      const keepOpen = !resultsLayout?.classList.contains('is-filters-collapsed');
      syncFilterUi(keepOpen);
      return;
    }
    syncFilterUi(false);
  }, { signal });
  els.resultsEmptyReset?.addEventListener('click', () => {
    els.filtersForm.reset();
    renderCategoryFilters();
    bootstrapLocationSelects();
    loadResults();
    if (isDesktopFilters()) {
      syncFilterUi(true);
    }
  }, { signal });
  els.filtersForm.addEventListener('submit', (event) => {
    event.preventDefault();
    loadResults();
    closeMobileFilters();
  }, { signal });

  els.filtersForm.addEventListener('change', (event) => {
    if (event.target === els.stateSelect) {
      fillSelectOptions(els.citySelect, citiesByState[els.stateSelect?.value || ''] || [], 'Qualquer cidade');
      fillSelectOptions(els.neighborhoodSelect, [], 'Qualquer bairro');
      showCities('');
    }

    if (event.target === els.citySelect) {
      fillSelectOptions(els.neighborhoodSelect, neighborhoodsByCity[els.citySelect?.value || ''] || [], 'Qualquer bairro');
      showNeighborhoods('');
    }

    loadResults();
  }, { signal });

  els.searchModeInputs.forEach((input) => {
    input.addEventListener('change', () => {
      params.set('type', getSearchMode());
      loadResults();
    }, { signal });
  });

  els.resultsLoadMore?.addEventListener('click', () => {
    serverResultsSurface?.loadMore?.().catch((error) => {
      console.error('[resultados] Falha ao carregar a próxima página.', error);
    });
  }, { signal });

  const refreshPublicServices = () => { loadResults(true); };
  document.addEventListener('doke:service-created', refreshPublicServices, { signal });
  document.addEventListener('doke:service-updated', refreshPublicServices, { signal });

  const cleanupResultsRouteState = () => window.DokeSearchResultsCleanup?.();
  document.addEventListener('doke:route-leaving', cleanupResultsRouteState, { signal });
  window.addEventListener('pagehide', cleanupResultsRouteState, { signal });
  window.addEventListener('beforeunload', cleanupResultsRouteState, { signal });
};


// Initialized by assets/js/core/app.js on direct load and by stable-shell-router on route swaps.
