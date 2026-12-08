#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');

const ROOT = path.resolve(__dirname, '..');
const ORIGIN = 'http://kontrat-qa.test';
const controller = 'assets/js/pages/comunidade.js';
const original = fs.readFileSync(path.join(ROOT, controller), 'utf8');
const anchor = 'const getCommunityRenderSignature = () => {';
assert(original.includes(anchor), 'failure injection anchor missing');

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [390, 820, 1366]) {
      for (const failures of [0, 2]) {
        const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        try {
          await page.route('**/*', async (route) => {
            const request = route.request();
            const url = new URL(request.url());
            if (url.origin !== ORIGIN || request.method() !== 'GET') return route.abort();
            const relative = url.pathname.slice(1);
            const file = path.resolve(ROOT, relative);
            if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.abort();
            if (relative === controller) {
              const injection = 'if (initialRenderInFlight) { window.__qaAttempts = (window.__qaAttempts || 0) + 1; if (window.__qaAttempts <= ' + failures + ') throw new Error("QA_SYNTHETIC_FAILURE"); }';
              return route.fulfill({ contentType: 'application/javascript', body: original.replace(anchor, anchor + '\n' + injection) });
            }
            return route.fulfill({ path: file });
          });
          const snapshot = () => page.evaluate(() => {
            const root = document.querySelector('[data-communities-page]');
            const visible = (node) => !!node && !node.hidden && node.getBoundingClientRect().height > 0 && getComputedStyle(node).visibility !== 'hidden';
            return {
              state: root.dataset.state,
              attempts: window.__qaAttempts,
              error: visible(root.querySelector('[data-state-error]')),
              retry: visible(root.querySelector('[data-community-retry]')),
              skeleton: visible(root.querySelector('[data-community-hydration-skeleton]')),
              content: [...root.querySelectorAll('[data-community-hydration-content]')].filter(visible).length,
              overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth)
            };
          });
          await page.goto(ORIGIN + '/comunidade.html', { waitUntil: 'domcontentloaded' });
          await page.waitForFunction(() => ['hydrated', 'error'].includes(document.querySelector('[data-communities-page]')?.dataset.state));
          const retry = page.locator('[data-community-retry]');
          for (let attempt = 0; attempt < failures; attempt++) {
            const before = await snapshot();
            assert.equal(before.state, 'error');
            assert.equal(before.retry, true);
            assert.equal(before.error, true);
            assert.equal(before.skeleton, false);
            assert.equal(before.content, 0);
            await retry.click();
          }
          const after = await snapshot();
          assert.equal(after.state, 'hydrated');
          assert.equal(after.error, false);
          assert.equal(after.retry, false);
          assert.equal(after.skeleton, false);
          assert(after.content > 0);
          assert.equal(after.overflow, 0);
          assert.equal(after.attempts, failures + 1);
          await page.evaluate(() => window.DokeInitCommunity());
          assert.equal((await snapshot()).attempts, after.attempts);
          assert.deepEqual(errors, []);
          console.log('PASS width=' + width + ' failures=' + failures + ' attempts=' + after.attempts);
        } finally {
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
