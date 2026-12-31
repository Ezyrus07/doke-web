'use strict';
// Tocar em Seguidores ou Seguindo abre a lista; e a chave de privacidade salva junto das outras preferências.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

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
  try {
    for (const width of [390, 1366]) {
      const page = await browser.newPage({ viewport: { width, height: 760 } });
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
      assert.match(await rows.nth(0).innerText(), /@benedito\s+Benedito <b>Silva<\/b>/, 'nome aparece como texto');
      assert.deepEqual(await rows.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href'))), [null, 'perfil.html?id=u2'], 'só profissional abre perfil');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/seguidores-' + width + '.png' });
      await dialog.locator('[data-follow-close]').click();
      assert.equal(await dialog.count(), 0, 'fecha');

      await page.click('[data-follow-list="following"]');
      await dialog.getByText('Esta pessoa não mostra essa lista.').waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await dialog.count(), 0, 'Esc fecha');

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
    console.log("PASS listas de seguidores");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
