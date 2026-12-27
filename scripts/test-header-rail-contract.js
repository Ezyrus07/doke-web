#!/usr/bin/env node
/*
 * Runtime guard for Doke header/content rail alignment.
 * Responsibility: detect regressions where a visible shared app header no
 * longer starts and ends on the same horizontal rail as the page workspace.
 */
const fs = require('fs');
const http = require('node:http');
const path = require('path');
const { chromium } = require('@playwright/test');
const { loadHtmlWithLocalCss } = require('./lib/responsive-html-loader');

const rootDir = path.resolve(__dirname, '..');
const reportsDir = path.join(rootDir, 'reports');
const outJson = path.join(reportsDir, 'header-rail-contract-report.json');
const outMd = path.join(reportsDir, 'header-rail-contract-report.md');
const TOLERANCE_PX = 2;

const viewports = [
  { name: 'mobile-390x844', width: 390, height: 844 },
  { name: 'tablet-810x1080', width: 810, height: 1080 },
  { name: 'tablet-820x1180', width: 820, height: 1180 },
  { name: 'tablet-1180x820', width: 1180, height: 820 },
  { name: 'desktop-1366x768', width: 1366, height: 768 },
  { name: 'desktop-1760x900', width: 1760, height: 900 },
];

const pages = [
  'inicio.html',
  'resultados.html',
  'perfil.html',
  'pedidos.html',
  'mensagens.html',
  'notificacoes.html',
  'comunidade.html',
  'detalhe-anuncio.html',
  'ajuda.html',
  'carteira.html',
  'configuracoes.html',
  'novidades.html',
  'anunciar-servico.html',
  'tornar-profissional.html',
  'verificacao-profissional.html',
  'pagamento-profissional.html',
];

const readySelectors = {
  'perfil.html': '[data-profile-hydration-ready]',
  'mensagens.html': '[data-messages-hydration-ready]:visible'
};

const contentSelectors = {
  'inicio.html': ['.shell-home__workspace', '.page__content-inner'],
  'resultados.html': ['.search-results-workspace', '.page__content-inner'],
  'perfil.html': ['.profile-shell-content', '.page__content-inner'],
  'pedidos.html': ['.orders-shell-content', '.page__content-inner'],
  'mensagens.html': ['.messages-app', '.messages-shell-content', '.page__content-inner'],
  'notificacoes.html': ['.orders-shell-content', '.notifications-page-shell', '.page__content-inner'],
  'comunidade.html': ['.communities-v2-shell', '.orders-shell-content', '.page__content-inner'],
  'detalhe-anuncio.html': ['.ad-detail-shell', '.page__content-inner'],
  'ajuda.html': ['.page__content-inner', '.app-shell-page__workspace'],
  'carteira.html': ['.wallet-shell-content', '.page__content-inner'],
  'configuracoes.html': ['.settings-layout', '.doke-page-shell', '.settings-main'],
  'novidades.html': ['.page__content-inner', '.shell-home__workspace'],
  'anunciar-servico.html': ['.post-service-layout', '.page__content-inner'],
  'tornar-profissional.html': ['.become-pro-layout', '.doke-page-shell', '.page__content-inner'],
  'verificacao-profissional.html': ['.professional-verification-layout', '.doke-page-shell', '.page__content-inner'],
  'pagamento-profissional.html': ['.payment-layout', '.doke-page-shell', '.page__content-inner'],
};


// Render production markup/CSS in the authorized geometry scenario. Hydration
// owns the loading/ready visibility changes below. Account and data validation
// belong to the authenticated journeys.
const inlinePages = new Map();
const railMime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

let serverReady;

function getRailOrigin() {
  if (serverReady) return serverReady;
  serverReady = new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      const url = new URL(request.url, 'http://127.0.0.1');
      const file = path.resolve(rootDir, '.' + decodeURIComponent(url.pathname));
      if (path.relative(rootDir, file).startsWith('..') || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        response.writeHead(404).end();
        return;
      }
      const ext = path.extname(file);
      response.setHeader('Content-Type', railMime[ext] || 'application/octet-stream');
      if (ext === '.html') {
        const html = fs.readFileSync(file, 'utf8')
          .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
        response.end(html);
      } else {
        fs.createReadStream(file).pipe(response);
      }
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.unref();
      resolve('http://127.0.0.1:' + server.address().port);
    });
  });
  return serverReady;
}

