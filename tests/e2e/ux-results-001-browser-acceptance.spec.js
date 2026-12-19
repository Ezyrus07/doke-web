const { test, expect } = require('@playwright/test');

const viewports = [
  { name: 'desktop', width: 1366, height: 768, isMobile: false, hasTouch: false },
  { name: 'tablet-820', width: 820, height: 1180, isMobile: false, hasTouch: true },
  { name: 'tablet-810', width: 810, height: 1080, isMobile: false, hasTouch: true },
  { name: 'tablet-608', width: 608, height: 926, isMobile: false, hasTouch: true },
  { name: 'mobile', width: 390, height: 844, isMobile: true, hasTouch: true },
];

test.beforeEach(async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: '',
  }));
  await page.route('https://fonts.googleapis.com/**', (route) => route.fulfill({
    contentType: 'text/css',
    body: '',
  }));
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
  await page.route('https://*.supabase.co/**', (route) => route.abort());
});

async function boot(page) {
  await page.goto('/resultados.html?q=limpeza&type=services');
  await expect.poll(() => page.evaluate(() => Boolean(
    window.Doke?.searchResultsPresentation
    && window.Doke?.searchResultsDomAdapter
    && document.querySelector('[data-results-grid]')
  )), { timeout: 30_000 }).toBe(true);

  await page.evaluate(() => {
    window.DokeSearchResultsCleanup?.();
    const grid = document.querySelector('[data-results-grid]');
    grid.hidden = false;
    grid.textContent = '';
    const installation = window.Doke.searchResultsDomAdapter.install({
      initial: {
        applied: true,
        searchFingerprint: 'browser-initial',
        mode: 'services',
        state: 'idle',
        authority: 'fixture_catalog',
        coverage: 'current_environment',
      },
    });
    const cards = (labels) => {
      grid.textContent = '';
      labels.forEach((label) => {
        const card = document.createElement('article');
        card.className = 'doke-ad-card doke-card';
        card.dataset.acceptanceCard = label;
        card.textContent = label;
        grid.appendChild(card);
      });
      grid.hidden = false;
    };
    const read = () => {
      const layout = document.querySelector('[data-results-layout]');
      const loading = document.querySelector('[data-results-loading]');
      const empty = document.querySelector('[data-results-inline-empty]');
      const loadMore = document.querySelector('[data-results-load-more]');
      return {
        state: layout?.dataset.resultsState || '',
        title: document.querySelector('[data-results-title]')?.textContent || '',
        count: document.querySelector('[data-results-count]')?.textContent || '',
        gridHidden: grid.hidden,
        gridCount: grid.children.length,
        loadingHidden: loading?.hidden ?? true,
        emptyHidden: empty?.hidden ?? true,
        loadMoreHidden: loadMore?.hidden ?? true,
        loadMoreDisabled: loadMore?.disabled ?? false,
        loadMoreAriaDisabled: loadMore?.getAttribute('aria-disabled') || 'false',
        loadMoreText: loadMore?.textContent || '',
        errorHidden: document.querySelector('[data-state-error]')?.hidden ?? true,
        active: document.activeElement === document.querySelector('[data-results-search-input]')
          ? 'search'
          : document.activeElement === loadMore ? 'load-more' : '',
        overflow: Math.max(document.body.scrollWidth, document.documentElement.scrollWidth) - innerWidth,
      };
    };
    window.__uxResults = { installation, grid, cards, read };
  });
  await page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }));
}

async function seed(page, count = 2, hasNext = true) {
  return page.evaluate(({ count, hasNext }) => {
    const h = window.__uxResults;
    h.cards(Array.from({ length: count }, (_, index) => `accepted-${index + 1}`));
    const ticket = h.installation.begin({
      mode: 'services',
      operation: 'initial',
      query: 'limpeza',
      authority: 'fixture_catalog',
      coverage: 'current_environment',
    });
    const receipt = h.installation.commit(ticket, {
      applied: true,
      state: 'ready',
      query: 'limpeza',
      count,
      hasNext,
      authority: 'fixture_catalog',
      coverage: 'current_environment',
      sections: {
        users: { count: 1, intentFingerprint: ticket.searchFingerprint },
        workers: { count: 1, intentFingerprint: 'stale-owner' },
      },
    });
    return {
      applied: receipt?.applied === true,
      state: h.read(),
      usersVisible: !document.querySelector('[data-results-users]')?.hidden,
      workersVisible: !document.querySelector('[data-results-videos]')?.hidden,
    };
  }, { count, hasNext });
}

