'use strict';
// Tocar em Seguidores ou Seguindo abre a lista; e a chave de privacidade salva junto das outras preferências.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit, devices } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const ORIGIN = 'http://kontrat-qa.test';
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

(async () => {
  const profile = read('perfil.html');
  const settings = read('configuracoes.html');
  ['followers', 'following'].forEach((kind) => assert.match(profile, new RegExp('data-follow-list="' + kind + '"'), 'o número abre a lista ' + kind));
  assert.ok(!/data-follow-list="jobs"/.test(profile), 'Trabalhos não abre nada');
  assert.ok(profile.includes('assets/js/components/follow-list.js') && profile.includes('assets/css/components/follow-list.css'), 'perfil carrega a lista');
  assert.match(settings, /data-settings-follow-lists/, 'chave em Privacidade');
  assert.match(read('assets/js/pages/configuracoes.js'), /followLists/, 'a chave salva em privacy.followLists');

  const browser = await chromium.launch();
  const safari = await webkit.launch();
  try {
    for (const width of [390, 1366]) {
      // No celular é o motor do iPhone, que desenha o contorno de foco de outro jeito.
      const page = width < 600 ? await safari.newPage({ ...devices['iPhone 13'] }) : await browser.newPage({ viewport: { width, height: 760 } });
      const ring = () => page.evaluate(() => [document.activeElement, document.querySelector('.follow-list .doke-system-dialog__surface')]
        .filter((node) => node && node !== document.body && getComputedStyle(node).outlineStyle !== 'none' && parseFloat(getComputedStyle(node).outlineWidth) > 0)
        .map((node) => node.tagName + '.' + node.className));
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === '/lista') return route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/assets/css/core/tokens.css"><link rel="stylesheet" href="/assets/css/components/overlays/system-dialog.css"><link rel="stylesheet" href="/assets/css/components/follow-list.css"><button data-follow-list="followers">Seguidores</button><button data-follow-list="following">Seguindo</button><script src="/assets/js/components/follow-list.js"></script>` });
        const file = path.resolve(ROOT, url.pathname.slice(1));
        if (url.origin !== ORIGIN || !file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) return route.abort();
        return route.fulfill({ path: file });
      });
      await page.goto(ORIGIN + '/lista');
      await page.evaluate(() => {
        window.answers = {
          followers: { visible: true, people: [
            { user_id: 'u1', username: 'benedito', display_name: 'Benedito <b>Silva</b>', avatar_url: '', professional: false },
            { user_id: 'u2', username: 'profissionalteste1', display_name: 'Profissional Teste', avatar_url: '', professional: true }
          ] },
          following: { visible: false, people: [] }
        };
        window.DokeFollowsRepository = { list: async (id, kind) => { if (window.fail) throw new Error('QA'); return window.answers[kind]; } };
        window.DokeFollowList.bind('dono');
      });
      const dialog = page.locator('.follow-list');
      const rows = dialog.locator('.follow-list__person');

      await page.click('[data-follow-list="followers"]');
      await rows.nth(1).waitFor();
      assert.equal(await dialog.locator('.doke-system-dialog__title').innerText(), 'Seguidores');
      assert.equal(await rows.count(), 2);
      assert.equal(await page.evaluate(() => document.activeElement.hasAttribute('data-follow-close')), false, 'o X não abre com contorno');
      assert.deepEqual(await ring(), [], 'abrir não desenha contorno azul na janela');
      assert.match(await rows.nth(0).innerText(), /@benedito\s+Benedito <b>Silva<\/b>/, 'nome aparece como texto');
      assert.deepEqual(await rows.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href'))), [null, 'perfil.html?id=u2'], 'só profissional abre perfil');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/seguidores-' + width + '.png' });
      await dialog.locator('[data-follow-close]').click();
      assert.equal(await dialog.count(), 0, 'fecha');
      assert.deepEqual(await ring(), [], 'fechar não deixa contorno azul em Seguidores');
      // Quem usa o teclado volta para o mesmo botão.
      await page.focus('[data-follow-list="followers"]');
      await page.keyboard.press('Enter');
      await rows.nth(1).waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-follow-list')), 'followers', 'teclado volta ao botão');

      await page.click('[data-follow-list="following"]');
      await dialog.getByText('Esta pessoa não mostra essa lista.').waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached', timeout: 5000 });

      await page.evaluate(() => { window.answers.following = { visible: true, people: [] }; });
      await page.click('[data-follow-list="following"]');
      await dialog.getByText('Ninguém ainda.').waitFor();
      await dialog.locator('[data-follow-close]').click();

      await page.evaluate(() => { window.fail = true; });
      await page.click('[data-follow-list="followers"]');
      await dialog.getByText('Não foi possível carregar agora. Tente novamente.').waitFor();
      assert.deepEqual(errors, []);
      await page.close();
    }
    // A chave salva na hora, sem desfazer a outra preferência, e volta se o servidor recusar.
    const source = read("assets/js/pages/configuracoes.js").replace(/\r\n/g, "\n");
    const block = source.slice(source.indexOf("  // As chaves de privacidade"), source.indexOf("  const loadWorkspace = () => {"));
    const page = await browser.newPage();
    await page.setContent("<input type=checkbox data-settings-searchable><p data-settings-searchable-feedback></p><input type=checkbox data-settings-follow-lists><p data-settings-follow-lists-feedback></p>");
    await page.evaluate((code) => {
      window.sent = [];
      window.Doke = { services: { profile: { updateCurrentSettings: async (change) => { if (window.fail) throw new Error("QA"); window.sent.push(change); return change; } } } };
      new Function("signal", code + "renderPrivacy({ privacy: { searchable: false } });")(new AbortController().signal);
    }, block);
    const toggle = page.locator("[data-settings-follow-lists]");
    assert.deepEqual([await page.isChecked("[data-settings-searchable]"), await toggle.isChecked()], [false, true], "ligada quando nunca foi escolhida");
    await toggle.click();
    await page.getByText("Salvo.").waitFor();
    assert.deepEqual(await page.evaluate(() => window.sent), [{ privacy: { searchable: false, followLists: false } }]);
    await page.evaluate(() => { window.fail = true; });
    await toggle.click();
    await page.getByText("Não foi possível salvar. Tente novamente.").waitFor();
    assert.equal(await toggle.isChecked(), false, "volta ao que está salvo");
    // No próprio perfil os números também abrem a janela.
    const root = path.join(__dirname, '..');
    const server = require('node:http').createServer((request, response) => {
      const file = path.join(root, decodeURIComponent(request.url.split('?')[0]).slice(1));
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
      response.writeHead(200, { 'content-type': { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' }[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(response);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const settings = fs.readFileSync(path.join(__dirname, 'test-settings-address.js'), 'utf8').replace(/\r\n/g, '\n');
    const fake = new Function('return (' + settings.slice(settings.indexOf('const fake = ') + 13, settings.indexOf('\nconst saved = ')).trim().replace(/;$/, '').replace(/'client'/g, "'professional'").replace('user_profiles:', "professional_profiles: [{ user_id: me, setup_status: 'active', status: 'active', verification_status: 'verified', payload: {}, stats: {} }], user_profiles:") + ')')();
    try {
      for (const width of [390, 1366]) {
        const context = await browser.newContext({ viewport: { width, height: 800 } });
        await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
        await context.addInitScript(fake, { me: '11111111-1111-4111-8111-111111111111', logged: true });
        const own = await context.newPage();
        await own.goto(base + '/perfil-profissional.html');
        await own.waitForFunction(() => document.querySelector('[data-follow-list="followers"]')?.onclick && window.DokeFollowsRepository);
        await own.evaluate(() => { window.DokeFollowsRepository = { list: async () => ({ visible: true, people: [] }) }; });
        for (const [kind, title] of [['followers', 'Seguidores'], ['following', 'Seguindo']]) {
          await own.evaluate((key) => document.querySelector('[data-follow-list="' + key + '"]').click(), kind);
          await own.locator('dialog.follow-list').getByRole('heading', { name: title }).waitFor();
          await own.locator('dialog.follow-list').getByText('Ninguém ainda.').waitFor();
          await own.locator('dialog.follow-list [data-follow-close]').click();
        }
        await context.close();
      }
    } finally {
      server.close();
      server.closeAllConnections();
    }
    console.log("PASS listas de seguidores");
  } finally {
    await browser.close();
    await safari.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
