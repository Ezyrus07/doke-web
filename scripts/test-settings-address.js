// Endereço em Configurações: ver, salvar, alterar, erro do banco e sem conta. Aberto direto e por dentro do site.
// Páginas reais com um banco de mentira; nada sai deste computador. As regras de acesso são testadas em supabase/tests/118.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const ME = 'aaaaaaa1-1111-4111-8111-111111111111';

const fake = ({ me, address, fail, logged }) => {
  const account = { id: me, name: 'Ana', role: 'client' };
  if (logged) localStorage.setItem('doke.auth.session.v1', JSON.stringify({ user: account, provider: 'supabase', token: 'x', expiresAt: Date.now() + 9e9 }));
  const user = { id: me, email: 'x@exemplo.test', app_metadata: { role: 'client' }, user_metadata: { name: 'Ana' }, created_at: '2026-01-01' };
  const session = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user };
  const tables = {
    users: [{ id: me, name: 'Ana', role: 'client', status: 'active', account_status: 'active', settings: {} }],
    user_profiles: [{ user_id: me, username: 'ana', display_name: 'Ana Souza' }],
    delivery_addresses: address ? [{ user_id: me, ...address }] : []
  };
  window.__log = [];
  const query = (name) => {
    let rows = (tables[name] || []).slice(); let one = false; let write = null;
    const proxy = new Proxy({}, { get: (_t, key) => {
      if (key === 'then') return (ok, no) => {
        if (write && name === 'delivery_addresses') window.__log.push(write);
        const error = fail && name === 'delivery_addresses' && (fail === 'all' || write) ? { message: 'fora do ar' } : null;
        return Promise.resolve({ data: error ? null : one ? rows[0] || null : rows, error }).then(ok, no);
      };
      return (column, value) => {
        if (key === 'insert' || key === 'update') write = [key, column];
        if (key === 'eq' && rows.length && column in rows[0]) rows = rows.filter((row) => String(row[column]) === String(value));
        if (key === 'single' || key === 'maybeSingle') one = true;
        return proxy;
      };
    } });
    return proxy;
  };
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe() {}, track() {}, send() {} };
  const current = logged ? session : null;
  window.supabase = { createClient: () => ({
    auth: { getSession: async () => ({ data: { session: current }, error: null }), getUser: async () => ({ data: { user: logged ? user : null }, error: null }), refreshSession: async () => ({ data: { session: current, user }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    from: query, rpc: () => query('_'), channel: () => channel, removeChannel() {}, functions: { invoke: async () => ({ data: { userId: me, user_id: me, profile: { displayName: 'Ana Souza', username: 'ana' }, user: { id: me, name: 'Ana', role: 'client', settings: {} }, settings: {} }, error: null }) },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) }
  }) };
};

