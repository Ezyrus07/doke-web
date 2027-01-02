// Confirmar o e-mail: etapa própria, alcançada pelo cadastro e pelo login.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css' };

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
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    // Só a página e os estilos: cada passo carrega o auth.js com um serviço falso.
    await page.route('**/*', (route) => (/\.html|\.css/.test(route.request().url()) && route.request().url().includes('127.0.0.1')
      ? route.continue() : route.abort()));
    const open = async (address) => {
      if (address) await page.goto(`http://127.0.0.1:${server.address().port}/auth/${address}`);
      await page.evaluate(() => {
        window.DokeNavigate = (address) => { window.location.href = address; };
        window.DokeAuth = {
          isEmail: () => true,
          checkUsernameAvailability: async (handle) => ({ available: true, handle }),
          register: async () => ({ pendingConfirmation: true }),
          resendConfirmation: async () => { throw new Error('Espere um minuto antes de pedir outro e-mail.'); },
          signIn: async ({ password }) => {
            throw password === 'certa'
              ? Object.assign(new Error('Confirme seu e-mail antes de entrar.'), { code: 'email_not_confirmed' })
              : Object.assign(new Error('Credenciais inválidas.'), { code: 'invalid_credentials' });
          }
        };
      });
      await page.addScriptTag({ path: path.join(root, 'assets/js/core/error-text.js') });
      await page.addScriptTag({ path: path.join(root, 'assets/js/pages/auth.js') });
    };
    const submit = (form) => page.evaluate((selector) => document.querySelector(selector).requestSubmit(), form);
    const step = page.locator('[data-confirmation-panel]');

    // Cadastro: o formulário sai e fica só a etapa.
    await open('cadastro.html');
    assert(await step.isHidden());
    await page.fill('#usuario-cadastro', 'ana');
    await page.fill('#nome-cadastro', 'Ana');
    await page.fill('#email-cadastro', 'ana@conta.invalid');
    await page.fill('#senha-cadastro', 'Aa1!aaaaaaa');
    await submit('[data-auth-signup]');
    await step.waitFor();
    assert(await page.locator('[data-auth-signup]').isHidden());

    // Reenvio recusado: o motivo aparece.
    await page.locator('[data-confirmation-resend]').dispatchEvent('click');
    await page.getByText('Espere um minuto').waitFor();
    assert(await page.locator('[data-confirmation-resend]').isEnabled());

    // Reenvio aceito: o botão conta o tempo e só então libera.
    await page.clock.install();
    await page.evaluate(() => { window.DokeAuth.resendConfirmation = async () => {}; });
    await page.locator('[data-confirmation-resend]').dispatchEvent('click');
    await page.getByText('Reenviar em 60s').waitFor();
    assert(await page.locator('[data-confirmation-resend]').isDisabled());
    await page.clock.runFor(61000);
    await page.getByRole('button', { name: 'Reenviar e-mail' }).waitFor();
    assert(await page.locator('[data-confirmation-resend]').isEnabled());

    // Senha errada fica no login.
    await open('login.html');
    await page.fill('#email-login', 'ana@conta.invalid');
    await page.fill('#senha-login', 'errada');
    await submit('[data-auth-login]');
    await page.getByText('Credenciais inválidas.').waitFor();
    assert(page.url().endsWith('/login.html'));

    // Conta sem confirmar vai para a etapa, sem o e-mail no endereço.
    await page.fill('#senha-login', 'certa');
    await submit('[data-auth-login]');
    await page.waitForURL('**/cadastro.html?etapa=confirmar');
    await open();
    await step.waitFor();
    assert.strictEqual(await page.locator('[data-confirmation-email]').textContent(), 'ana@conta.invalid');
    console.log('PASS etapa de confirmação de e-mail');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
