const { test, expect } = require('@playwright/test');

const viewports = [
  { name: 'desktop', width: 1366, height: 768, isMobile: false, hasTouch: false },
  { name: 'tablet-820', width: 820, height: 1180, isMobile: false, hasTouch: true },
  { name: 'tablet-810', width: 810, height: 1080, isMobile: false, hasTouch: true },
  { name: 'tablet-608', width: 608, height: 926, isMobile: false, hasTouch: true },
  { name: 'mobile', width: 390, height: 844, isMobile: true, hasTouch: true },
];

function fixtureFor(role) {
  const user = role === 'professional'
    ? { id: 'professional_pd_orders', role: 'professional', name: 'Profissional Teste' }
    : { id: 'client_pd_orders', role: 'client', name: 'Cliente Teste' };

  const counterpart = role === 'professional'
    ? { professionalId: user.id, clientId: 'client_counterpart', clientName: 'Cliente Exemplo' }
    : { clientId: user.id, professionalId: 'professional_counterpart', providerName: 'Profissional Exemplo' };

  return {
    user,
    orders: [
      {
        id: `pd_orders_${role}_pending`,
        ...counterpart,
        serviceId: 'service_pd_orders',
        serviceTitle: 'Pintura residencial',
        status: 'pending',
        createdAt: '2026-10-01T12:00:00.000Z',
      },
      {
        id: `pd_orders_${role}_completed`,
        ...counterpart,
        serviceId: 'service_pd_orders_done',
        serviceTitle: 'Reparo residencial',
        status: 'completed',
        createdAt: '2026-09-20T12:00:00.000Z',
        completedAt: '2026-09-22T12:00:00.000Z',
      },
    ],
  };
}

async function bootOrders(page, role, { withCancelled = false } = {}) {
  const fixture = fixtureFor(role);
  if (withCancelled) {
    const [pending] = fixture.orders;
    if (role === 'client') pending.status = 'quoted';
    fixture.orders.push({
      ...pending,
      id: `pd_orders_${role}_cancelled`,
      serviceTitle: 'Instalação cancelada',
      status: 'cancelled',
      cancelledAt: '2026-10-02T12:00:00.000Z',
    });
  }
  await page.addInitScript(({ user, orders }) => {
    localStorage.setItem('doke.auth.session.v1', JSON.stringify({ user }));
    localStorage.setItem('doke.orders.local.v1', JSON.stringify(orders));
    localStorage.setItem('doke.orders', JSON.stringify(orders));
  }, fixture);

  await page.goto('/pedidos.html');
  await expect.poll(() => page.evaluate(() => document.body.dataset.ordersAudience || '')).toBe(role);
  await expect.poll(() => page.locator('.orders-list .order-card:not([hidden])').count()).toBeGreaterThan(0);
  await expect(page.locator('[data-orders-hydration-ready="summary"]')).toBeVisible();

  await page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  }));
}

async function readState(page) {
  return page.evaluate(() => {
    const summary = document.querySelector('[data-orders-hydration-ready="summary"]');
    const list = document.querySelector('[data-pd-orders-primary-region="orders"]');
    const isBefore = (a, b) => Boolean(
      a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    );
    const visible = (node) => Boolean(node)
      && !node.hidden
      && getComputedStyle(node).display !== 'none'
      && getComputedStyle(node).visibility !== 'hidden';

    const quickFilters = [...document.querySelectorAll('[data-orders-quick-filters] [data-filter]')]
      .filter(visible)
      .map((button) => button.querySelector('span')?.textContent?.trim() || '');

    return {
      contract: document.body.dataset.pdOrdersContract || '',
      audience: document.body.dataset.ordersAudience || '',
      semanticOrder: {
        summaryBeforeList: isBefore(summary, list),
      },
      plannerVisible: visible(document.querySelector('.orders-planner:not(.orders-planner--skeleton)')),
      agendaVisible: [...document.querySelectorAll('[data-orders-agenda-toggle]')].some(visible),
      orderCount: document.querySelectorAll('.orders-list .order-card:not([hidden])').length,
      nextActionCount: document.querySelectorAll(
        '.orders-list .order-card:not([hidden]) .order-card__next-action'
      ).length,
      quickFilters,
      overflow: Math.max(document.body.scrollWidth, document.documentElement.scrollWidth) - innerWidth,
      bodyText: document.body.innerText,
    };
  });
}

