'use strict';
// O canto da conta mostra o @usuário inteiro, para cliente e profissional. Sem @, o primeiro nome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]).slice(1));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const [role, handle, shown] of [['professional', 'gabriel', '@gabriel'], ['client', 'benedito', '@benedito'], ['professional', 'profissionalteste1', '@profissionalteste1'], ['client', '', 'Gabriel']]) {
      const context = await browser.newContext({ viewport: { width: 1536, height: 760 } });
      await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await context.addInitScript((user) => localStorage.setItem('doke.auth.session.v1', JSON.stringify({ user, provider: 'supabase', token: 'x', expiresAt: Date.now() + 9e9 })),
        { id: '11111111-1111-4111-8111-111111111111', name: 'Gabriel Antonio de Souza', role, handle });
      const page = await context.newPage();
      await page.goto(base + '/inicio.html');
      await page.waitForTimeout(3000);
      const chip = await page.evaluate(() => {
        document.querySelector('.doke-document-preloader')?.remove();
        const box = [...document.querySelectorAll('.home-side-meta__identity')].find((node) => node.getClientRects().length);
        const name = box?.querySelector('strong');
        const line = box?.querySelector('span');
        return name && { name: name.textContent, cut: name.scrollWidth > name.clientWidth + 1, role: line.textContent, roleCut: line.scrollWidth > line.clientWidth + 1 };
      });
      assert.ok(chip, role + ' sem canto da conta');
      assert.deepEqual([chip.name, chip.cut, chip.roleCut], [shown, false, false], role + ' ' + JSON.stringify(chip));
      await context.close();
    }
    console.log('PASS canto da conta mostra o @usuário');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message); process.exit(1); });
