'use strict';
// Lista de comunidades: cartão limpo com Abrir visível, sem sombra, títulos normais e sem busca quando não há o que descobrir.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const ORIGIN = 'http://kontrat-qa.test';
const cover = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2280%22 height=%2280%22%3E%3Crect width=%2280%22 height=%2280%22 fill=%22%23999%22/%3E%3C/svg%3E';
const mine = [
  { id: 'c1', name: 'Dicas Kontrat', category: 'dicas', visibility: 'public', member_count: 2, my_role: 'member', cover_url: cover },
  { id: 'c2', name: 'Alphaville Salvador 1', category: 'condominios', visibility: 'private', member_count: 3, my_role: 'owner', cover_url: cover }
];

(async () => {
  const browser = await chromium.launch();
  const open = async (width, discover) => {
    const page = await browser.newPage({ viewport: { width, height: 800 }, serviceWorkers: 'block' });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const file = path.resolve(ROOT, url.pathname.slice(1));
      if (url.origin !== ORIGIN || !file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.abort();
      if (url.pathname.endsWith('community-server-repository.js')) {
        return route.fulfill({ contentType: 'application/javascript', body: `window.DokeCommunityRepository = { async viewerId() { return 'eu'; }, async list({ scope }) { return scope === 'mine' ? ${JSON.stringify(mine)} : ${JSON.stringify(discover)}; } };` });
      }
      return route.fulfill({ path: file });
    });
    await page.goto(ORIGIN + '/comunidade.html', { waitUntil: 'commit' });
    await page.waitForFunction(() => document.querySelector('[data-communities-page]')?.dataset.state === 'hydrated', null, { timeout: 60000 });
    await page.evaluate(() => { document.querySelector('.doke-document-preloader')?.remove(); document.documentElement.removeAttribute('data-auth-guard'); document.body.style.visibility = 'visible'; });
    await page.waitForTimeout(800);
    return page;
  };
  const look = (page) => page.evaluate(() => {
    const seen = (node) => !!node && node.getClientRects().length > 0;
    const section = document.querySelector('[data-community-local-section]');
    const cards = [...section.querySelectorAll('.community-continue-card')];
    const button = cards[0].querySelector('[data-community-open]');
    return {
      linhas: cards.map((card) => card.querySelector('.community-continue-card__content').innerText.split('\n').map((line) => line.trim()).filter(Boolean)),
      sombra: cards.map((card) => getComputedStyle(card).boxShadow),
      fundoBotao: getComputedStyle(button).backgroundColor,
      fundoCartao: getComputedStyle(cards[0]).backgroundColor,
      alturaBotao: button.getBoundingClientRect().height,
      titulos: [...document.querySelectorAll('[data-community-list-view] h2')].filter(seen).map((h) => getComputedStyle(h).textTransform),
      busca: seen(document.querySelector('[data-community-discovery-search]')),
      filtros: seen(document.querySelector('.communities-v2-filters:not(.communities-hydration-skeleton__filters)')),
      lupaCelular: seen(document.querySelector('[data-community-mobile-search-toggle]')),
      frase: document.body.innerText.includes('algo incrível'),
      vazio: [...document.querySelectorAll('[data-community-empty]')].filter(seen).map((node) => node.innerText.replace(/\s+/g, ' ').trim()),
      sobra: document.documentElement.scrollWidth - innerWidth
    };
  });
  try {
    for (const width of [390, 820, 1366]) {
      let page = await open(width, []);
      const now = await look(page);
      const at = width + ' ' + JSON.stringify(now);
      assert.deepEqual(now.linhas, [['Dicas Kontrat', 'Dicas · 2 membros'], ['Alphaville Salvador 1', 'Sua · 3 membros']], at);
      assert.deepEqual(now.sombra, ['none', 'none'], at);
      assert.notEqual(now.fundoBotao, now.fundoCartao, at);
      assert.ok(now.alturaBotao >= 36 && now.sobra <= 0, at);
      assert.ok(now.titulos.every((value) => value === 'none'), at);
      assert.deepEqual([now.busca, now.filtros, now.frase, now.lupaCelular], [false, false, false, false], at);
      assert.deepEqual(now.vazio, ['Ainda não há outras comunidades. Entrar por código'], at);
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/comunidade-' + width + '.png' });
      await page.locator('[data-community-empty] [data-community-code-trigger]').click();
      assert.equal(await page.locator('[data-community-code-modal]').evaluate((node) => node.open || !node.hidden), true, 'abre o código');
      await page.close();

      page = await open(width, [{ id: 'd1', name: 'Vizinhança', category: 'dicas', visibility: 'public', member_count: 4 }]);
      const full = await look(page);
      assert.deepEqual([full.busca, full.filtros, full.vazio], [true, true, []], width + ' com o que descobrir ' + JSON.stringify(full));
      await page.close();
    }
    console.log('PASS visual da lista de comunidades');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
