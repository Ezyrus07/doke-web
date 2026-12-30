// Anunciar serviço: a revisão mostra o mesmo cartão que o cliente vê, sem nada clicável.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
// A página de verdade, sem os scripts do site.
const FORM = () => fs.readFileSync(path.join(root, 'anunciar-servico.html'), 'utf8')
  .replace(/<script[\s\S]*?<\/script>/g, '')
  .replace(/<section class="doke-document-preloader"[\s\S]*?<\/section>/, '')
  .replace('data-auth-guard="pending"', '');

function fake() {
  window.Doke = { services: { professionalAccess: { can: async () => ({ allowed: true }) } } };
  window.DokePageHydration = { create: () => ({ start() {}, ready() {}, error() {}, getState: () => 'ready' }) };
  window.DokeInitServiceForm = () => ({});
  window.DokeSupabase = { getClient: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } } }) },
    from: () => ({ select() { return this; }, in: async () => ({ data: [{ user_id: 'u', username: 'maria', avatar_url: null }] }) })
  }) };
}

(async () => {
  const server = http.createServer((request, response) => {
    const url = request.url.split('?')[0];
    if (url === '/anunciar-servico.html') { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return response.end(FORM()); }
    const file = path.join(root, decodeURIComponent(url));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.route((u) => !u.href.startsWith(origin), (route) => route.abort());
      await page.goto(origin + '/anunciar-servico.html');
      await page.evaluate(fake);
      for (const script of ['core/service-price.js', 'components/public-service-card.js', 'components/submit-dialog.js', 'pages/anunciar-servico.js']) await page.addScriptTag({ url: origin + '/assets/js/' + script });
      const card = page.locator('[data-review-card] .doke-ad-card');
      await card.waitFor({ state: 'attached' });
      await page.evaluate(() => {
        document.querySelector('[data-post-service-access-pending]').hidden = true;
        document.querySelectorAll('[data-post-service-guard-ready]').forEach((node) => { node.hidden = false; });
        document.querySelectorAll('[data-step-panel]').forEach((panel) => {
          panel.hidden = panel.dataset.stepPanel !== '4';
          panel.classList.toggle('is-active', panel.dataset.stepPanel === '4');
        });
        const set = (selector, value) => {
          const field = document.querySelector(selector);
          field.value = value;
          field.dispatchEvent(new Event('input', { bubbles: true }));
        };
        set('[data-summary-source="title"]', 'Pintura de parede');
        set('[data-summary-source="price"]', '120');
        set('[data-summary-source="region"]', 'Salvador, BA');
      });
      await card.getByText('@maria').waitFor();
      assert.match(await card.textContent(), /Pintura de parede.*@maria.*Salvador, BA.*R\$ 120/s);
      assert.strictEqual(await card.evaluate((node) => node.inert), true);
      assert.strictEqual(await card.locator('[data-service-favorite]').count(), 0);
      assert.match(await page.locator('[data-review-price]').textContent(), /R\$ 120/);
      assert.strictEqual(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (process.env.SHOTS) await page.locator('[data-step-panel="4"]').screenshot({ path: process.env.SHOTS + '/servico-' + width + '.png' });
      // Enviar: a janela gira, termina no visto e só então deixa fechar.
      await page.evaluate(() => {
        const root = document.querySelector('[data-post-service-page]');
        root.querySelectorAll('[required], [minlength]').forEach((node) => { node.removeAttribute('required'); node.removeAttribute('minlength'); });
        root.dataset.existingServiceImage = '/assets/img/kontrat-favicon.png';
        const billing = root.querySelector('[name="billingUnit"]');
        billing.value = [...billing.options].find((option) => option.value).value;
        const day = root.querySelector('[data-availability-day]');
        day.checked = true;
        const times = day.closest('[data-availability-row]').querySelectorAll('[data-availability-time]');
        times[0].value = '08:00';
        times[1].value = '18:00';
        window.Doke.serviceFormExperience = { submit: () => new Promise((done) => { window.finish = done; }) };
      });
      const dialog = page.locator('[data-submit-state]');
      for (let i = 0; i < 5 && !(await dialog.evaluate((node) => node.open)); i += 1) {
        await page.locator('[data-step-next]').click();
      }
      assert.strictEqual(await dialog.locator('.doke-loading-spinner').isVisible(), true);
      assert.strictEqual(await dialog.locator('.doke-success-check').count(), 0);
      await page.evaluate(() => window.finish());
      await dialog.getByText('Anúncio enviado para análise').waitFor();
      assert.strictEqual(await dialog.locator('.doke-success-check').isVisible(), true);
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/servico-enviado-' + width + '.png' });
      await page.keyboard.press('Escape');
      assert.strictEqual(await dialog.evaluate((node) => node.open), false);
      await page.close();
    }
    console.log('Service review card: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