for (const viewport of viewports) {
  test.describe(`UX-RESULTS-001 ${viewport.name}`, () => {
    test.use({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: viewport.isMobile,
      hasTouch: viewport.hasTouch,
    });

    test('PD-RESULTS-001 keeps results-only decision hierarchy without inferred trust', async ({ page }) => {
      test.setTimeout(90_000);
      await boot(page);
      await expect.poll(() => page.evaluate(() => Boolean(window.Doke?.publicServiceCard?.create))).toBe(true);

      const evidence = await page.evaluate(() => {
        const layout = document.querySelector('[data-results-layout]');
        const grid = document.querySelector('[data-results-grid]');
        if (layout) {
          layout.hidden = false;
          layout.dataset.resultsMode = 'services';
        }
        grid.hidden = false;
        grid.textContent = '';

        const primary = window.Doke.publicServiceCard.create({
          id: 'pd-results-service',
          title: 'Fotografia profissional para marcas e eventos',
          category: 'Fotografia',
          providerName: 'André Foto',
          providerHandle: 'andrefoto',
          rating: 4.9,
          reviewsCount: 42,
          responseTime: 'em 35 min',
          availableToday: true,
          verified: true,
          location: 'Salvador, BA',
          priceValue: 600,
          tags: ['eventos', 'marcas'],
        }, { searchResult: true });

        const bare = window.Doke.publicServiceCard.create({
          id: 'pd-results-bare',
          title: 'Serviço sem sinais adicionais',
          category: 'Serviço',
          providerName: 'Profissional Doke',
          location: 'Salvador, BA',
          priceValue: 300,
        }, { searchResult: true });

        grid.append(primary, bare);

        const body = primary.querySelector('.doke-ad-card__body');
        const children = [...body.children];
        const sellerIndex = children.findIndex((node) => node.classList.contains('doke-ad-card__identity') && node.querySelector('.doke-ad-card__seller'));
        const titleIndex = children.findIndex((node) => node.classList.contains('doke-ad-card__title'));
        const facts = [...primary.querySelectorAll('[data-results-decision-fact]')];
        const visibleFacts = facts.filter((node) => getComputedStyle(node).display !== 'none');
        const cardStyle = getComputedStyle(primary);
        const titleStyle = getComputedStyle(primary.querySelector('.doke-ad-card__title'));
        const gridStyle = getComputedStyle(grid);
        const cardBox = primary.getBoundingClientRect();
        const gridBox = grid.getBoundingClientRect();

        return {
          sellerIndex,
          sellerName: primary.querySelector('.doke-ad-card__seller-name')?.textContent.trim(),
          titleIndex,
          facts: facts.map((node) => node.textContent.trim()),
          visibleFactCount: visibleFacts.length,
          captionSizes: [...primary.querySelectorAll('.doke-ad-card__rating, .doke-ad-card__location, .doke-ad-card__category, [data-results-decision-fact]')]
            .filter((node) => node.getClientRects().length)
            .map((node) => Number.parseFloat(getComputedStyle(node).fontSize)),
          categoryInBody: Boolean(body.querySelector('.doke-ad-card__category')),
          favoriteInMedia: Boolean(primary.querySelector('.doke-ad-card__media .doke-ad-card__favorite')),
          actionHeight: primary.querySelector('.doke-ad-card__cta').getBoundingClientRect().height,
          bareHasFacts: Boolean(bare.querySelector('.doke-ad-card__results-facts')),
          cardDisplay: cardStyle.display,
          titleClamp: titleStyle.webkitLineClamp,
          gridColumns: gridStyle.gridTemplateColumns.split(' ').filter(Boolean).length,
          cardWidth: cardBox.width,
          gridWidth: gridBox.width,
          overflow: Math.max(document.body.scrollWidth, document.documentElement.scrollWidth) - innerWidth,
          emptyCopy: document.querySelector('[data-results-empty-text]')?.textContent.replace(/\s+/g, ' ').trim() || '',
        };
      });

      expect(evidence.sellerIndex).toBeGreaterThanOrEqual(0);
      expect(evidence.titleIndex).toBeGreaterThanOrEqual(0);
      expect(evidence.sellerIndex).toBeGreaterThan(evidence.titleIndex);
      expect(evidence.sellerName).toBe('@andrefoto');
      expect(Math.min(...evidence.captionSizes)).toBeGreaterThanOrEqual(12);
      expect(evidence.categoryInBody).toBe(true);
      expect(evidence.favoriteInMedia).toBe(true);
      expect(evidence.actionHeight).toBeGreaterThanOrEqual(44);
      expect(evidence.facts).toEqual(['Responde 35 min', 'Disponível hoje']);
      expect(evidence.bareHasFacts).toBe(false);
      expect(evidence.emptyCopy).toBe('Tente ampliar a categoria ou remover alguns filtros.');
      expect(evidence.overflow).toBeLessThanOrEqual(1);

      if (viewport.width <= 760) {
        expect(evidence.gridColumns).toBe(1);
      }
      if (viewport.name === 'mobile') {
        expect(evidence.cardDisplay).toBe('grid');
        expect(Math.abs(evidence.cardWidth - evidence.gridWidth)).toBeLessThanOrEqual(1);
        expect(evidence.titleClamp).toBe('2');
        expect(evidence.visibleFactCount).toBe(1);
      }
      if (viewport.name.startsWith('tablet-8')) {
        expect(evidence.gridColumns).toBe(2);
      }
      if (viewport.name === 'desktop') {
        expect(evidence.gridColumns).toBeGreaterThanOrEqual(2);
      }
    });

    test('latest-wins has no blocking flicker and empty/fallback remain distinct', async ({ page }) => {
      test.setTimeout(90_000);
      await boot(page);
      const initial = await seed(page);
      expect(initial.applied).toBe(true);
      expect(initial.usersVisible).toBe(true);
      expect(initial.workersVisible).toBe(false);

      const result = await page.evaluate(async () => {
        const h = window.__uxResults;
        document.querySelector('[data-results-search-input]').focus();
        await new Promise(requestAnimationFrame);
        const focusBefore = h.read().active;
        const frames = [];
        const capture = () => frames.push(h.read());

        // Same-intent revalidation preserves accepted cards and focus.
        const oldTicket = h.installation.begin({
          mode: 'services',
          operation: 'initial',
          query: 'limpeza',
          authority: 'fixture_catalog',
          coverage: 'current_environment',
        });
        capture();
        await new Promise(requestAnimationFrame);
        capture();
        const sameIntentFrames = frames.splice(0);
        const currentTicket = h.installation.begin({
          mode: 'services',
          operation: 'initial',
          query: 'pintura',
          authority: 'fixture_catalog',
          coverage: 'current_environment',
        });
        capture();
        for (let index = 0; index < 3; index += 1) {
          await new Promise(requestAnimationFrame);
          capture();
        }

        const stale = h.installation.commit(oldTicket, {
          applied: true,
          state: 'ready',
          count: 99,
        });
        capture();
        h.cards(['pintura-1']);
        const accepted = h.installation.commit(currentTicket, {
          applied: true,
          state: 'ready',
          query: 'pintura',
          count: 1,
          hasNext: false,
          authority: 'fixture_catalog',
          coverage: 'current_environment',
        });

        h.grid.textContent = '';
        const emptyTicket = h.installation.begin({
          mode: 'services',
          operation: 'initial',
          query: 'sem resultado',
        });
        h.installation.commit(emptyTicket, {
          applied: true,
          state: 'empty',
          query: 'sem resultado',
          count: 0,
        });
        const empty = h.read();

        h.cards(['fallback-1', 'fallback-2']);
        const fallbackTicket = h.installation.begin({
          mode: 'services',
          operation: 'initial',
          query: 'inexistente',
        });
        h.installation.commit(fallbackTicket, {
          applied: true,
          state: 'fallback',
          query: 'inexistente',
          count: 2,
          authority: 'fixture_catalog',
          coverage: 'current_environment',
        });

        return {
          frames,
          sameIntentFrames,
          staleApplied: stale?.applied === true,
          staleReason: stale?.reason,
          acceptedApplied: accepted?.applied === true,
          focusBefore,
          empty,
          fallback: h.read(),
        };
      });

      expect(result.staleApplied).toBe(false);
      expect(result.staleReason).toBe('generation-mismatch');
      expect(result.acceptedApplied).toBe(true);
      expect(result.sameIntentFrames.every((frame) => (
        !frame.gridHidden
        && frame.loadingHidden
        && frame.gridCount === 2
        && frame.active === result.focusBefore
      ))).toBe(true);
      // A changed query must not display previously accepted, unrelated cards.
      expect(result.frames.every((frame) => (
        frame.gridHidden && !frame.loadingHidden && frame.active === result.focusBefore
      ))).toBe(true);
      expect(result.empty.state).toBe('empty');
      expect(result.empty.emptyHidden).toBe(false);
      expect(result.empty.title).toBe('Nenhum resultado encontrado');
      expect(result.fallback.state).toBe('fallback');
      expect(result.fallback.emptyHidden).toBe(true);
      expect(result.fallback.gridCount).toBe(2);
      expect(result.fallback.title).toBe('Outros anúncios');
      expect(result.fallback.overflow).toBeLessThanOrEqual(1);
    });
  });
}


