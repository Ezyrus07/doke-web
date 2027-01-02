// Compartilhar e guardar no aparelho: link, calendário e extrato.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
for (const page of ['pedidos.html', 'produto.html', 'detalhe-anuncio.html', 'carteira.html']) assert.ok(read(page).includes('components/device-share.js?v='), page);
assert.ok(!/doke-extrato/.test(read('assets/js/pages/carteira.js')), 'o extrato leva o nome Kontrat');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: read('assets/js/components/device-share.js') });
    const said = (share, copy) => page.evaluate(async ([share, copy]) => {
      window.said = [];
      window.DokeDialog = { alert: (text, { title }) => window.said.push([title, text]) };
      const fail = (name) => async () => { const error = new Error(name); error.name = name; throw error; };
      Object.defineProperty(navigator, 'share', { configurable: true, value: share === 'none' ? undefined : share === 'ok' ? async (data) => { window.said.push(['aparelho', data.title]); } : fail(share) });
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copy ? async () => {} : fail('NotAllowedError') } });
      await window.KontratDeviceShare.link('Bolo', 'do produto');
      return window.said;
    }, [share, copy]);
    assert.deepStrictEqual(await said('ok', true), [['aparelho', 'Bolo']]);
    assert.deepStrictEqual(await said('AbortError', true), [], 'desistir não é erro');
    assert.deepStrictEqual(await said('none', true), [['Compartilhar', 'Link do produto copiado.']]);
    assert.deepStrictEqual(await said('none', false), [['Copie o link do produto', 'about:blank']]);
    // Planilha: nada vira fórmula, e dinheiro negativo continua dinheiro.
    const cells = await page.evaluate(() => ['=1+1', '@a', '+x', '-cmd', '-R$ 5,00', '-3', 'Pintura; sala', 'a "b"', null].map(window.KontratDeviceShare.cell));
    assert.deepStrictEqual(cells, ["'=1+1", "'@a", "'+x", "'-cmd", '-R$ 5,00', '-3', '"Pintura; sala"', '"a ""b"""', '']);
    // Fim de mês não pula para o mês seguinte.
    const ahead = await page.evaluate(() => [['2026-08-31', 6], ['2026-12-30', 3], ['2028-02-29', 12]].map(([day, months]) => window.KontratDeviceShare.monthsAhead(months, day)));
    assert.deepStrictEqual(ahead, ['2027-02-28', '2027-03-30', '2029-02-28']);
    const [file] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.KontratDeviceShare.save('kontrat.csv', 'text/csv', 'olá'))]);
    assert.strictEqual(file.suggestedFilename(), 'kontrat.csv');
    assert.strictEqual(fs.readFileSync(await file.path(), 'utf8'), 'olá');
    console.log('Device share: PASS');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
