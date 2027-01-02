#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const root = path.resolve(__dirname, '..');
const origin = 'http://127.0.0.1:5501';
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [390, 608, 820, 1366]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
      try {
        await page.route('**/*', async route => {
          const request = route.request();
          const url = new URL(request.url());
          if (url.origin !== origin || request.method() !== 'GET') return route.abort();
          const file = path.resolve(root, '.' + url.pathname);
          if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.abort();
          if (url.pathname === '/orcamento.html') {
            return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(file, 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '') });
          }
          if (!/\.(css|svg|png|jpg|jpeg|webp|woff2?|ico|gif)$/i.test(file)) return route.abort();
          return route.fulfill({ path: file });
        });
        await page.goto(origin + '/orcamento.html', { waitUntil: 'load' });
        const metrics = await page.evaluate(() => {
          document.querySelector('[data-budget-hydration-ready]').hidden = false;
          document.querySelector('[data-budget-hydration-pending]').hidden = true;
          document.querySelectorAll('section[data-step-panel]').forEach(panel => { panel.hidden = panel.dataset.stepPanel !== 'prazo'; });
          const input = document.querySelector('input[name=data]');
          const label = input.closest('label');
          const small = label.querySelector('small');
          const span = label.querySelector('span');
          const a = input.getBoundingClientRect(), b = small.getBoundingClientRect(), c = span.getBoundingClientRect();
          return {
            overlap: Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)),
            hintPosition: getComputedStyle(small).position,
            hintInLabel: b.top >= c.top - 1 && b.bottom <= c.bottom + 1,
            inputWidth: a.width,
            hintWidth: b.width,
            overflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
            hiddenPanelsVisible: [...document.querySelectorAll('section[data-step-panel][hidden]')].some(panel => panel.getBoundingClientRect().height > 0)
          };
        });
        assert.equal(metrics.overlap, 0, width + ': hint overlaps date input');
        assert.equal(metrics.hintPosition, 'static');
        assert(metrics.hintInLabel && metrics.inputWidth >= 180 && metrics.hintWidth > 0);
        assert.equal(metrics.overflow, 0);
        assert.equal(metrics.hiddenPanelsVisible, false);
        console.log('PASS ' + width + 'px ' + JSON.stringify(metrics));
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