test.describe('PD-RESULTS-001 canonical mobile shell integration', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('Search opens below the topbar and delegates submit to the existing Results search controller', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/resultados.html?q=fotografia&type=services');

    const shell = page.locator('.doke-mobile-shell');
    const topbar = shell.locator('.doke-mobile-shell__topbar');
    const trigger = shell.locator('[data-shell-search-trigger]');
    const inlineSearch = shell.locator('[data-shell-inline-search][data-shell-inline-search-mode="results"]');
    const inlineInput = inlineSearch.locator('input');
    const pageSearch = page.locator('[data-results-search-input]').first();

    await expect(shell).toBeVisible();
    await expect(page.locator('.results-searchbar .doke-results-search__form')).toBeHidden();
    await expect(inlineSearch).toBeHidden();

    await trigger.click();
    await expect(inlineSearch).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(inlineInput).toBeFocused();
    await expect(inlineInput).toHaveValue('fotografia');

    const topbarBox = await topbar.boundingBox();
    const searchBox = await inlineSearch.boundingBox();
    expect(topbarBox).not.toBeNull();
    expect(searchBox).not.toBeNull();
    expect(searchBox.y).toBeGreaterThanOrEqual(topbarBox.y + topbarBox.height);
    expect(Math.abs(searchBox.width - topbarBox.width)).toBeLessThanOrEqual(1);

    await inlineInput.fill('pintura residencial');
    await inlineInput.press('Enter');
    await expect(pageSearch).toHaveValue('pintura residencial');
    await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('pintura residencial');
    await expect.poll(() => new URL(page.url()).searchParams.get('type')).toBe('services');

    await inlineInput.press('Escape');
    await expect(inlineSearch).toBeHidden();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();

    const overflow = await page.evaluate(() => (
      Math.max(document.body.scrollWidth, document.documentElement.scrollWidth) - window.innerWidth
    ));
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('Filters delegates to the existing Resultados filter presentation', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/resultados.html?q=fotografia&type=services');

    const shellFilter = page.locator('.doke-mobile-shell [data-shell-filter]');
    const pageFilterTrigger = page.locator('[data-results-filters-open]').first();
    const backdrop = page.locator('[data-results-filters-backdrop]');

    await expect(shellFilter).toBeVisible();
    await expect(pageFilterTrigger).toHaveAttribute('aria-expanded', 'false');
    await shellFilter.click();
    await expect(pageFilterTrigger).toHaveAttribute('aria-expanded', 'true');
    await expect(backdrop).toBeVisible();
    await expect(page.locator('body')).toHaveClass(/results-filters-open/);
    await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('fotografia');
    await expect.poll(() => new URL(page.url()).searchParams.get('type')).toBe('services');
  });
});

