// Falhou ao carregar: a tela diz o que houve e tem um botão para tentar de novo, igual em todo lugar.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const uses = ['components/orders-agenda.js', 'components/orders-products.js', 'components/comment-panel.js', 'components/profile-certificates.js',
  'components/profile-products.js', 'pages/produto.js', 'pages/produtos.js', 'pages/novidades.js'];
for (const file of uses) assert.ok(read('assets/js/' + file).includes('KontratLoadFailed.show('), file);
for (const file of fs.readdirSync(root).filter((name) => name.endsWith('.html'))) {
  const html = read(file);
  // Quem carrega um desses arquivos carrega a peça antes. As outras páginas só usam funções soltas de profile-products.
  const first = Math.min(...uses.filter((name) => !name.includes('profile-products')).map((name) => html.indexOf(name)).filter((at) => at > 0));
  if (first === Infinity) continue;
  const at = html.indexOf('components/load-failed.js?v=');
  assert.ok(at > 0 && at < first, file + ' sem load-failed.js antes');
}

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="box">antes</div>');
    await page.addScriptTag({ content: read('assets/js/components/load-failed.js') });
    await page.evaluate(() => {
      window.tries = 0;
      window.KontratLoadFailed.show(document.getElementById('box'), 'Não foi possível carregar a <b>lista</b>.', async () => {
        window.tries += 1;
        await new Promise((done) => { window.answer = done; });
        if (window.tries === 1) throw new Error('fora do ar');
        document.getElementById('box').textContent = 'chegou';
      });
    });
    const button = page.locator('#box .doke-error-state button');
    assert.strictEqual(await page.locator('#box .doke-error-state p').textContent(), 'Não foi possível carregar a <b>lista</b>.', 'texto nunca vira código');
    assert.strictEqual(await page.locator('#box [role="alert"]').count(), 1, 'leitor de tela avisa');
    assert.strictEqual(await button.textContent(), 'Tentar novamente');
    await button.click();
    assert.strictEqual(await button.isDisabled(), true, 'dois toques não pedem duas vezes');
    assert.strictEqual(await button.textContent(), 'Tentando…');
    await page.evaluate(() => window.answer());
    await page.waitForFunction(() => !document.querySelector('#box button').disabled);
    assert.strictEqual(await button.textContent(), 'Tentar novamente');
    assert.strictEqual(await button.evaluate((node) => node === document.activeElement), true, 'o foco volta ao botão');
    await button.click();
    await page.evaluate(() => window.answer());
    await page.getByText('chegou').waitFor();
    assert.strictEqual(await page.evaluate(() => window.tries), 2);

    // Novidades: caiu a conexão, a pessoa toca e a lista chega.
    await page.setContent('<main data-news-page><p data-news-empty hidden></p><div data-news-grid></div></main>');
    await page.evaluate(() => {
      window.down = true;
      window.KontratPlatformNews = { categories: {}, list: async () => {
        if (window.down) throw new Error('fora do ar');
        return [{ category: 'x', title: 'Chegou', body: 'Texto', published_at: '2026-12-01' }];
      } };
    });
    await page.addScriptTag({ content: read('assets/js/components/load-failed.js') });
    await page.addScriptTag({ content: read('assets/js/pages/novidades.js') });
    await page.evaluate(() => window.DokeInitNews());
    await page.getByText('Não foi possível carregar as novidades.').waitFor();
    assert.strictEqual(await page.locator('[data-news-empty]').isVisible(), false);
    await page.evaluate(() => { window.down = false; });
    await page.getByRole('button', { name: 'Tentar novamente' }).click();
    await page.locator('article h3').waitFor();
    assert.strictEqual(await page.locator('.doke-error-state').count(), 0);
    console.log('Load failed: PASS');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
