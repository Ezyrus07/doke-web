#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');

const ROOT = path.resolve(__dirname, '..');
const viewports = [
  { name: 'desktop', width: 1366, height: 768, identityColumns: 2, uploadColumns: 2 },
  { name: 'tablet', width: 820, height: 1180, identityColumns: 2, uploadColumns: 1 },
  { name: 'mobile', width: 390, height: 844, identityColumns: 1, uploadColumns: 1 }
];

function readStylesheet(file, ancestors = new Set()) {
  const absolute = path.resolve(file.split(/[?#]/)[0]);
  if (!absolute.startsWith(ROOT + path.sep) || ancestors.has(absolute)) return '';
  const stack = new Set([...ancestors, absolute]);
  return fs.readFileSync(absolute, 'utf8').replace(
    /@import\s+(?:url\()?['"]?([^'")\s;]+)['"]?\)?\s*([^;]*);/gi,
    (statement, href, media) => {
      if (/^(?:https?:|data:|\/\/)/i.test(href)) return '';
      const imported = readStylesheet(path.resolve(path.dirname(absolute), href), stack);
      return media.trim() ? '@media ' + media.trim() + '{' + imported + '}' : imported;
    }
  );
}

function prepareHtml() {
  const markup = fs.readFileSync(path.join(ROOT, 'verificacao-profissional.html'), 'utf8');
  return markup
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<link\b[^>]*href=["']https?:\/\/[^"']+["'][^>]*>/gi, '')
    .replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi, (tag, href) => {
      return '<style>' + readStylesheet(path.resolve(ROOT, href)) + '</style>';
    });
}

async function loadVerificationPage(page, html) {
  await page.route('**/*', (route) => route.abort());
  await page.setContent(html, { waitUntil: 'domcontentloaded' });
  await page.addScriptTag({ path: path.join(ROOT, 'assets/js/services/professional-identity-verification-service.js') });
  await page.evaluate(() => {
    // The visual fixture starts after the protected-route authorization.
    document.documentElement.dataset.authGuard = 'authorized';
    document.documentElement.dataset.authRouteDecision = 'authorized';
    const { validateStep } = window.Doke.services.professionalIdentityVerification;
    window.Doke.services.professionalIdentityVerification = {
      validateStep,
      async getContext() {
        return {
          user: { id: 'visual-fixture' },
          professionalProfile: { status: 'pending_verification' },
          verification: {
            status: 'not_started',
            currentStep: 1,
            payload: {
              verificationType: 'individual',
              legalName: 'Pessoa de Teste',
              taxId: '12345678901',
              birthDate: '1990-01-01',
              postalCode: '40000000',
              street: 'Rua de Teste',
              number: '10',
              city: 'Salvador',
              state: 'BA'
            }
          }
        };
      },
      async saveDraft(draft) { return { ...draft, status: 'not_started' }; }
    };
  });
  for (const relativePath of [
    'assets/js/core/document-preloader.js',
    'assets/js/core/page-hydration.js',
    'assets/js/components/forms/form-guided-progress.js',
    'assets/js/pages/verificacao-profissional.js'
  ]) {
    await page.addScriptTag({ path: path.join(ROOT, relativePath) });
  }
  const feedback = page.locator('[data-professional-verification-feedback]');
  if (await feedback.isVisible()) throw new Error(await feedback.textContent());
}

async function inspect(page, step, columns, viewport) {
  const panel = page.locator(`[data-verification-step-panel="${step}"]`);
  await panel.waitFor({ state: 'visible', timeout: 5000 });
  const actual = await panel.evaluate((element) => {
    const visible = (node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible';
    const layout = element.closest('[data-professional-verification-form-layout]');
    const form = element.closest('.professional-verification-form-card');
    const grid = element.querySelector('.professional-verification-grid, .professional-verification-upload-grid');
    const progress = form.querySelector('[data-guided-progress]');
    return {
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      visiblePanels: document.querySelectorAll('[data-verification-step-panel]:not([hidden])').length,
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length,
      cardFillsLayout: Math.abs(layout.getBoundingClientRect().width - form.getBoundingClientRect().width) <= 2,
      progress: progress.value,
      maxProgress: progress.max,
      hiddenElementVisible: [...document.querySelectorAll('[hidden]')].some(visible)
    };
  });
  const name = `${viewport.name} etapa ${step}`;
  assert(actual.overflowX <= 1, `${name}: horizontal overflow ${actual.overflowX}px`);
  assert.equal(actual.visiblePanels, 1, `${name}: only the active step should be visible`);
  assert.equal(actual.columns, columns, `${name}: active step grid columns`);
  assert(actual.cardFillsLayout, `${name}: the form should fill the guided layout`);
  assert.equal(actual.progress, step, `${name}: progress must follow the current step`);
  assert.equal(actual.maxProgress, 3, `${name}: progress should describe all steps`);
  assert(!actual.hiddenElementVisible, `${name}: a hidden element is visible`);
}

async function main() {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const html = prepareHtml();
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
  try {
    for (const viewport of viewports) {
      const page = await browser.newPage({
        viewport: { width: viewport.width, height: viewport.height },
        serviceWorkers: 'block'
      });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error));
      try {
        await loadVerificationPage(page, html);
        await inspect(page, 1, viewport.identityColumns, viewport);
        await page.locator('[data-verification-next]').click();
        await inspect(page, 2, viewport.uploadColumns, viewport);
        assert.deepEqual(errors, [], `${viewport.name}: unexpected page errors`);
      } catch (error) {
        if (errors.length) throw new AggregateError(errors, error.message);
        throw error;
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  console.log('[professional-identity-verification-visual] ok');
  console.log('- etapas de identidade e documentos em desktop, tablet e mobile');
}

main().catch((error) => {
  console.error('[professional-identity-verification-visual] failed');
  console.error(error);
  process.exitCode = 1;
});
