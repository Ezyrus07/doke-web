'use strict';
// Perfil público pela navegação interna: não recarrega o site e mostra a pessoa certa também na segunda visita.
// Páginas reais, serviços de exemplo; nada sai deste computador.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };

const id = (n) => `aaaaaaa${n}-1111-4111-8111-111111111111`;
const CLIENT = id(1), A = id(2), B = id(3);
const people = [[A, 'a'], [B, 'b']];
// Banco de exemplo: quem olha é um cliente; os dois perfis são de profissionais.
const tables = {
  user_profiles: [{ user_id: CLIENT, username: 'ana', display_name: 'Ana Souza' }, ...people.map(([user_id, k]) => ({ user_id, username: 'pessoa' + k, display_name: 'Pessoa ' + k, bio: 'Apresentação de ' + k, city: 'Santos', state: 'SP' }))],
  public_profile_role_projection: [{ user_id: CLIENT, role: 'client' }, ...people.map(([user_id]) => ({ user_id, role: 'professional' }))],
  public_professional_profile_projection: people.map(([user_id, k]) => ({ user_id, status: 'active', setup_status: 'active', verification_status: 'verified', short_bio: 'Apresentação de ' + k, completed_orders_count: 3 })),
  services: people.map(([user_id, k], n) => ({ id: id(5 + n), external_id: id(5 + n), professional_id: user_id, provider_id: user_id, title: 'Anúncio de ' + k, status: 'active', category: 'Pintura', metadata: { category: 'Pintura' }, created_at: '2026-12-01T12:00:00Z' }))
};

const fake = ({ me, tables }) => {
  localStorage.setItem('doke.auth.session.v1', JSON.stringify({ user: { id: me.id, name: me.name, role: me.role }, provider: 'supabase', token: 'x', expiresAt: Date.now() + 9e9 }));
  const user = { id: me.id, email: 'x@exemplo.test', app_metadata: { role: me.role }, user_metadata: { name: me.name }, created_at: '2026-01-01' };
  const session = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user };
  const query = (name) => {
    let rows = (tables[name] || []).slice(); let one = false;
    const proxy = new Proxy({}, { get: (_t, key) => {
      if (key === 'then') return (ok, no) => new Promise((done) => setTimeout(done, window.__slow || 0)).then(() => ({ data: one ? rows[0] || null : JSON.parse(JSON.stringify(rows)), error: null, count: rows.length })).then(ok, no);
      return (column, value) => {
        if (key === 'eq') (window.__pedidos = window.__pedidos || []).push(name + ' ' + column + ' ' + value);
        if (key === 'eq' && rows.length && column in rows[0]) rows = rows.filter((row) => String(row[column]) === String(value));
        if (key === 'in' && rows.length && column in rows[0]) rows = rows.filter((row) => value.includes(row[column]));
        if (key === 'single' || key === 'maybeSingle') one = true;
        return proxy;
      };
    } });
    return proxy;
  };
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe() {}, track() {}, send() {} };
  const client = {
    auth: { getSession: async () => ({ data: { session }, error: null }), getUser: async () => ({ data: { user }, error: null }), refreshSession: async () => ({ data: { session, user }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    from: query, rpc: (name, args) => { (window.__pedidos = window.__pedidos || []).push('rpc ' + name + ' ' + Object.values(args || {}).join(' ')); return query('_'); }, channel: () => channel, removeChannel() {}, functions: { invoke: async () => ({ data: null, error: null }) },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) }
  };
  window.supabase = { createClient: () => client };

};

