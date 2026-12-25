// Desativar e excluir a conta: as telas de verdade, com um servidor falso.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript; charset=utf-8' };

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
    const page = await browser.newPage({ viewport: { width: 390, height: 1400 } });
    // Só a página e os estilos: os scripts do site ficam de fora (por isso a janela alta, sem rolagem).
    await page.route('**/*', (route) => (/\.(html|css)(\?|$)/.test(route.request().url()) && route.request().url().includes('127.0.0.1')
      ? route.continue() : route.abort()));
    await page.goto(`http://127.0.0.1:${server.address().port}/configuracoes.html`);
    await page.evaluate(() => {
      document.querySelectorAll('[hidden]').forEach((node) => {
        if (node.matches('[data-settings-panel="privacy"], [data-settings-panels]')) { node.hidden = false; node.removeAttribute('inert'); node.removeAttribute('aria-hidden'); }
      });
      document.querySelectorAll('.settings-panel').forEach((node) => { node.hidden = node.dataset.settingsPanel !== 'privacy'; node.classList.toggle('is-active', !node.hidden); });
      document.querySelectorAll('[data-doke-document-preloader]').forEach((node) => node.remove());
      // A página fica oculta até os scripts dela rodarem e, no celular, abre no menu.
      document.body.classList.remove('settings-mobile-menu-mode', 'settings-narrow-menu-mode');
      document.body.classList.add('settings-narrow-panel-mode');
      document.documentElement.removeAttribute('data-auth-guard');
      document.documentElement.classList.remove('doke-mobile-shell-pending');
      document.documentElement.style.visibility = 'visible';
      document.body.style.visibility = 'visible';
      document.querySelectorAll('.settings-card, .settings-card *').forEach((node) => { Object.assign(node.style, { visibility: 'visible', pointerEvents: 'auto' }); });
      window.calls = [];
      window.fake = { deactivate: [], delete: [], rpcError: null, password: 'certa' };
      const rpc = async (name, params) => {
        window.calls.push([name, params]);
        if (name === 'get_account_closure_state') return { data: { status: 'active', deactivateBlockers: window.fake.deactivate, deleteBlockers: window.fake.delete } };
        if (name === 'list_closed_account_files') return { data: [{ bucket: 'profile-media', path: 'u1/a.png' }, { bucket: 'service-media', path: 'u1/s/1.png' }] };
        return window.fake.rpcError ? { error: window.fake.rpcError } : { data: {} };
      };
      window.DokeSupabase = { getClient: () => ({
        rpc,
        auth: {
          getUser: async () => ({ data: { user: { email: 'ana@conta.invalid' } } }),
          signInWithPassword: async ({ password }) => (password === window.fake.password ? {} : { error: { status: 400 } })
        },
        storage: { from: () => ({ remove: async (files) => { window.calls.push(['remove', files]); } }) }
      }) };
      window.DokeAuth = { logout: async () => window.calls.push(['logout']) };
    });
    await page.addScriptTag({ path: path.join(root, 'assets/js/ui/system-dialog.js') });
    await page.addScriptTag({ path: path.join(root, 'assets/js/pages/account-closure.js') });
    const names = () => page.evaluate(() => window.calls.map((call) => call[0]));
    const reset = (changes) => page.evaluate((value) => { window.calls = []; Object.assign(window.fake, value); }, changes);
    const shots = process.env.SHOTS;
    const deactivate = page.locator('[data-account-closure="deactivate"]');
    const remove = page.locator('[data-account-closure="delete"]');
    const dialog = page.locator('.doke-system-dialog:visible').last();
    if (shots) await page.screenshot({ path: path.join(shots, 'conta-botoes.png'), fullPage: true });

    // Cancelar não faz nada.
    await deactivate.click();
    await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
    assert.deepStrictEqual(await names(), ['get_account_closure_state']);

    // Sucesso: desativa e sai.
    await reset({});
    await deactivate.click();
    await dialog.getByRole('button', { name: 'Desativar', exact: true }).click();
    await page.getByRole('button', { name: 'Entendi' }).click();
    await page.waitForFunction(() => window.calls.some((call) => call[0] === 'logout'));
    assert.deepStrictEqual(await names(), ['get_account_closure_state', 'deactivate_my_account', 'logout']);

    // Bloqueio: explica o motivo e não abre a exclusão.
    await reset({ delete: ['open_orders', 'wallet_balance'] });
    await remove.click();
    await page.getByText('há pedido em andamento; há saldo ou saque pendente na Carteira').waitFor();
    await page.getByRole('button', { name: 'Entendi' }).click();
    assert.deepStrictEqual(await names(), ['get_account_closure_state']);

    // Excluir só libera com a frase certa e uma senha.
    await reset({ delete: [] });
    await remove.click();
    const submit = dialog.getByRole('button', { name: 'Excluir conta' });
    assert(await submit.isDisabled());
    await dialog.locator('[name="phrase"]').fill('excluir');
    await dialog.locator('[name="password"]').fill('errada');
    assert(await submit.isDisabled());
    await dialog.locator('[name="phrase"]').fill('Excluir minha conta');
    if (shots) await page.screenshot({ path: path.join(shots, 'conta-excluir.png') });
    await submit.click();
    await page.getByText('Senha incorreta.').waitFor();
    assert(!(await names()).includes('delete_my_account'));

    // Sem permissão: o servidor recusa e a janela continua aberta, sem apagar foto.
    await reset({ rpcError: { message: 'DOKE_ACCOUNT_CLOSURE_FORBIDDEN' } });
    await dialog.locator('[name="password"]').fill('certa');
    await submit.click();
    await page.getByText('Fale com o suporte.').waitFor();
    assert(!(await names()).includes('list_closed_account_files'));

    await reset({ rpcError: null });
    await dialog.locator('[name="password"]').fill('certa');
    await submit.click();
    await page.getByRole('button', { name: 'Entendi' }).click();
    await page.waitForFunction(() => window.calls.some((call) => call[0] === 'logout'));
    assert.deepStrictEqual(await names(), ['delete_my_account', 'list_closed_account_files', 'remove', 'remove', 'logout']);
    // Entrar de novo reativa a conta desativada; numa conta comum nada muda.
    const login = await browser.newPage();
    await login.goto(`http://127.0.0.1:${server.address().port}/sem-pagina`);
    await login.addScriptTag({ content: `
      window.DOKE_SUPABASE_CONFIG = { url: 'https://x.test', anonKey: 'publica' };
      window.Doke = { session: { getSession: () => null, write: (value) => value } };
      window.DokeSupabase = { getClient: () => ({
        rpc: async (name) => ({ data: { reactivated: name === 'reactivate_my_account' && window.deactivated } }),
        auth: { signInWithPassword: async () => ({ data: { session: { user: { id: 'u1', email: 'ana@conta.invalid' } } } }), onAuthStateChange: () => ({ data: {} }), getSession: async () => ({ data: {} }) }
      }) };` });
    await login.addScriptTag({ path: path.join(root, 'assets/js/services/auth-service.js') });
    const enter = (deactivated) => login.evaluate(async (value) => {
      window.deactivated = value;
      return (await window.DokeAuth.signIn({ login: 'ana@conta.invalid', password: 'certa' })).reactivated === true;
    }, deactivated);
    assert.strictEqual(await enter(true), true);
    assert.strictEqual(await enter(false), false);
    console.log('PASS desativar e excluir conta');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
