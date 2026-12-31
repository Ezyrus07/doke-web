'use strict';
// Perfil com mais de 24 publicações: as antigas aparecem ao chegar ao fim, sem repetir.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const script = fs.readFileSync(path.join(__dirname, '..', 'assets/js/pages/profile/professional-portfolio.js'), 'utf8');

const fixture = '<!doctype html><meta charset="utf-8"><style>.profile-portfolio-post{display:block;height:200px}</style>'
  + '<section id="profile-posts"><div data-portfolio-list></div><p data-portfolio-status></p>'
  + '<button data-portfolio-retry hidden>Tentar novamente</button><p data-profile-empty-state>Nada ainda</p></section>';

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 700 } });
    await page.setContent(fixture);
    await page.evaluate(() => {
      window.requests = [];
      const posts = Array.from({ length: 53 }, (_, index) => ({ id: 'p' + index, professional_id: 'ana', description: 'Trabalho ' + index, photos: [] }));
      window.DokeProfessionalPortfolioRepository = {
        list: async (owner, from = 0, size = 24) => {
          window.requests.push([from, size]);
          return posts.slice(from, from + size);
        }
      };
    });
    await page.addScriptTag({ content: script });
    await page.evaluate(() => window.DokeProfessionalPortfolio.setProfile('ana'));
    const cards = page.locator('[data-portfolio-id]');
    const more = page.getByRole('button', { name: 'Ver mais antigas' });
    await cards.first().waitFor();
    assert.equal(await cards.count(), 24);
    assert.equal(await more.isVisible(), true);
    for (const total of [48, 53]) {
      await page.mouse.wheel(0, 20000);
      await page.waitForFunction((size) => document.querySelectorAll('[data-portfolio-id]').length === size, total);
    }
    await more.waitFor({ state: 'hidden' });
    const ids = await cards.evaluateAll((nodes) => nodes.map((node) => node.dataset.portfolioId));
    assert.equal(new Set(ids).size, 53, 'sem publicação repetida');
    assert.deepEqual(await page.evaluate(() => window.requests), [[0, 24], [24, 24], [48, 24]]);
    console.log('[profile-older-publications] ok');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
