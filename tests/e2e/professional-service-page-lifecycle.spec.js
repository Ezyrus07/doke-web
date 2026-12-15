const { test, expect } = require('@playwright/test');

const ACCESS_SERVICE_URL = '**/assets/js/services/professional-access-service.js*';
const SERVICE_IMAGE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

function accessServiceStub(scenario) {
  const serialized = JSON.stringify(scenario);
  return `
    (() => {
      const scenario = ${serialized};
      const Doke = window.Doke || (window.Doke = {});
      Doke.services = Doke.services || {};
      if (scenario.captureRedirect) {
        Doke.navigation = Doke.navigation || {};
        Doke.navigation.go = (target) => {
          sessionStorage.setItem('doke.test.announce.redirect', String(target || ''));
          return Promise.resolve(true);
        };
      }
      const redirectFor = (result) => {
        if (result?.reason === 'auth_required') {
          return 'auth/login.html?return=' + encodeURIComponent('anunciar-servico.html');
        }
        if (['professional_verification_required', 'professional_verification_pending', 'professional_verification_rejected'].includes(result?.reason)) {
          return 'verificacao-profissional.html';
        }
        return 'meu-perfil.html';
      };
      Doke.services.professionalAccess = Object.freeze({
        ACTIONS: Object.freeze({ PUBLISH_SERVICE: 'publish_service' }),
        can() {
          window.__professionalServiceGuardCalls = (window.__professionalServiceGuardCalls || 0) + 1;
          if (scenario.kind === 'repository-error' && window.__professionalServiceGuardCalls === 1) {
            return Promise.reject(new Error('repository unavailable'));
          }
          if (scenario.kind === 'never') {
            return new Promise(() => {});
          }
          const result = scenario.result || { allowed: true, reason: 'allowed' };
          if (scenario.delay) {
            return new Promise((resolve) => window.setTimeout(() => resolve(result), scenario.delay));
          }
          return Promise.resolve(result);
        },
        redirectFor
      });
    })();
  `;
}

const professional = {
  id: 'qa-announcement-professional',
  name: 'Profissional QA',
  email: 'qa.announcement@example.test',
  accountStatus: 'active',
  role: 'professional',
  type: 'professional'
};

async function useLocalSession(page, user) {
  await page.addInitScript((actor) => {
    localStorage.setItem('doke.dataProvider', 'mock');
    if (actor) {
      localStorage.setItem('doke.auth.session.v1', JSON.stringify({
        provider: 'mock',
        sessionStatus: 'active',
        user: actor
      }));
    }
  }, user);
}

