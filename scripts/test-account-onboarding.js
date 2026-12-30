// Primeiro acesso em etapas (CEP, foto e bio), com serviços falsos.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css' };
const home = fs.readFileSync(path.join(root, 'assets/js/pages/home.js'), 'utf8');
const code = fs.readFileSync(path.join(root, 'assets/js/core/error-text.js'), 'utf8') + home.slice(home.indexOf('function initAccountOnboarding'), home.indexOf('function initProfessionalWelcome'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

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
    for (const [name, width, height] of [['cel', 390, 780], ['pc', 1280, 800]]) {
      const page = await browser.newPage({ viewport: { width, height } });
      await page.route('**/*', (route) => (/\.(html|css)(\?|$)/.test(route.request().url()) && route.request().url().includes('127.0.0.1')
        ? route.continue() : route.abort()));
      await page.goto(`http://127.0.0.1:${server.address().port}/inicio.html`);
      await page.evaluate((source) => {
        document.querySelector('[data-doke-document-preloader]')?.remove();
        document.documentElement.removeAttribute('data-auth-guard');
        document.documentElement.classList.remove('doke-mobile-shell-pending');
        document.documentElement.style.visibility = document.body.style.visibility = 'visible';
        window.calls = [];
        window.photoFails = true;
        window.Doke = { services: {
          onboarding: {
            resolveState: async () => ({ shouldShow: true, user: { id: 'u1' }, profile: { displayName: 'Ana', username: 'ana', interests: ['casa'] } }),
            complete: async (payload) => { window.calls.push(['complete', payload]); return {}; }
          },
          postalCode: { lookup: async () => ({ city: 'Salvador', state: 'BA' }), rememberCep: () => {} },
          profile: {
            prepareLocalImage: async () => {
              if (window.photoFails) throw new Error('Sua sessão expirou. Entre novamente.');
              return 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
            },
            updateCurrentProfile: async (patch) => window.calls.push(['photo', patch])
          }
        } };
        new Function(`${source}; initAccountOnboarding(new AbortController().signal);`)();
      }, code);
      const window_ = page.locator('[data-account-onboarding]');
      const next = page.locator('[data-account-onboarding-submit]');
      const skip = page.locator('[data-account-onboarding-skip]');
      const shot = async (step) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `inicio-${step}-${name}.png`) }); };
      await window_.waitFor();
      assert(await skip.isHidden());

      // Sem CEP válido não avança.
      await next.click();
      await page.getByText('Digite um CEP válido').waitFor();
      await page.fill('[name="postalCode"]', '40000000');
      await page.getByText('Salvador').first().waitFor();
      await shot('1');
      await next.click();

      // Foto: o erro aparece e dá para pular ou tentar de novo.
      await page.getByRole('heading', { name: 'Adicione uma foto' }).waitFor();
      assert.strictEqual(await next.textContent(), 'Adicionar foto');
      await shot('2');
      const file = { name: 'a.png', mimeType: 'image/png', buffer: PNG };
      await page.setInputFiles('[data-account-onboarding-file]', file);
      await page.getByText('Sua sessão expirou').waitFor();
      await page.evaluate(() => { window.photoFails = false; });
      await page.setInputFiles('[data-account-onboarding-file]', file);
      await page.waitForFunction(() => window.calls.some((call) => call[0] === 'photo'));
      await page.waitForFunction(() => document.querySelector('[data-account-onboarding-submit]').textContent === 'Continuar');
      await next.click();

      await page.getByRole('heading', { name: 'Fale sobre você' }).waitFor();
      await page.fill('[name="bio"]', 'Gosto de casa arrumada.');
      await shot('3');
      await (name === 'cel' ? next : skip).click();
      await window_.waitFor({ state: 'hidden' });
      const saved = await page.evaluate(() => window.calls.find((call) => call[0] === 'complete')[1]);
      assert.strictEqual(saved.city, 'Salvador');
      assert.deepStrictEqual(saved.interests, ['casa']);
      assert.strictEqual(saved.bio, name === 'cel' ? 'Gosto de casa arrumada.' : '');
      await page.close();
    }
    console.log('PASS primeiro acesso em etapas');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