async function createRailContext(browser, viewport, { liveStylesheets = false } = {}) {
  const origin = liveStylesheets ? await getRailOrigin() : null;
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: 'block' });
  await context.route((url) => url.origin !== origin, (route) => route.abort());
  return context;
}

async function openRailPage(page, pageFile, readySelector, { liveStylesheets = false } = {}) {
  if (liveStylesheets) {
    const origin = await getRailOrigin();
    await page.goto(origin + '/' + pageFile, { waitUntil: 'load' });
  } else {
    if (!inlinePages.has(pageFile)) {
      const html = loadHtmlWithLocalCss(pageFile, rootDir, { modeLabel: 'header rail contract' })
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
      inlinePages.set(pageFile, html);
    }
    await page.setContent(inlinePages.get(pageFile), { waitUntil: 'domcontentloaded' });
  }
  await page.addScriptTag({ path: path.join(rootDir, 'assets/js/core/page-hydration.js') });
  await page.evaluate((pageFile) => {
    const { documentElement } = document;
    documentElement.dataset.authGuard = 'authorized';
    documentElement.dataset.authRouteDecision = 'authorized';
    const preloader = document.querySelector('[data-doke-document-preloader]');
    if (preloader) preloader.hidden = true;
    if (document.body.dataset.page === 'configuracoes') {
      document.body.dataset.settingsAccountReady = 'true';
      document.body.classList.toggle('settings-narrow-menu-mode', innerWidth <= 1180);
      document.body.classList.toggle('settings-mobile-menu-mode', innerWidth <= 760);
      document.querySelector('[data-settings-nav]').hidden = false;
    }

    const contract = window.DokePageHydration.getRouteSkeletonContract('http://doke-fixture.test/' + pageFile);
    const root = contract && document.querySelector(contract.boundary);
    if (!root) return;
    const hydration = window.DokePageHydration.create({
      root,
      skeletonSelectors: contract.skeleton,
      pendingSelectors: contract.pending,
      readySelectors: contract.ready,
      skeletonMode: 'never',
    });
    hydration.start();
    hydration.ready({ hasItems: true });
  }, pageFile);

  try {
    await page.locator('.app-shell').first().waitFor({ state: 'visible', timeout: 4_000 });
    if (readySelector) {
      await page.locator(readySelector).first().waitFor({ state: 'visible', timeout: 4_000 });
    }
  } catch (error) {
    throw new Error(pageFile + ' ' + JSON.stringify(page.viewportSize()) + ': ' + error.message, { cause: error });
  }
}

function round(value) {
  return Math.round(Number(value) * 100) / 100;
}

async function measure(page, pageFile) {
  return page.evaluate(({ pageFile, contentSelectors }) => {
    const isVisible = (element) => {
      if (!element) return false;
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
    };
    const toRect = (element) => {
      const rect = element.getBoundingClientRect();
      return {
        left: Math.round(rect.left * 100) / 100,
        right: Math.round(rect.right * 100) / 100,
        width: Math.round(rect.width * 100) / 100,
      };
    };
    const findContent = () => {
      const selectors = contentSelectors[pageFile] || ['.page__content-inner', '.app-shell-page__workspace'];
      for (const selector of selectors) {
        const found = Array.from(document.querySelectorAll(selector)).find(isVisible);
        if (found) return { element: found, selector };
      }
      return { element: null, selector: selectors.join(', ') };
    };
    const rootStyle = getComputedStyle(document.documentElement);
    const sidebar = document.querySelector('.sidebar, [data-shell-sidebar]');
    const header = document.querySelector('.app-header__inner') || document.querySelector('.app-header');
    const content = findContent();
    const scrollWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
    return {
      bodyPage: document.body.dataset.page || null,
      headerSelector: header ? '.app-header__inner' : null,
      headerVisible: isVisible(header),
      header: isVisible(header) ? toRect(header) : null,
      contentSelector: content.selector,
      contentVisible: isVisible(content.element),
      content: isVisible(content.element) ? toRect(content.element) : null,
      sidebar: isVisible(sidebar) ? toRect(sidebar) : null,
      tokens: {
        sharedPageWidth: rootStyle.getPropertyValue('--doke-shared-page-width').trim(),
        desktopPageAvailable: rootStyle.getPropertyValue('--doke-desktop-page-available').trim(),
        currentPageRail: rootStyle.getPropertyValue('--doke-current-page-rail').trim(),
        desktopPageMax: rootStyle.getPropertyValue('--doke-desktop-page-max').trim(),
        headerRail: rootStyle.getPropertyValue('--doke-header-rail').trim(),
        sidebarWidth: rootStyle.getPropertyValue('--doke-sidebar-width').trim()
          || rootStyle.getPropertyValue('--doke-app-sidebar-width').trim(),
      },
      overflow: {
        viewportWidth: window.innerWidth,
        clientWidth: document.documentElement.clientWidth,
        scrollWidth,
        difference: Math.round((scrollWidth - window.innerWidth) * 100) / 100,
      },
    };
  }, { pageFile, contentSelectors });
}

