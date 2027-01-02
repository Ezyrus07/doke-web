// Telas do celular (motor do iPhone): aviso, busca da Ajuda, produto indisponível e carregamento. Banco de mentira.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { webkit, devices } = require('playwright');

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

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]).slice(1) || 'inicio.html');
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await webkit.launch();
  const open = async (url, semScript) => {
    const context = await browser.newContext({ ...devices['iPhone 13'], locale: 'pt-BR' });
    await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    if (semScript) await context.route(semScript, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await context.addInitScript(fake, { me: ME, logged: true });
    const page = await context.newPage();
    await page.goto(base + '/' + url);
    return page;
  };
  try {
    // Aviso em janela: nenhum botão nasce com contorno, e Enter continua confirmando.
    let page = await open('ajuda.html');
    await page.waitForFunction(() => window.DokeDialog);
    await page.evaluate(() => { window.DokeDialog.alert('Teste').then(() => { window.__ok = true; }); });
    await page.waitForSelector('[data-doke-dialog-confirm]', { state: 'visible' });
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.activeElement.hasAttribute('data-doke-dialog-confirm')), false, 'o botão do aviso não abre com contorno');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__ok);

    // Ajuda: a lupa fica à esquerda, sem bolinha azul, como nas outras buscas.
    const lupa = await page.evaluate(() => {
      const button = document.querySelector('.help-center-search .doke-search-pill__button'), input = document.querySelector('.help-center-search input');
      return { antes: button.getBoundingClientRect().left < input.getBoundingClientRect().left + 30, fundo: getComputedStyle(button).backgroundColor };
    });
    assert.deepEqual(lupa, { antes: true, fundo: 'rgba(0, 0, 0, 0)' }, 'busca da Ajuda no padrão');

    // Internet lenta: o aviso de erro por demora sai quando os dados chegam; erro de verdade continua.
    const demora = await page.evaluate(async () => {
      const tentar = async (deVerdade) => {
        const box = document.createElement('div');
        box.innerHTML = '<p data-e hidden>erro</p><div data-r hidden>pronto</div>';
        document.body.append(box);
        const carga = window.DokePageHydration.create({ page: 'teste', root: box, readySelectors: '[data-r]', errorSelectors: '[data-e]', skeletonMode: 'never', maxDuration: 50 });
        carga.start();
        if (deVerdade) carga.error(new Error('falhou'));
        await new Promise((done) => setTimeout(done, 200));
        carga.ready({ hasItems: true });
        await new Promise((done) => setTimeout(done, 300));
        return [box.querySelector('[data-e]').hidden, box.querySelector('[data-r]').hidden];
      };
      return { lenta: await tentar(false), falha: await tentar(true) };
    });
    assert.deepEqual(demora, { lenta: [true, false], falha: [false, true] }, 'demora se recupera sozinha');
    await page.context().close();

    // Produto que saiu do ar: diz o que houve e leva a outros produtos.
    page = await open('produto.html?id=' + ME);
    await page.getByText('Este produto não está disponível.').waitFor({ timeout: 15000 });
    assert.equal(await page.locator('[data-view-status] a[href="produtos.html"]').count(), 1, 'há para onde ir');
    await page.context().close();

    // Vender produto: o carregamento não mostra um título que a tela pronta não tem.
    page = await open('vender-produto.html');
    await page.waitForSelector('.doke-page-hydration-skeleton__intro', { state: 'attached' });
    assert.equal(await page.locator('.doke-page-hydration-skeleton__intro:visible').count(), 0, 'carregamento sem título a mais');
    await page.context().close();
    // O aviso de acesso profissional recebe o foco sem ganhar risco em volta.
    // Sem o controlador da página, o quadro fica parado onde está (sem redirecionar quem não é profissional).
    page = await open('anunciar-servico.html', /pages\/anunciar-servico\.js/);
    const aviso = page.locator('[data-post-service-guard-error]');
    await aviso.waitFor({ state: 'attached' });
    await page.waitForTimeout(1500);
    await page.waitForTimeout(300);
    assert.equal(await aviso.evaluate((node) => (node.hidden = false, node.focus(), getComputedStyle(node).outlineStyle)), 'none', 'aviso sem risco');
    await page.context().close();
    // Padrão no celular: quadros com o mesmo canto, botão redondo nos cadastros e nada encostado na lateral.
    const canto = async (url, seletor) => {
      const tela = await open(url);
      const alvo = tela.locator(seletor).first();
      await alvo.waitFor({ state: 'visible', timeout: 20000 });
      const medida = await alvo.evaluate((node) => ({ canto: parseFloat(getComputedStyle(node).borderTopLeftRadius), letra: parseFloat(getComputedStyle(node).fontSize), esquerda: node.getBoundingClientRect().left }));
      await tela.context().close();
      return medida;
    };
    assert.equal((await canto('carteira.html', '.wallet-hero')).canto, 16, 'saldo');
    assert.equal((await canto('carteira.html', '.wallet-panel:not([hidden])')).canto, 16, 'movimentações');
    assert.equal((await canto('meu-perfil.html', '.profile-surface-card')).canto, 16, 'quadro do perfil');
    assert.equal((await canto('meu-perfil.html', '.profile-hero')).canto, 16, 'topo do perfil');
    assert.equal((await canto('comunidade.html', '.communities-empty-v2')).canto, 16, 'quadro vazio de comunidades');
    const botao = await canto('tornar-profissional.html', '.become-pro-actions .doke-btn--primary');
    assert.ok(botao.canto >= 22 && botao.letra >= 15, 'botão do cadastro como os outros: ' + JSON.stringify(botao));
    assert.ok((await canto('detalhe-anuncio.html', '.detalhe-anuncio-page .doke-empty-state:not([hidden])')).esquerda >= 12, 'anúncio não encontrado sem encostar');
    // Sem o rodapé grande no celular: o fim da tela respeita a barra de baixo, e termos e privacidade continuam à mão.
    for (const url of ['inicio.html', 'detalhe-anuncio.html']) {
      const tela = await open(url);
      await tela.waitForSelector('footer.home-footer, footer.doke-public-footer', { state: 'attached' });
      await tela.waitForFunction(() => document.body.classList.contains('doke-mobile-shell-mounted'));
      assert.equal(await tela.locator('footer.home-footer:visible, footer.doke-public-footer:visible').count(), 0, url + ' sem rodapé');
      assert.ok(await tela.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom)) >= 60, url + ' com folga para a barra de baixo');
      await tela.context().close();
    }
    const ajustes = await open('configuracoes.html');
    for (const destino of ['termos.html', 'privacidade.html']) assert.equal(await ajustes.locator('[data-settings-panel="shortcuts"] a[href="' + destino + '"]').count(), 1, destino);
    await ajustes.context().close();
    console.log('PASS telas do celular');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
})().catch((error) => { console.error(error); process.exit(1); });
