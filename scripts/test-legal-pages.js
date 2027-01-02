'use strict';
// Termos e Privacidade: o rodapé leva até eles, também depois da navegação interna, e cabem no celular.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium, webkit } = require('playwright');

const root = path.resolve(__dirname, '..');
for (const file of fs.readdirSync(root).filter((name) => name.endsWith('.html'))) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  assert(!/<span[^>]*footer__link[^>]*>(Termos de uso|Privacidade)</.test(html), file + ': link do rodapé desligado');
}

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { response.statusCode = 404; return response.end(); }
    response.setHeader('content-type', { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' }[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const [engine, width] of [[chromium, 390], [webkit, 820], [chromium, 1366]]) {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width, height: 844 } });
        await page.route((url) => url.origin !== origin, (route) => route.abort());
        await page.goto(origin + '/inicio.html', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(800);
        // O clique passa pelo mesmo caminho do site, mesmo com o rodapé fora da vista.
        await page.locator('a[href="termos.html"]').first().evaluate((link) => link.click());
        await page.waitForURL('**/termos.html');
        for (const [name, title] of [['termos', 'Termos de Uso da Kontrat'], ['privacidade', 'Política de Privacidade da Kontrat']]) {
          await page.goto(origin + '/' + name + '.html', { waitUntil: 'domcontentloaded' });
          await page.getByRole('heading', { level: 1, name: title }).waitFor();
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, name + ' cabe na tela');
          assert.equal(await page.getByText('Ainda não vale').count(), 1);
          if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '-' + width + '.png') });
        }
        console.log(engine.name(), width, 'PASS');
      } finally { await browser.close(); }
    }
  } finally { server.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
