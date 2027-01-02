// Foto do serviço no portfólio: botões de cada lado, com o cartão de verdade e um servidor falso.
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
    for (const role of ['professional', 'client']) {
      const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
      await page.route('**/*', (route) => (/\.(html|css)(\?|$)/.test(route.request().url()) && route.request().url().includes('127.0.0.1')
        ? route.continue() : route.abort()));
      await page.goto(`http://127.0.0.1:${server.address().port}/pedidos.html`);
      await page.evaluate(({ orderId, role }) => {
        document.querySelectorAll('[data-doke-document-preloader],[class*="skeleton"]').forEach((node) => node.remove());
        document.documentElement.removeAttribute('data-auth-guard');
        document.documentElement.classList.remove('doke-mobile-shell-pending');
        document.documentElement.style.visibility = document.body.style.visibility = 'visible';
        window.calls = [];
        window.fake = { consent: role === 'client' ? 'requested' : '', error: null, published: false };
        const rows = {
          order_completions: () => [{ status: 'approved', evidence_path: orderId + '/foto.png' }],
          portfolio_consents: () => (window.fake.consent ? [{ status: window.fake.consent }] : []),
          professional_portfolio_posts: () => (window.fake.published ? [{ id: 'p' }] : [])
        };
        const table = (name) => {
          const query = { select: () => query, eq: () => query, then: (ok, fail) => Promise.resolve({ data: rows[name]?.() || [] }).then(ok, fail) };
          return query;
        };
        window.DokeSupabase = { getClient: () => ({
          from: table,
          auth: { getUser: async () => ({ data: { user: { id: 'me' } } }) },
          storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: 'data:image/png;base64,iVBORw0KGgo=' } }) }) },
          rpc: async (name, params) => {
            window.calls.push([name, params]);
            if (window.fake.error) return { error: { message: window.fake.error } };
            window.fake.consent = name === 'request_portfolio_photo' ? 'requested' : params.p_allow ? 'allowed' : 'denied';
            return {};
          }
        }) };
        window.DokeProfessionalPortfolioRepository = { publish: async (owner, draft) => {
          window.calls.push(['publish', { owner, order: draft.orderId, description: draft.description }]);
          window.fake.published = true;
        } };
        const user = { id: 'me', role, name: 'Ana' };
        window.Doke = {
          session: { getSession: () => ({ user }), getCurrentUser: () => user },
          services: { orders: {
            listForCurrentUser: async () => [{ id: orderId, remoteId: orderId, title: 'Pintura da sala', status: 'completed',
              clientId: role === 'client' ? 'me' : 'other', professionalId: role === 'client' ? 'pro' : 'me', providerName: '@pintor', createdAt: new Date().toISOString() }]
          } }
        };
      }, { orderId: ORDER, role });
      for (const file of ['core/order-turn.js', 'ui/system-dialog.js', 'pages/order-showcase.js', 'pages/pedidos-local-orders.js']) {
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
      const shot = async () => { if (process.env.SHOTS) await card.screenshot({ path: path.join(process.env.SHOTS, `foto-${role}.png`) }); };
      const last = () => page.evaluate(() => window.calls.at(-1));

      if (role === 'professional') {
        // Recusa do servidor vira aviso e o botão continua.
        await page.evaluate(() => { window.fake.error = 'DOKE_PORTFOLIO_PHOTO_NOT_AVAILABLE'; });
        await card.getByRole('button', { name: 'Pedir para usar a foto' }).click();
        await page.getByText('Não foi possível concluir agora.').waitFor();
        await page.getByRole('button', { name: 'Entendi' }).click();
        await page.evaluate(() => { window.fake.error = null; });
        await card.getByRole('button', { name: 'Pedir para usar a foto' }).click();
        await card.getByText('Aguardando o cliente autorizar a foto.').waitFor();
        assert.strictEqual(await card.getByRole('button', { name: 'Publicar no portfólio' }).count(), 0);
        // Autorizado: publica depois de confirmar.
        await page.evaluate(() => {
          window.fake.consent = 'allowed';
          const later = Date.now() + 61000;
          Date.now = () => later;
          document.dispatchEvent(new CustomEvent('kontrat:order-showcase-changed'));
        });
        await card.getByRole('button', { name: 'Publicar no portfólio' }).waitFor();
        await shot();
        await card.getByRole('button', { name: 'Publicar no portfólio' }).click();
        await page.getByRole('button', { name: 'Cancelar' }).click();
        await card.getByRole('button', { name: 'Publicar no portfólio' }).click();
        await page.getByRole('button', { name: 'Publicar', exact: true }).click();
        await page.getByText('A foto já está no seu perfil.').waitFor();
        assert.deepStrictEqual(await last(), ['publish', { owner: 'me', order: ORDER, description: 'Pintura da sala' }]);
        await page.getByRole('button', { name: 'Entendi' }).click();
        await card.getByRole('button', { name: 'Publicar no portfólio' }).waitFor({ state: 'detached' });
      } else {
        await card.getByText('O profissional quer mostrar a foto').waitFor();
        assert.strictEqual(await card.getAttribute('data-needs-you'), 'true');
        await shot();
        await card.getByRole('button', { name: 'Permitir foto' }).click();
        await card.getByRole('button', { name: 'Permitir foto' }).waitFor({ state: 'detached' });
        assert.deepStrictEqual(await last(), ['answer_portfolio_photo', { p_order_id: ORDER, p_allow: true }]);
        // Retirar pede confirmação: cancelar não chama o servidor.
        const calls = () => page.evaluate(() => window.calls.length);
        const before = await calls();
        await card.getByRole('button', { name: 'Retirar foto' }).click();
        await page.getByRole('button', { name: 'Cancelar' }).click();
        assert.strictEqual(await calls(), before);
        await shot();
        await card.getByRole('button', { name: 'Retirar foto' }).click();
        await page.getByRole('button', { name: 'Retirar', exact: true }).click();
        await card.getByRole('button', { name: 'Retirar foto' }).waitFor({ state: 'detached' });
        assert.deepStrictEqual(await last(), ['answer_portfolio_photo', { p_order_id: ORDER, p_allow: false }]);
      }
      await page.close();
    }
    console.log('PASS foto do serviço no portfólio');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