const saved = { recipient: 'Ana Souza', postal_code: '41810000', street: 'Rua A', number: '5', complement: null, district: 'Pituba', city: 'Salvador', state: 'BA' };

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]).slice(1) || 'inicio.html');
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const open = async (data, width = 390, url = 'configuracoes.html?tab=address') => {
    const context = await browser.newContext({ viewport: { width, height: 844 }, locale: 'pt-BR' });
    await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await context.addInitScript(fake, { me: ME, logged: true, ...data });
    const page = await context.newPage();
    await page.goto(base + '/' + url);
    return page;
  };
  const box = (page) => page.locator('[data-settings-address]');
  try {
    // No computador o menu inteiro cabe na tela, sem barra de rolagem; em tela muito baixa ainda dá para rolar, sem a barra.
    for (const [width, height] of [[1536, 718], [1230, 718], [1366, 660], [1366, 630], [1366, 480]]) {
      const page = await open({ address: saved }, width, 'configuracoes.html');
      await page.setViewportSize({ width, height });
      await page.locator('.settings-sidebar__item').first().waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForTimeout(600);
      // O menu mais comprido é o de quem é profissional: todos os itens à mostra.
      await page.evaluate(() => document.querySelectorAll('.settings-sidebar__item, .settings-sidebar__section').forEach((item) => { item.hidden = item.matches('.settings-sidebar__item:not([data-settings-tab])'); }));
      const menu = await page.locator('.settings-sidebar').evaluate((node) => {
        const items = [...node.querySelectorAll('.settings-sidebar__item')].filter((item) => item.getClientRects().length);
        const last = items[items.length - 1];
        const barra = getComputedStyle(node).scrollbarWidth;
        const sobra = node.scrollHeight - node.clientHeight;
        last.scrollIntoView({ block: 'nearest' });
        return { sobra, barra, alcanca: last.getBoundingClientRect().bottom <= window.innerHeight + 1, menor: Math.min(...items.map((item) => item.getBoundingClientRect().height)) };
      });
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/menu-${width}x${height}.png` });
      assert.deepEqual([menu.barra, menu.alcanca, menu.menor >= 40], ['none', true, true], `${width}x${height} ${JSON.stringify(menu)}`);
      if (height >= 660) assert.ok(menu.sobra <= 0, `${width}x${height} menu rola ${JSON.stringify(menu)}`);
      await page.context().close();
    }
    for (const width of [390, 768, 1366]) {
      const page = await open({ address: saved }, width);
      await box(page).getByText('Rua A, 5', { exact: true }).waitFor({ timeout: 15000 });
      // O endereço salvo é um cartão só: quem recebe, rua, bairro e cidade, CEP, e o Alterar dentro dele.
      const salvo = box(page).locator('.delivery-address__saved');
      assert.deepEqual(await salvo.locator('p').allTextContents(), ['Ana Souza', 'Rua A, 5', 'Pituba · Salvador - BA', 'CEP 41810-000']);
      assert.equal(await salvo.getByRole('button', { name: 'Alterar' }).count(), 1);
      assert.notEqual(await salvo.evaluate((node) => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)', 'o cartão se destaca do fundo');
      await page.getByText('Cartões', { exact: true }).waitFor({ state: 'visible' });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'não passa da tela em ' + width);
      if (process.env.SHOTS) await page.locator('.doke-document-preloader').waitFor({ state: 'hidden', timeout: 20000 });
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/endereco-' + width + '.png' });
      await box(page).getByRole('button', { name: 'Alterar' }).click();
      await box(page).getByLabel('Número').fill('22');
      await box(page).getByRole('button', { name: 'Salvar endereço' }).click();
      await box(page).getByText('Rua A, 22', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.__log[0][0]), 'update');
      await page.context().close();
    }
    let page = await open({ address: saved, fail: 'write' });
    await box(page).getByRole('button', { name: 'Alterar' }).click();
    await box(page).getByRole('button', { name: 'Salvar endereço' }).click();
    await box(page).getByRole('alert').filter({ hasText: 'Não foi possível salvar' }).waitFor();
    await page.context().close();

    page = await open({ fail: 'all' });
    await box(page).getByText('Não foi possível carregar o endereço').waitFor({ timeout: 15000 });
    assert.equal(await box(page).locator('form').count(), 0, 'erro ao ler não abre formulário vazio por cima do salvo');
    await page.context().close();

    page = await open({ logged: false });
    await page.waitForTimeout(3000);
    assert.equal(await page.locator('[data-settings-address] form:visible').count(), 0, 'sem conta não há formulário');
    await page.context().close();

    page = await open({ address: saved }, 1366, 'inicio.html');
    await page.waitForTimeout(2500);
    await page.evaluate(() => { window.__mesma = true; return window.DokeNavigate('configuracoes.html?tab=address'); });
    await box(page).getByText('Rua A, 5', { exact: true }).waitFor({ timeout: 15000 });
    assert.equal(await page.evaluate(() => window.__mesma), true, 'navegou sem recarregar');
    await page.context().close();
    // Quem já salvou na conta vê a cidade no topo do Início, sem cadastrar de novo.
    page = await open({ address: saved }, 1366, 'inicio.html');
    await page.waitForFunction(() => document.querySelector('[data-topbar-location-value]')?.textContent.trim() === 'Salvador, BA', null, { timeout: 15000 });
    await page.context().close();
    console.log('PASS endereço em Configurações');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