for (const viewport of viewports) {
  for (const role of ['client', 'professional']) {
    test.describe(`PD-ORDERS-001 ${role} ${viewport.name}`, () => {
      test.use({
        viewport: { width: viewport.width, height: viewport.height },
        isMobile: viewport.isMobile,
        hasTouch: viewport.hasTouch,
      });

      test('keeps order decisions ahead of planning depth with correct role authority', async ({ page }) => {
        test.setTimeout(60_000);
        await bootOrders(page, role);
        const state = await readState(page);

        expect(state.contract).toBe('decision-v1');
        expect(state.audience).toBe(role);
        expect(state.semanticOrder).toEqual({
          summaryBeforeList: true,
        });
        expect(state.orderCount).toBeGreaterThan(0);
        expect(state.nextActionCount).toBeGreaterThan(0);
        expect(state.overflow).toBeLessThanOrEqual(1);

        expect(state.quickFilters).toEqual(['Todos', 'Aguardando você', 'Concluídos']);
        await expect(page.locator('[data-orders-quick-filters] [data-filter="cancelled"]')).toBeHidden();
        expect(state.plannerVisible).toBe(false);
        expect(state.agendaVisible).toBe(false);
      });

      test('only shows Cancelados when applicable and filters without losing keyboard focus', async ({ page }) => {
        await bootOrders(page, role, { withCancelled: true });
        const filters = page.locator('[data-orders-quick-filters]');
        const visibleCards = page.locator('.orders-list .order-card:not([hidden])');
        const cancelled = filters.locator('[data-filter="cancelled"]');
        await expect(cancelled).toBeVisible();
        await expect(cancelled).toBeEnabled();
        await expect(visibleCards).toHaveCount(3);

        await cancelled.focus();
        await page.keyboard.press('Enter');
        await expect(cancelled).toBeFocused();
        await expect(cancelled).toHaveAttribute('aria-pressed', 'true');
        await expect(visibleCards).toHaveCount(1);
        await expect(visibleCards).toHaveAttribute('data-status', 'cancelled');

        await filters.locator('[data-filter="completed"]').click();
        await expect(cancelled).toHaveAttribute('aria-pressed', 'false');
        await expect(visibleCards).toHaveCount(1);
        await expect(visibleCards).toHaveAttribute('data-status', 'completed');

        await filters.locator('[data-filter="action"]').click();
        await expect(visibleCards).toHaveCount(1);
        await expect(visibleCards).toHaveAttribute('data-needs-you', 'true');
        await expect(visibleCards).toHaveAttribute('data-status', role === 'client' ? 'quoted' : 'pending');

        await filters.locator('[data-filter="all"]').click();
        await expect(visibleCards).toHaveCount(3);
        await expect(filters.locator('[aria-pressed="true"]')).toHaveAttribute('data-filter', 'all');
      });
    });
  }
}

test.describe('PD-ORDERS-001 evidence integrity', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('does not fabricate optional financial or schedule evidence', async ({ page }) => {
    const user = { id: 'client_pd_orders_sparse', role: 'client', name: 'Cliente Teste' };
    const orders = [{
      id: 'pd_orders_sparse',
      clientId: user.id,
      professionalId: 'professional_sparse',
      providerName: 'Profissional Exemplo',
      serviceId: 'service_sparse',
      serviceTitle: 'Serviço residencial',
      status: 'pending',
      createdAt: '2026-10-01T12:00:00.000Z',
    }];

    await page.addInitScript(({ user, orders }) => {
      localStorage.setItem('doke.auth.session.v1', JSON.stringify({ user }));
      localStorage.setItem('doke.orders.local.v1', JSON.stringify(orders));
      localStorage.setItem('doke.orders', JSON.stringify(orders));
    }, { user, orders });

    await page.goto('/pedidos.html');
    await expect.poll(() => page.evaluate(() => document.body.dataset.ordersAudience || '')).toBe('client');
    await expect.poll(() => page.locator('.orders-list .order-card:not([hidden])').count()).toBe(1);

    const cardText = await page.locator('.orders-list .order-card:not([hidden])').first().innerText();
    expect(cardText).not.toMatch(/R\$\s*(?:undefined|NaN|null)/i);
    expect(cardText).not.toMatch(/Invalid Date|undefined|null/i);
    expect(await page.locator('[data-orders-hydration-ready="planner"]').isVisible()).toBe(false);
    expect(await page.locator('[data-orders-hydration-ready="insights"]').isVisible()).toBe(false);

    const overflow = await page.evaluate(() => (
      Math.max(document.body.scrollWidth, document.documentElement.scrollWidth) - innerWidth
    ));
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
