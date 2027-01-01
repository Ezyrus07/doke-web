'use strict';
// No próprio perfil profissional, mostra quanto falta e leva ao próximo passo.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
const settings = read('scripts/test-settings-address.js');
const ME = '11111111-1111-4111-8111-111111111111';
const fake = new Function('return (' + settings.slice(settings.indexOf('const fake = ') + 13, settings.indexOf('\nconst saved = ')).trim().replace(/;$/, '') + ')')();
const professional = new Function('return (' + String(fake).replace(/'client'/g, "'professional'")
  .replace('user_profiles:', "professional_profiles: [{ user_id: me, setup_status: 'active', status: 'active', verification_status: 'verified', payload: {}, stats: {} }], user_profiles:") + ')')();
const OTHER = '33333333-3333-4333-8333-333333333333';
// Uma segunda profissional, para ver o perfil como visitante.
const visited = new Function('return (' + String(professional)
  .replace('professional_profiles: [', "professional_profiles: [{ user_id: '" + OTHER + "', setup_status: 'active', status: 'active', verification_status: 'verified', payload: {}, stats: {} }, ")
  .replace('user_profiles: [', "public_profile_role_projection: [{ user_id: '" + OTHER + "', username: 'bia', display_name: 'Bia Lima', role: 'professional' }], public_professional_profile_projection: [{ user_id: '" + OTHER + "', status: 'active', verification_status: 'verified', payload: {}, stats: {} }], user_profiles: [")
  .replace('user_profiles: [', "user_profiles: [{ user_id: '" + OTHER + "', username: 'bia', display_name: 'Bia Lima' }, ") + ')')();
(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(ROOT, decodeURIComponent(request.url.split('?')[0]).slice(1));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' }[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    // Regra: um passo por vez, na ordem; perfil completo não mostra nada.
    const blank = await browser.newPage();
    await blank.setContent('<div id="box"></div>');
    await blank.addScriptTag({ content: read('assets/js/components/profile-completion.js') });
    const draw = (data) => blank.evaluate((data) => {
      const box = document.getElementById('box');
      window.KontratProfileCompletion.render(box, data);
      const action = box.querySelector('a, button');
      return box.hidden ? null : [box.querySelector('[data-guided-count]').textContent, action.textContent, action.getAttribute('href') || action.dataset.professionalEditFocus || 'editor'];
    }, data);
    const full = { photo: 'a.webp', cover: 'c.webp', about: 'Pinto casas', category: 'Pintura', city: 'Salvador', ads: 1 };
    assert.deepEqual(await draw({}), ['Perfil 0% completo', 'Adicionar foto', 'avatar']);
    assert.deepEqual(await draw({ ...full, about: '', ads: 0 }), ['Perfil 66% completo', 'Contar o que você faz', 'editor']);
    assert.deepEqual(await draw({ ...full, ads: 0 }), ['Perfil 83% completo', 'Criar anúncio', 'anunciar-servico.html']);
    assert.deepEqual(await draw({ ...full, cover: '' }), ['Perfil 83% completo', 'Adicionar capa', 'cover']);
    assert.equal(await draw(full), null);
    await blank.close();

    // Na página: aparece para o dono, cabe no celular e abre a edição.
    for (const width of [390, 1366]) {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await context.addInitScript(professional, { me: ME, logged: true });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(base + '/perfil-profissional.html');
      const box = page.locator('[data-profile-completion]');
      await box.getByText(/Perfil \d+% completo/).waitFor();
      assert.equal(await page.locator('#profile-ads [data-profile-completion]').count(), 1, 'fica na aba Anúncios');
      await page.waitForTimeout(500);
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + width + '.png' });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'sem rolagem lateral');
      await box.getByRole('button', { name: 'Contar o que você faz' }).or(box.getByRole('button', { name: 'Adicionar foto' })).waitFor();
      // O botão usa a edição de verdade: a da foto abre a escolha do arquivo.
      const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }), box.getByRole('button', { name: 'Adicionar foto' }).click()]);
      assert.ok(chooser);
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log('Profile completion: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
