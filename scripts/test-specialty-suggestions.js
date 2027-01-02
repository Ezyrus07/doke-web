// Perfil vivo: o que a pessoa já concluiu vira sugestão de especialidade, e só entra se ela tocar.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('perfil-profissional.html');
assert.match(html, /<input[^>]*data-professional-editor-field="specialties"[\s\S]{0,400}data-specialty-suggestions/, 'lugar das sugestões');
assert.ok(html.indexOf('components/specialty-suggestions.js?v=') < html.indexOf('professional-profile-experience.js?v='), 'a peça vem antes');
assert.match(read('assets/js/pages/professional-profile-experience.js'), /KontratSpecialtySuggestions\?\.render\(/);

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const open = async ({ viewer = 'pro', titles = [], value = '', fail = false, max = 180 }) => {
      await page.setContent('<input maxlength="' + max + '"><div data-specialty-suggestions hidden></div>');
      await page.addScriptTag({ content: read('assets/js/components/specialty-suggestions.js') });
      await page.evaluate(async ({ viewer, titles, value, fail }) => {
        window.asked = [];
        const query = { select: () => query, eq: (k, v) => { window.asked.push(k + '=' + v); return query; }, order: () => query, limit: () => query,
          then: (done) => done(fail ? { data: null, error: { message: 'x' } } : { data: titles.map((title) => ({ title })), error: null }) };
        window.DokeSupabase = { getClient: () => ({ auth: { getSession: async () => ({ data: { session: viewer ? { user: { id: viewer } } : null } }) }, from: () => query }) };
        const input = document.querySelector('input');
        input.value = value;
        await window.KontratSpecialtySuggestions.render(document.querySelector('[data-specialty-suggestions]'), input);
      }, { viewer, titles, value, fail });
    };
    const box = page.locator('[data-specialty-suggestions]');
    const chips = () => box.getByRole('button').allTextContents();

    // Só o que falta, sem repetir, do mais feito para o menos feito.
    await open({ value: 'Pintura residencial', titles: ['Conserto de torneira', 'Pintura residencial', 'Montagem de móveis', 'montagem de MÓVEIS ', 'Troca de tomada', 'Limpeza', 'Jardim'] });
    assert.deepStrictEqual(await page.evaluate(() => window.asked), ['professional_id=pro', 'status=completed']);
    assert.deepStrictEqual(await chips(), ['Montagem de móveis', 'Conserto de torneira', 'Troca de tomada']);
    assert.strictEqual(await box.isVisible(), true);
    assert.match(await box.textContent(), /^Serviços que você já fez\. Toque para incluir\./);
    // O toque só escreve no campo; quem salva é a pessoa.
    await box.getByRole('button', { name: 'Montagem de móveis' }).click();
    assert.strictEqual(await page.locator('input').inputValue(), 'Pintura residencial, Montagem de móveis');
    assert.deepStrictEqual(await chips(), ['Conserto de torneira', 'Troca de tomada', 'Limpeza']);
    assert.strictEqual(await box.getByRole('button').first().evaluate((node) => node === document.activeElement), true, 'o foco não se perde');
    // Apagou do campo, volta a ser sugestão.
    await page.locator('input').fill('');
    assert.strictEqual((await chips())[0], 'Montagem de móveis');

    // O que não cabe no campo não é oferecido; sem nada a sugerir, sem conta ou com erro, não aparece.
    await open({ titles: ['Conserto de torneira'], value: 'Pintura', max: 20 });
    assert.strictEqual(await box.isVisible(), false);
    for (const nothing of [{ titles: [] }, { viewer: '', titles: ['Limpeza'] }, { fail: true }]) {
      await open(nothing);
      assert.strictEqual(await box.isVisible(), false, JSON.stringify(nothing));
    }
    // Título é texto, nunca código.
    await open({ titles: ['<img src=x onerror=alert(1)>'] });
    assert.strictEqual(await box.locator('img').count(), 0);
    console.log('Specialty suggestions: PASS');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
