'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('@playwright/test');
const { createRailContext, openRailPage } = require('./test-header-rail-contract');

const pages = [
  ['pedidos.html', 'orders-page-shell'],
  ['notificacoes.html', 'notifications-page-shell'],
  ['carteira.html', 'wallet-page-shell']
];
const portraitCondition = '(min-width: 768px) and (max-width: 899px) and (orientation: portrait)';

async function inspectTabletHeader(page, shell) {
  return page.evaluate(({ shell, portraitCondition }) => {
    const header = document.querySelector('body.' + shell + '.has-global-header > .app-shell > .page > .app-header.home-side-meta');
    if (!header) return null;
    const rect = header.getBoundingClientRect();
    const style = getComputedStyle(header);
    const visitRules = (sheet, mediaActive = true) => {
      if (sheet.href && new URL(sheet.href).origin !== location.origin) return [];
      if (sheet.media.length && !matchMedia(sheet.media.mediaText).matches) return [];
      const rules = [...sheet.cssRules];
      return rules.flatMap((rule) => {
        if (rule.type === CSSRule.IMPORT_RULE && rule.styleSheet) {
          return visitRules(rule.styleSheet, mediaActive && (!rule.media.length || matchMedia(rule.media.mediaText).matches));
        }
        if (rule.type !== CSSRule.MEDIA_RULE || !mediaActive || !matchMedia(rule.conditionText).matches) return [];
        if (rule.conditionText !== portraitCondition || !sheet.href || !new URL(sheet.href).pathname.endsWith('/assets/css/layout/header.css')) return [];
        return [...rule.cssRules]
          .filter((entry) => entry.selectorText && header.matches(entry.selectorText))
          .map((entry) => ({
            display: entry.style.display,
            visibility: entry.style.visibility,
            forced: [entry.style.getPropertyPriority('display'), entry.style.getPropertyPriority('visibility')],
            height: entry.style.height,
            padding: entry.style.padding,
          }));
      });
    };
    const rules = [...document.styleSheets].flatMap((sheet) => visitRules(sheet));
    return { display: style.display, visibility: style.visibility, width: rect.width, height: rect.height, rules };
  }, { shell, portraitCondition });
}

async function main() {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
  try {
    const context = await createRailContext(browser, { width: 820, height: 1180 }, { liveStylesheets: true });
    for (const [file, shell] of pages) {
      const page = await context.newPage();
      await openRailPage(page, file, null, { liveStylesheets: true });
      const sample = await inspectTabletHeader(page, shell);
      assert.ok(sample, file + ': missing contextual tablet header');
      assert.equal(sample.display, 'flex', file + ': contextual header display');
      assert.equal(sample.visibility, 'visible', file + ': contextual header visibility');
      assert.ok(sample.width > 0 && sample.height > 0, file + ': contextual header has no layout box');
      assert.notEqual(sample.height, 96, file + ': obsolete contextual tablet height');
      const visibilityRule = sample.rules.find((rule) => rule.display === 'flex' && rule.visibility === 'visible');
      assert.ok(visibilityRule, file + ': canonical portrait header rule is absent from active stylesheets');
      assert.deepEqual(visibilityRule.forced, ['', ''], file + ': canonical visibility must not force priority');
      assert.equal(visibilityRule.height + visibilityRule.padding, '', file + ': visibility rule must not prescribe geometry');
      await page.close();
    }
  } finally {
    await browser.close();
  }
  console.log('[ux-resp-debt-005] computed contextual tablet header contract passed for ' + pages.length + ' pages');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