async function installReviewAuthorities(page) {
  for (const [script, repository, record] of [
    ['professional-profiles-repository', 'professionalProfiles', { id: 'qa-professional-profile', status: 'active' }],
    ['professional-identity-verifications-repository', 'professionalIdentityVerifications', { status: 'verified' }]
  ]) {
    await page.route(`**/assets/js/repositories/${script}.js*`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: (await response.text()) + `
          ;(() => {
            const repositories = window.Doke.repositories;
            repositories[${JSON.stringify(repository)}] = {
              ...repositories[${JSON.stringify(repository)}],
              getByUserId: async (id) => id === ${JSON.stringify(professional.id)} ? ${JSON.stringify(record)} : null
            };
          })();
        `
      });
    });
  }

  await page.route('**/assets/js/repositories/services-repository.js*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()) + `
        ;(() => {
          const repositories = window.Doke.repositories;
          const services = repositories.services;
          window.__reviewSaves = 0;
          repositories.services = {
            ...services,
            save: async (...args) => {
              const attempt = ++window.__reviewSaves;
              await new Promise((resolve) => { window.__finishReviewSave = resolve; });
              if (attempt === 1) throw new Error('Falha simulada na fila de análise.');
              return services.save(...args);
            }
          };
        })();
      `
    });
  });
}

async function installScenario(page, scenario) {
  const role = scenario.result?.role || 'professional';
  await useLocalSession(page, { ...professional, role, type: role });
  await page.addInitScript(() => {
    document.addEventListener('doke:page-hydration-state', (event) => {
      if (event.detail?.page !== 'anunciar-servico') return;
      sessionStorage.setItem('doke.test.announce.lifecycle', String(event.detail.state || ''));
    });
    document.addEventListener('DOMContentLoaded', () => {
      const recordForbiddenReveal = () => {
        const ready = [...document.querySelectorAll('[data-post-service-guard-ready]')];
        if (ready.some((node) => !node.hidden)) {
          sessionStorage.setItem('doke.test.announce.forbiddenReveal', 'true');
        }
      };
      recordForbiddenReveal();
      new MutationObserver(recordForbiddenReveal).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['hidden'],
        subtree: true
      });
    }, { once: true });
  });
  await page.route(ACCESS_SERVICE_URL, (route) => route.fulfill({
    status: 200,
    contentType: 'application/javascript; charset=utf-8',
    body: accessServiceStub(scenario)
  }));
}

async function expectErrorTerminal(page) {
  const root = page.locator('[data-post-service-page]');
  await expect(root).toHaveAttribute('data-page-lifecycle-state', 'error', { timeout: 8_000 });
  await expect(root).toHaveAttribute('data-view-state', 'error');
  await expect(root).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('[data-post-service-guard-hydration-skeleton]')).toBeHidden();
  await expect(page.locator('[data-post-service-guard-error]')).toBeVisible();
  await expect(page.locator('[data-post-service-guard-retry]')).toBeVisible();
}

test.describe('professional service page lifecycle', () => {
  test.beforeEach(async ({ page, baseURL }) => {
    const origin = new URL(baseURL).origin;
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      return url.origin === origin ? route.continue() : route.abort();
    });
  });

  test('active verified professional reaches ready with one mounted form', async ({ page }) => {
    await installScenario(page, {
      result: {
        allowed: true,
        reason: 'allowed',
        role: 'professional',
        professionalProfile: { status: 'active' },
        verification: { status: 'verified' }
      }
    });
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto('/anunciar-servico.html', { waitUntil: 'commit' });

    const root = page.locator('[data-post-service-page]');
    await expect(root).toHaveAttribute('data-page-lifecycle-state', 'ready');
    await expect(root).toHaveAttribute('data-view-state', 'ready');
    await expect(root).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('[data-post-service-guard-hydration-skeleton]')).toBeHidden();
    await expect(page.locator('[data-post-service-guard-ready]').first()).not.toHaveAttribute('hidden');
    await expect(page.locator('.post-service-form')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__professionalServiceGuardCalls)).toBe(1);
    expect(pageErrors).toEqual([]);
  });

  test('client is redirected and never sees the protected form', async ({ page }) => {
    await installScenario(page, {
      captureRedirect: true,
      result: { allowed: false, reason: 'professional_role_inactive', role: 'client' }
    });

    await page.goto('/anunciar-servico.html', { waitUntil: 'commit' });
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('doke.test.announce.lifecycle'))).toBe('redirected');
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('doke.test.announce.redirect'))).toBe('meu-perfil.html');
    expect(await page.evaluate(() => sessionStorage.getItem('doke.test.announce.forbiddenReveal'))).not.toBe('true');
  });

  test('pending verification is redirected to the verification page', async ({ page }) => {
    await installScenario(page, {
      captureRedirect: true,
      result: {
        allowed: false,
        reason: 'professional_verification_pending',
        role: 'professional',
        professionalProfile: { status: 'active' },
        verification: { status: 'under_review' }
      }
    });

    await page.goto('/anunciar-servico.html', { waitUntil: 'commit' });
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('doke.test.announce.lifecycle'))).toBe('redirected');
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('doke.test.announce.redirect'))).toBe('verificacao-profissional.html');
    expect(await page.evaluate(() => sessionStorage.getItem('doke.test.announce.forbiddenReveal'))).not.toBe('true');
  });

  test('rejected verification is redirected without revealing the form', async ({ page }) => {
    await installScenario(page, {
      captureRedirect: true,
      result: {
        allowed: false,
        reason: 'professional_verification_rejected',
        role: 'professional',
        professionalProfile: { status: 'active' },
        verification: { status: 'rejected' }
      }
    });

    await page.goto('/anunciar-servico.html', { waitUntil: 'commit' });
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('doke.test.announce.lifecycle'))).toBe('redirected');
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('doke.test.announce.redirect'))).toBe('verificacao-profissional.html');
    expect(await page.evaluate(() => sessionStorage.getItem('doke.test.announce.forbiddenReveal'))).not.toBe('true');
  });

  test('missing session is redirected to login without revealing the form', async ({ page }) => {
    await useLocalSession(page, null);
    await page.addInitScript(() => {
      new MutationObserver(() => {
        if (document.querySelector('[data-post-service-guard-ready]:not([hidden])')) {
          sessionStorage.setItem('doke.test.announce.forbiddenReveal', 'true');
        }
      }).observe(document, { attributes: true, attributeFilter: ['hidden'], subtree: true, childList: true });
    });
    await page.goto('/anunciar-servico.html', { waitUntil: 'commit' });
    await expect(page).toHaveURL((url) => url.pathname === '/auth/login.html'
      && url.searchParams.get('next') === '/anunciar-servico.html');
    expect(await page.evaluate(() => sessionStorage.getItem('doke.test.announce.forbiddenReveal'))).not.toBe('true');
  });

  test('repository rejection reaches a recoverable error terminal state', async ({ page }) => {
    await installScenario(page, { kind: 'repository-error' });
    await page.goto('/anunciar-servico.html', { waitUntil: 'commit' });
    await expectErrorTerminal(page);
    await page.locator('[data-post-service-guard-retry]').click();
    await expect(page.locator('[data-post-service-page]')).toHaveAttribute('data-page-lifecycle-state', 'ready');
    await expect.poll(() => page.evaluate(() => window.__professionalServiceGuardCalls)).toBe(2);
  });

  test('a guard that never resolves times out into a recoverable error', async ({ page }) => {
    await installScenario(page, { kind: 'never' });
    await page.clock.install();
    await page.goto('/anunciar-servico.html', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => page.evaluate(() => window.__professionalServiceGuardCalls)).toBe(1);
    await page.clock.runFor(7200);
    await expectErrorTerminal(page);
  });

  test('duplicate initialization shares one logical guard operation', async ({ page }) => {
    await installScenario(page, {
      delay: 900,
      result: {
        allowed: true,
        reason: 'allowed',
        role: 'professional',
        professionalProfile: { status: 'active' },
        verification: { status: 'verified' }
      }
    });
    await page.goto('/anunciar-servico.html', { waitUntil: 'commit' });
    await page.waitForFunction(() => typeof window.DokeInitPostService === 'function');

    const sharedPromise = await page.evaluate(() => {
      const first = window.DokeInitPostService();
      const second = window.DokeInitPostService();
      return first === second;
    });

    expect(sharedPromise).toBe(true);
    await expect(page.locator('[data-post-service-page]')).toHaveAttribute('data-page-lifecycle-state', 'ready');
    await expect.poll(() => page.evaluate(() => window.__professionalServiceGuardCalls)).toBe(1);
    await expect(page.locator('[data-post-service-guard-hydration-skeleton]')).toBeHidden();
  });

  test('verified professional submits a service with an image for review', async ({ page }, testInfo) => {
    await useLocalSession(page, professional);
    await installReviewAuthorities(page);
    const title = 'Serviço P0 lifecycle';
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto('/anunciar-servico.html');
    await expect(page.locator('[data-post-service-page]')).toHaveAttribute('data-page-lifecycle-state', 'ready');
    await page.locator('[name="adTitle"]').fill(title);
    await page.locator('[name="category"]').selectOption('Pintura');
    await page.locator('[name="specialty"]').fill('Pintura interna');
    await page.locator('[name="shortDescription"]').fill('Serviço criado pelo teste real do lifecycle.');
    await page.locator('[name="fullDescription"]').fill('Pintura residencial com preparação e acabamento.');
    await page.locator('[data-step-next]').click();

    await page.locator('[name="initialPrice"]').fill('180,00');
    await page.locator('[name="billingUnit"]').selectOption({ index: 1 });
    await page.locator('[name="serviceRegion"]').fill('Belo Horizonte e região');
    await page.locator('[name="serviceMode"]').selectOption('Presencial');
    await page.locator('[data-availability-day][value="monday"]').check();
    await page.locator('[data-step-next]').click();

    await page.locator('[name="mainImage"]').setInputFiles({
      name: 'servico-p0.png',
      mimeType: 'image/png',
      buffer: SERVICE_IMAGE
    });
    await page.locator('[name="includedItems"]').fill('Mão de obra e proteção básica.');
    await page.locator('[data-step-next]').click();
    await expect(page.locator('[data-step-panel="4"]')).toBeVisible();

    await page.evaluate(() => {
      window.__createdService = null;
      window.addEventListener('doke:service-review-submitted', (event) => {
        window.__createdService = event.detail?.service || null;
      }, { once: true });
    });
    const next = page.locator('[data-step-next]');
    const dialog = page.locator('dialog[data-submit-state]');
    await next.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading')).toHaveText('Enviando anúncio para análise');
    await expect(dialog.getByRole('heading')).toBeFocused();
    await expect(next).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__reviewSaves)).toBe(1);
    await page.evaluate(() => window.__finishReviewSave());
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Falha simulada na fila de análise.', { exact: true })).toBeFocused();
    await expect(next).toBeEnabled();
    expect(await page.locator('[name="mainImage"]').evaluate((input) => input.files[0]?.name)).toBe('servico-p0.png');
    await next.click();
    await expect.poll(() => page.evaluate(() => window.__reviewSaves)).toBe(2);
    await page.evaluate(() => window.__finishReviewSave());
    await expect(dialog).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__createdService?.title || '')).toBe(title);

    const submitted = await page.evaluate(async () => {
      const service = window.__createdService;
      return window.Doke.services.services.getById(service.id);
    });
    expect(submitted).toMatchObject({ title, ownerId: professional.id, status: 'draft', moderationStatus: 'pending_review' });
    expect(submitted.image).toMatch(/^data:image\/png;base64,/);
    await expect(dialog).toHaveAccessibleName('Anúncio enviado para análise');
    const profile = dialog.getByRole('link', { name: 'Acompanhar no perfil' });
    await expect(profile).toHaveAttribute('href', 'perfil.html?mode=owner&panel=services');
    await expect(profile).toBeFocused();
    const layout = await dialog.evaluate((el) => {
      const surface = el.querySelector('.doke-system-dialog__surface');
      const { width, bottom } = surface.getBoundingClientRect();
      return {
        width,
        bottomGap: innerHeight - bottom,
        overflow: surface.scrollWidth - surface.clientWidth,
        title: getComputedStyle(el.querySelector('h2')).fontSize
      };
    });
    expect(layout.title).toBe('20px');
    expect(layout.overflow).toBe(0);
    expect(layout.width).toBeLessThanOrEqual(420);
    const width = page.viewportSize().width;
    if (width <= 560) expect(layout.bottomGap).toBeLessThanOrEqual(16);
    else expect(layout.width).toBe(420);
    await testInfo.attach('review-layout', { body: JSON.stringify(layout), contentType: 'application/json' });
    const screenshot = testInfo.outputPath('review-dialog.png');
    await page.screenshot({ path: screenshot });
    await testInfo.attach('review-dialog', { path: screenshot, contentType: 'image/png' });
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.getByRole('button', { name: 'Fechar' })).toBeFocused();
    if (width === 608 || width === 820) {
      await dialog.getByRole('button', { name: 'Fechar' }).click();
    } else {
      await page.keyboard.press('Escape');
    }
    await expect(dialog).toBeHidden();
    await expect(next).toBeFocused();
    await expect(next).toBeInViewport();
    expect(pageErrors).toEqual([]);
  });
});