test('pagination preserves focus, rollback and retry', async ({ page }) => {
  test.setTimeout(90_000);
  await boot(page);
  await seed(page);

  const pagination = await page.evaluate(async () => {
    const h = window.__uxResults;
    const loadMore = document.querySelector('[data-results-load-more]');
    loadMore.focus();

    const rollbackTicket = h.installation.begin({
      mode: 'services',
      operation: 'pagination',
      query: 'limpeza',
      authority: 'fixture_catalog',
      coverage: 'current_environment',
    });
    const during = h.read();
    await new Promise(requestAnimationFrame);
    const afterFrame = h.read();
    h.installation.cancel(rollbackTicket, 'pagination-failed');
    const restored = h.read();

    const appendTicket = h.installation.begin({
      mode: 'services',
      operation: 'pagination',
      query: 'limpeza',
      authority: 'fixture_catalog',
      coverage: 'current_environment',
    });
    const card = document.createElement('article');
    card.textContent = 'accepted-3';
    h.grid.appendChild(card);
    const appended = h.installation.commit(appendTicket, {
      applied: true,
      state: 'ready',
      query: 'limpeza',
      count: 3,
      hasNext: false,
      authority: 'fixture_catalog',
      coverage: 'current_environment',
    });

    return {
      during,
      afterFrame,
      restored,
      appended: appended?.applied === true,
      final: h.read(),
    };
  });

  for (const state of [pagination.during, pagination.afterFrame]) {
    expect(state.state).toBe('paginating');
    expect(state.gridHidden).toBe(false);
    expect(state.loadingHidden).toBe(true);
    expect(state.gridCount).toBe(2);
    expect(state.loadMoreDisabled).toBe(false);
    expect(state.loadMoreAriaDisabled).toBe('true');
    expect(state.loadMoreText).toBe('Carregando mais...');
    expect(state.active).toBe('load-more');
  }
  expect(pagination.restored.state).toBe('ready');
  expect(pagination.restored.count).toBe('2');
  expect(pagination.restored.loadMoreHidden).toBe(false);
  expect(pagination.appended).toBe(true);
  expect(pagination.final.count).toBe('3');
  expect(pagination.final.gridCount).toBe(3);
  expect(pagination.final.loadMoreHidden).toBe(true);

  await page.evaluate(() => {
    window.__retryCalls = 0;
    window.Doke.searchResultsServerSurface = {
      retry() {
        window.__retryCalls += 1;
        document.dispatchEvent(new CustomEvent('doke:search-server-page-rendered'));
        return Promise.resolve([]);
      },
    };
    document.dispatchEvent(new CustomEvent('doke:search-server-error', {
      detail: { retryAvailable: true },
    }));
  });

  const retry = page.locator('[data-search-retry]');
  await expect(retry).toBeVisible();
  await retry.focus();
  await expect(retry).toBeFocused();
  await retry.click();
  await expect.poll(() => page.evaluate(() => window.__retryCalls)).toBe(1);
  await expect(retry).toBeHidden();

  const error = await page.evaluate(() => {
    const h = window.__uxResults;
    const ticket = h.installation.begin({
      mode: 'services',
      operation: 'retry',
      query: 'limpeza',
    });
    const receipt = h.installation.fail(ticket, {
      query: 'limpeza',
      retryAvailable: true,
      errorCode: 'DOKE_SEARCH_FAILED',
      authority: 'fixture_catalog',
      coverage: 'current_environment',
    });
    return { applied: receipt?.applied === true, state: h.read() };
  });
  expect(error.applied).toBe(true);
  expect(error.state.state).toBe('error');
  expect(error.state.title).toBe('Busca indisponível');
  expect(error.state.errorHidden).toBe(false);
});
