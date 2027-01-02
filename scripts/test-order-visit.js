// Combinar dia e hora no cartão do pedido pago: as telas de verdade, com um servidor falso.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css' };
const ORDER = '11111111-1111-1111-1111-111111111111';

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
    await page.route('**/*', (route) => (/\.(html|css)(\?|$)/.test(route.request().url()) && route.request().url().includes('127.0.0.1')
      ? route.continue() : route.abort()));
    await page.goto(`http://127.0.0.1:${server.address().port}/pedidos.html`);
    await page.evaluate((orderId) => {
      document.querySelectorAll('[data-doke-document-preloader],[class*="skeleton"]').forEach((node) => node.remove());
      document.documentElement.removeAttribute('data-auth-guard');
      document.documentElement.classList.remove('doke-mobile-shell-pending');
      document.documentElement.style.visibility = document.body.style.visibility = 'visible';
      window.calls = [];
      window.fake = { visit: null, error: null };
      const query = { select: () => query, eq: () => query, then: (ok) => Promise.resolve({ data: window.fake.visit ? [window.fake.visit] : [] }).then(ok) };
      window.DokeSupabase = { getClient: () => ({
        from: () => query,
        rpc: async (name, params) => {
          window.calls.push([name, params]);
          if (window.fake.error) return { error: { message: window.fake.error } };
          window.fake.visit = name === 'propose_order_visit'
            ? { starts_at: params.p_starts_at, proposed_by: 'me', accepted_at: null }
            : { ...window.fake.visit, accepted_at: new Date().toISOString() };
          return {};
        }
      }) };
      const user = { id: 'me', role: 'client', name: 'Ana' };
      window.Doke = {
        session: { getSession: () => ({ user }), getCurrentUser: () => user },
        services: { orders: {
          listForCurrentUser: async () => [{ id: orderId, remoteId: orderId, title: 'Pintura da sala', status: 'in_progress', clientId: 'me', professionalId: 'pro', providerName: '@pintor', budget: 'R$ 300,00', createdAt: new Date().toISOString() }]
        } }
      };
    }, ORDER);
    for (const file of ['core/order-turn.js', 'ui/system-dialog.js', 'pages/order-visit.js', 'pages/pedidos-local-orders.js']) {
      await page.addScriptTag({ path: path.join(root, 'assets/js', file) });
    }
    await page.evaluate(() => window.DokeHydrateLocalOrders({ accessGranted: true }));
    const card = page.locator('.order-card');
    await card.waitFor({ state: 'attached', timeout: 10000 });
    await page.evaluate(() => {
      for (let node = document.querySelector('.order-card'); node; node = node.parentElement) {
        node.hidden = false;
        node.removeAttribute('inert');
        if (getComputedStyle(node).display === 'none') node.style.display = 'block';
        node.style.visibility = 'visible';
        node.style.opacity = '1';
      }
    });
    const shot = async (name) => { if (process.env.SHOTS) await card.screenshot({ path: path.join(process.env.SHOTS, `hora-${name}.png`) }); };
    const dialog = page.locator('dialog.doke-system-dialog[open]');

    // Sem horário: só o convite para combinar. Erro e campos vazios aparecem na janela.
    await card.getByRole('button', { name: 'Combinar horário' }).click();
    await dialog.getByRole('button', { name: 'Sugerir' }).click();
    await page.getByText('Preencha o dia e a hora.').waitFor();
    await dialog.locator('[name="day"]').fill('2027-03-10');
    await dialog.locator('[name="time"]').fill('14:00');
    await page.evaluate(() => { window.fake.error = 'DOKE_VISIT_FORBIDDEN'; });
    await dialog.getByRole('button', { name: 'Sugerir' }).click();
    await page.getByText('Não foi possível salvar agora.').waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'hora-janela.png') });
    await page.evaluate(() => { window.fake.error = null; });
    await dialog.getByRole('button', { name: 'Sugerir' }).click();
    await card.getByText(/Você sugeriu .*10\/03.*14:00/).waitFor();
    assert.strictEqual(await card.getByRole('button', { name: 'Aceitar horário' }).count(), 0);

    // A outra pessoa sugere: é a minha vez, e posso aceitar.
    await page.evaluate(() => {
      window.fake.visit = { starts_at: new Date('2027-03-11T09:30:00').toISOString(), proposed_by: 'pro', accepted_at: null };
      const later = Date.now() + 9000;
      Date.now = () => later;
      document.dispatchEvent(new CustomEvent('kontrat:order-visit-changed'));
    });
    await card.getByText(/Sugerido: .*11\/03.*09:30/).waitFor();
    assert.strictEqual(await card.getAttribute('data-needs-you'), 'true');
    await shot('sugerido');
    await card.getByRole('button', { name: 'Aceitar horário' }).click();
    await card.getByText(/Combinado: .*11\/03.*09:30/).waitFor();
    assert.deepStrictEqual(await page.evaluate(() => window.calls.at(-1)[0]), 'accept_order_visit');
    await shot('combinado');
    console.log('PASS combinar dia e hora');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