function compare(pageFile, viewport, measurement) {
  const failures = [];
  if (!measurement.headerVisible) return failures;
  if (!measurement.contentVisible) {
    failures.push({ page: pageFile, viewport: viewport.name, property: 'content', expected: 'visible content rail', actual: 'not found', difference: null });
    return failures;
  }
  const checks = [
    ['left', measurement.content.left, measurement.header.left],
    ['right', measurement.content.right, measurement.header.right],
    ['width', measurement.content.width, measurement.header.width],
  ];
  for (const [property, expected, actual] of checks) {
    const difference = round(actual - expected);
    if (Math.abs(difference) > TOLERANCE_PX) {
      failures.push({
        page: pageFile,
        viewport: viewport.name,
        property,
        expected,
        actual,
        difference,
        headerSelector: measurement.headerSelector,
        contentSelector: measurement.contentSelector,
      });
    }
  }
  return failures;
}

function writeReport(report) {
  fs.mkdirSync(reportsDir, { recursive: true });
  fs.writeFileSync(outJson, `${JSON.stringify(report, null, 2)}\n`);
  const md = [
    '# Header rail contract report',
    '',
    `Generated at: ${report.generatedAt}`,
    `Status: **${report.status}**`,
    `Tolerance: ${TOLERANCE_PX}px`,
    '',
    '## Failures',
    '',
    report.failures.length ? '| page | viewport | property | expected | actual | diff | content selector |\n|---|---|---|---:|---:|---:|---|' : 'No failures.',
    ...report.failures.map((failure) => `| ${failure.page} | ${failure.viewport} | ${failure.property} | ${failure.expected} | ${failure.actual} | ${failure.difference} | ${failure.contentSelector || ''} |`),
  ];
  fs.writeFileSync(outMd, `${md.join('\n')}\n`);
}

async function main() {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--use-gl=swiftshader'],
  });
  const failures = [];
  const measurements = [];
  try {
    for (const viewport of viewports) {
      const context = await createRailContext(browser, { width: viewport.width, height: viewport.height });
      for (const pageFile of pages) {
        const page = await context.newPage();
        const readySelector = pageFile === 'configuracoes.html'
          ? (viewport.width <= 1180 ? '.settings-sidebar' : '[data-settings-hydration-ready]')
          : readySelectors[pageFile];
        try {
          await openRailPage(page, pageFile, readySelector);
          const measurement = await measure(page, pageFile);
          measurements.push({ page: pageFile, viewport: viewport.name, ...measurement });
          failures.push(...compare(pageFile, viewport, measurement));
        } catch (error) {
          failures.push({
            page: pageFile,
            viewport: viewport.name,
            property: 'fixture',
            expected: 'measurable layout',
            actual: error.message.split('\n')[0],
          });
        } finally {
          await page.close();
        }
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  const report = {
    generatedAt: new Date().toISOString(),
    status: failures.length ? 'FAIL' : 'PASS',
    tolerance: TOLERANCE_PX,
    pages,
    viewports: viewports.map((viewport) => viewport.name),
    failures,
    measurements,
  };
  writeReport(report);
  console.log(`Header rail contract: ${report.status}`);
  console.log(`Measurements: ${measurements.length}; failures: ${failures.length}`);
  console.log(`Report: ${path.relative(rootDir, outMd)}`);
  if (failures.length) process.exitCode = 1;
}

module.exports = { createRailContext, openRailPage };

if (require.main === module) main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
