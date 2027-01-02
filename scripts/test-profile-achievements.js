// Conquistas do perfil: saem só das avaliações de pedidos reais, sem inventar nada para quem está começando.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');

const source = fs.readFileSync(path.resolve(__dirname, '..', 'assets/js/pages/profile-reviews.js'), 'utf8');
const ID = '11111111-1111-4111-8111-111111111111';
const review = (rating, criteria = {}) => ({ id: String(Math.random()), rating, criteria, criteriaComments: {}, tags: [], author: '@ana', createdAt: '2026-12-20T12:00:00Z', comment: '' });
const data = (items) => ({ count: items.length, average: items.reduce((sum, item) => sum + item.rating, 0) / (items.length || 1), criteria: {}, tags: [], items });

(async () => {
  const browser = await chromium.launch();
  const show = async (answer) => {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setContent('<section id="profile-reviews" data-professional-id="' + ID + '"></section><section id="profile-achievements"><div data-profile-empty-state="profile-achievements">Nenhuma conquista ainda</div></section>');
    await page.evaluate((result) => { window.DokeSupabase = { getClient: () => ({ rpc: async () => result }) }; }, answer);
    await page.addScriptTag({ content: source });
    await page.waitForTimeout(50);
    const found = { titles: await page.locator('[data-profile-achievements] strong').allTextContents(), empty: await page.locator('[data-profile-empty-state]').isVisible() };
    // Mostrar de novo troca a lista, não repete.
    await page.evaluate(() => window.DokeProfileReviews.show());
    assert.strictEqual(await page.locator('[data-profile-achievements] strong').count(), found.titles.length);
    assert.deepStrictEqual(errors, []);
    await page.close();
    return found;
  };
  try {
    assert.deepStrictEqual(await show({ data: data([]) }), { titles: [], empty: true });
    assert.deepStrictEqual(await show({ error: { message: 'fora do ar' } }), { titles: [], empty: true });
    // Resposta sem a lista de avaliações não quebra a página.
    assert.deepStrictEqual(await show({ data: [] }), { titles: [], empty: true });
    // Uma nota cinco sozinha não vira "nota alta".
    assert.deepStrictEqual(await show({ data: data([review(5, { pontualidade: 5 })]) }), { titles: ['Primeira avaliação'], empty: false });
    // Quatro pessoas falando do horário ainda é pouco; a quinta conta.
    const four = Array.from({ length: 5 }, (_, index) => review(5, index < 4 ? { pontualidade: 5 } : {}));
    assert.deepStrictEqual((await show({ data: data(four) })).titles, ['Primeira avaliação', 'Nota alta']);
    const many = Array.from({ length: 12 }, () => review(5, { pontualidade: 5, comunicacao: 3 }));
    assert.deepStrictEqual((await show({ data: data(many) })).titles, ['10 avaliações', 'Nota alta', 'Pontualidade']);
    const low = Array.from({ length: 12 }, () => review(3, { pontualidade: 2 }));
    assert.deepStrictEqual((await show({ data: data(low) })).titles, ['10 avaliações']);
    console.log('Profile achievements: PASS');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