// Espera a tela parar de mudar, em vez de um tempo fixo.
const settle = async (page) => {
  let last = null;
  let same = 0;
  for (let turn = 0; turn < 150 && same < 3; turn += 1) {
    await page.waitForTimeout(100);
    const now = await page.evaluate(() => {
      const busy = [...document.querySelectorAll('[class*="skeleton"], [data-profile-hydration-skeleton]')].some((node) => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
      return busy ? null : document.body.innerText + location.href;
    });
    same = now !== null && now === last ? same + 1 : 0;
    last = now;
  }
};

(async () => {
  const server = http.createServer((request, response) => {
    const relative = decodeURIComponent(request.url.split('?')[0]).replace(/^\//, '') || 'inicio.html';
    const file = path.join(root, relative);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const ids = { a: A, b: B };
  const [width, height] = (process.env.TELA || '390x844').split('x').map(Number);
  try {
    const context = await browser.newContext({ viewport: { width, height }, locale: 'pt-BR' });
    await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await context.addInitScript(fake, { me: { id: CLIENT, name: 'Ana', role: 'client' }, tables });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const visibleText = (target) => target.evaluate(() => document.querySelector('[data-state-boundary="perfil"]').innerText.replace(/[ \t]+/g, ' ').replace(/\n+/g, '\n').trim());
    const layout = (target) => target.evaluate(() => [...document.querySelectorAll('[data-state-boundary="perfil"] :is(h1, h2, a, button, img, article, section, dl)')].filter((node) => node.offsetParent !== null).map((node) => { const r = node.getBoundingClientRect(); return [node.tagName, String(node.className).split(' ')[0], Math.round(r.x), Math.round(r.width), Math.round(r.height)].join(' '); }));
    // As abas do perfil são atalhos para as partes da própria página (no celular, parte fica em "Mais").
    const tabs = async (target) => {
      const out = [];
      const items = target.locator('[data-state-boundary="perfil"] a.profile-tabs__item');
      const count = await items.count();
      for (let index = 0; index < count; index += 1) {
        const before = await target.evaluate(() => { window.scrollTo({ top: 200, behavior: 'instant' }); return Math.round(window.scrollY); });
        await items.nth(index).evaluate((link) => link.click());
        await target.waitForTimeout(150);
        assert.equal(await target.evaluate(() => Math.round(window.scrollY)), before, 'trocar de área não move a tela');
        out.push(await target.evaluate(() => [location.pathname + location.search + location.hash, window.__mesmaPagina === true || !window.__comparaPagina, Boolean(document.getElementById(location.hash.slice(1)))].join(' ')));
      }
      await target.evaluate(() => history.replaceState(history.state, '', location.pathname + location.search));
      return out;
    };
    // Tudo o que as partes do perfil pedem ao banco sobre aquela pessoa.
    const askedAbout = (target, who) => target.evaluate((person) => [...new Set((window.__pedidos || []).filter((call) => call.includes(person)))].sort(), ids[who]);
    const forget = (target) => target.evaluate(() => { window.__pedidos = []; });
    const directCalls = {};
    const directLayout = {};
    const directTabs = {};
    const direct = {};
    for (const who of ['a', 'b']) {
      const fresh = await context.newPage();
      await fresh.goto(base + '/perfil.html?id=' + ids[who]);
      await settle(fresh);
      direct[who] = await visibleText(fresh);
      if (process.env.VERBOSE) console.log(direct[who]);
      assert(direct[who].includes('@pessoa' + who) && direct[who].includes('Anúncio de ' + who), 'aberto direto mostra o perfil ' + who + ': ' + direct[who].slice(0, 200));
      // Ao lado do nome vai a área da pessoa, com o desenho; o selo de verificação saiu.
      assert.equal((await fresh.locator('[data-profile-category]').innerText()).trim(), 'Pintura', 'categoria ao lado do nome');
      assert((await fresh.getAttribute('[data-profile-category] img', 'src')).includes('categorias/pintura.webp'), 'desenho da categoria');
      assert(!direct[who].includes('Identidade verificada'), 'sem o selo de verificação no topo');
      directCalls[who] = await askedAbout(fresh, who);
      if (process.env.VERBOSE) console.log(directCalls[who]);
      directLayout[who] = await layout(fresh);
      directTabs[who] = await tabs(fresh);
      await fresh.close();
    }
    await page.goto(base + '/inicio.html');
    await settle(page);
    await page.evaluate(() => { window.__mesmaPagina = true; });

    const visit = async (href) => {
      await page.evaluate((target) => window.DokeNavigate(target), href);
      await settle(page);
      return page.evaluate(() => {
        const text = (selector) => (document.querySelector(selector) || {}).textContent || '';
        return {
          samePage: window.__mesmaPagina === true,
          path: location.pathname + location.search,
          name: text('[data-public-professional-name]').trim(),
          bio: text('[data-public-professional-bio]').trim(),
          state: (document.querySelector('[data-state-boundary="perfil"]') || { dataset: {} }).dataset.viewState,
          ads: [...document.querySelectorAll('[data-state-boundary="perfil"] .doke-ad-card__title')].map((node) => node.textContent),
          skeleton: [...document.querySelectorAll('[data-profile-hydration-skeleton]')].some((node) => node.offsetParent !== null)
        };
      });
    };

    for (const [who, step] of [['a', 'primeira visita'], ['b', 'segunda visita, outra pessoa'], ['a', 'terceira visita']]) {
      await forget(page);
      const seen = await visit('perfil.html?id=' + ids[who]);
      const calls = await askedAbout(page, who);
      assert.deepEqual(directCalls[who].filter((call) => !calls.includes(call)), [], step + ': todas as partes buscam os dados desta pessoa');
      assert.equal(seen.samePage, true, step + ': o site não recarrega');
      assert.equal(seen.name, '@pessoa' + who, step);
      assert.equal(seen.bio, 'Apresentação de ' + who, step);
      assert.equal(seen.state, 'ready', step);
      assert.equal(seen.skeleton, false, step + ': o esqueleto sai');
      assert.deepEqual(seen.ads, ['Anúncio de ' + who], step);
      assert.equal(await visibleText(page), direct[who], step + ': igual a abrir direto');
      assert.deepEqual(await layout(page), directLayout[who], step + ': mesmo desenho');
      assert.deepEqual(await tabs(page), directTabs[who], step + ': mesmas abas');
      await visit('inicio.html');
    }
    // Com o banco demorando, o esqueleto aparece em vez de uma tela em branco.
    await page.evaluate(() => { window.__slow = 2500; });
    await page.evaluate((target) => window.DokeNavigate(target), 'perfil.html?id=' + B);
    await page.waitForFunction(() => { const skeleton = document.querySelector('[data-profile-hydration-skeleton]'); return location.pathname.endsWith('perfil.html') && skeleton && skeleton.getBoundingClientRect().height > 300; }, null, { timeout: 2400, polling: 50 }).catch(() => { throw new Error('o esqueleto não apareceu enquanto o perfil carregava'); });
    // Quando o esqueleto sai, o nome já é o desta pessoa (mesmo num perfil já visitado).
    await page.waitForFunction(() => document.querySelector('[data-profile-hydration-skeleton]').hidden, null, { timeout: 15000, polling: 50 });
    assert.equal((await page.locator('[data-public-professional-name]').innerText()).trim(), '@pessoab', 'nada genérico no lugar do perfil');
    await page.evaluate(() => { window.__slow = 0; });
    await settle(page);
    await visit('inicio.html');

    // De um perfil direto para outro, sem passar por outra página.
    await visit('perfil.html?id=' + A);
    await visit('perfil.html?id=' + B);
    assert.equal(await visibleText(page), direct.b, 'de um perfil para outro');
    // O pedido de orçamento abre depois de navegar.
    await page.locator('[data-state-boundary="perfil"] [data-profile-primary-action]').click();
    await page.locator('.budget-wizard-dialog').waitFor({ state: 'visible', timeout: 8000 });
    assert((await page.locator('.budget-wizard-dialog').innerText()).includes('Anúncio de b'), 'orçamento do anúncio desta pessoa');

    // Quem abriu o site já num perfil, saiu e voltou pelo botão do navegador.
    await page.goto(base + '/perfil.html?id=' + A);
    await settle(page);
    await page.evaluate(() => { window.__mesmaPagina = true; });
    await visit('inicio.html');
    await visit('perfil.html?id=' + B);
    assert.equal(await visibleText(page), direct.b, 'aberto num perfil: o outro perfil');
    await visit('inicio.html');
    for (const [steps, who] of [[1, 'b'], [2, 'a']]) {
      await page.evaluate((count) => history.go(-count), steps);
      await settle(page);
      assert.equal(await page.evaluate(() => window.__mesmaPagina === true), true, 'voltar não recarrega');
      assert.equal(await visibleText(page), direct[who], 'voltar mostra o perfil ' + who);
    }
    // Um perfil que não existe avisa e não atrapalha o próximo.
    await visit('inicio.html');
    const missing = await visit('perfil.html?id=' + id(9));
    assert.equal(missing.samePage, true);
    assert(/Perfil não encontrado|Não foi possível/.test(await page.locator('[data-state-boundary="perfil"]').innerText()), 'avisa que não há perfil');
    await visit('inicio.html');
    await visit('perfil.html?id=' + A);
    assert.equal(await visibleText(page), direct.a, 'depois do aviso, o perfil abre certo');

    // Numa tela alta as áreas curtas encolhem a página; mesmo assim a tela fica onde está.
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.goto(base + '/perfil.html?id=' + A);
    await settle(page);
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    const bottom = await page.evaluate(() => Math.round(window.scrollY));
    const areas = page.locator('[data-state-boundary="perfil"] a.profile-tabs__item');
    for (let index = 0; index < await areas.count(); index += 1) {
      await areas.nth(index).evaluate((link) => link.click());
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => Math.round(window.scrollY)), bottom, 'tela alta: trocar de área não puxa a tela (' + index + ')');
    }
    // Com a página no alto e clique de mouse, a área só aparece depois do clique: o salto vinha atrasado.
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(base + '/perfil.html?id=' + A);
    await settle(page);
    for (let index = 0; index < await areas.count(); index += 1) {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.waitForTimeout(100);
      await areas.nth(index).click();
      await page.waitForTimeout(350);
      assert.equal(await page.evaluate(() => Math.round(window.scrollY)), 0, 'página no alto: trocar de área não desce a tela (' + index + ')');
    }
    await page.setViewportSize({ width, height });

    // Sair do perfil não deixa o estilo dele nas outras telas.
    const chrome = (target) => target.evaluate(() => [...document.querySelectorAll('body > *, main > *, main h1, main h2')].filter((node) => node.getClientRects().length && !/SCRIPT|STYLE/.test(node.tagName) && !/sr-only|toast|preloader|overlay|dialog|modal/i.test(node.className)).map((node) => { const r = node.getBoundingClientRect(); return [node.tagName, String(node.className).split(' ')[0], Math.round(r.x), Math.round(r.width)].join(' '); }));
    for (const other of ['pedidos.html', 'inicio.html']) {
      const fresh = await context.newPage();
      await fresh.goto(base + '/' + other);
      await settle(fresh);
      const expected = await chrome(fresh);
      await fresh.close();
      await page.goto(base + '/inicio.html');
      await settle(page);
      await visit('perfil.html?id=' + A);
      await visit(other);
      const seen = await chrome(page);
      assert.deepEqual(expected.filter((item) => !seen.includes(item)), [], 'depois do perfil, ' + other + ' fica como sempre');
    }
    assert(directTabs.a.length > 3, 'o perfil tem as abas');
    assert.deepEqual(errors, [], 'sem erro de script');
    console.log('PASS public profile internal navigation');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
