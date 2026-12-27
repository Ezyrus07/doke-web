#!/usr/bin/env node
/*
 * Internal rail alignment contract.
 *
 * Validates the first meaningful visual rail against the global app header on
 * internal pages that previously created a second inset inside the canonical
 * page rail after the shell and page workspace become visible.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { createRailContext, openRailPage } = require('./test-header-rail-contract');

const root = path.resolve(__dirname, '..');
const tolerance = 2;

const pages = [
  'perfil.html',
  'configuracoes.html',
  'comunidade.html',
  'ajuda.html',
  'novidades.html',
  ];

const viewports = [
  [1366, 768],
  [390, 844],
];

const auditExpression = `() => {
  const normalize = (rect) => rect ? ({
    left: Number(rect.left.toFixed(2)),
    right: Number(rect.right.toFixed(2)),
    width: Number(rect.width.toFixed(2)),
    top: Number(rect.top.toFixed(2)),
    height: Number(rect.height.toFixed(2)),
  }) : null;

  const isVisible = (element) => {
    if (!element) return false;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== 'none'
      && style.visibility !== 'hidden'
      && rect.width > 2
      && rect.height > 2;
  };

  const pick = (selectors) => {
    for (const selector of selectors) {
      const element = Array.from(document.querySelectorAll(selector)).find(isVisible);
      if (element) {
        const style = getComputedStyle(element);
        return {
          selector,
          className: String(element.className || ''),
          rect: normalize(element.getBoundingClientRect()),
          paddingLeft: style.paddingLeft,
          paddingRight: style.paddingRight,
          marginLeft: style.marginLeft,
          marginRight: style.marginRight,
          width: style.width,
          maxWidth: style.maxWidth,
        };
      }
    }
    return null;
  };

  const header = pick(['.app-header__inner', '[data-header-inner]', '.app-header']);
  const visual = pick(document.body.dataset.page === 'configuracoes' && innerWidth <= 760
    ? ['.settings-sidebar']
    : [
    '.profile-shell-content',
    '.settings-main',
    '.orders-shell-content',
    '.help-center',
    '.news-page',
    '.post-service-layout',
    '.page__content-inner > *',
  ]);

  const delta = header && visual ? {
    left: Number((visual.rect.left - header.rect.left).toFixed(2)),
    right: Number((header.rect.right - visual.rect.right).toFixed(2)),
  } : null;

  return {
    page: document.body.dataset.page || '',
    viewport: String(window.innerWidth) + 'x' + String(window.innerHeight),
    header,
    visual,
    delta,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
}`;

async function runAudits() {
  const launchOptions = {
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--use-gl=disabled', '--ozone-platform=headless'],
  };
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE) {
    launchOptions.executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  }

  const browser = await chromium.launch(launchOptions);
  const samples = [];
  try {
    for (const [width, height] of viewports) {
      const context = await createRailContext(browser, { width, height });
      const page = await context.newPage();
      for (const file of width === 390 ? ['configuracoes.html'] : pages) {
        const readySelector = {
          'perfil.html': '[data-profile-hydration-ready]',
          'configuracoes.html': width <= 760 ? '.settings-sidebar' : '[data-settings-hydration-ready]'
        }[file];
        await openRailPage(page, file, readySelector);
        const audit = await page.evaluate('(' + auditExpression + ')()');
        samples.push({ file, ...audit });
      }
      await page.close();
      await context.close();
    }
  } finally {
    await browser.close().catch(() => {});
  }
  return samples;
}

(async () => {
  const failures = [];
  const samples = [];

  samples.push(...await runAudits());
  for (const audit of samples) {
    const desktopSettings = audit.file === 'configuracoes.html' && audit.viewport === '1366x768';
    if (!audit.visual || (!desktopSettings && !audit.header)) {
      failures.push(audit.file + ' ' + audit.viewport + ': missing header or visual rail');
    } else if (desktopSettings && audit.header) {
      failures.push(audit.file + ' ' + audit.viewport + ': narrow-menu header is unexpectedly visible on desktop');
    } else if (audit.delta && (Math.abs(audit.delta.left) > tolerance || Math.abs(audit.delta.right) > tolerance)) {
      failures.push(audit.file + ' ' + audit.viewport + ': left=' + audit.delta.left + ', right=' + audit.delta.right);
    }
    if (audit.overflow > tolerance) {
      failures.push(`${audit.file} ${audit.viewport}: horizontal overflow=${audit.overflow}`);
    }
  }

  const reportPath = path.join(root, 'reports', 'generated', 'internal-rail-alignment-contract.json');
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify({ tolerance, pages, viewports, samples, failures }, null, 2));

  if (failures.length) {
    console.error('[internal-rail-alignment-contract] failed');
    for (const failure of failures) console.error(`- ${failure}`);
    console.error(`Report: ${path.relative(root, reportPath)}`);
    process.exit(1);
  }

  console.log('[internal-rail-alignment-contract] passed');
  console.log(`Samples: ${samples.length}`);
  console.log(`Report: ${path.relative(root, reportPath)}`);
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
