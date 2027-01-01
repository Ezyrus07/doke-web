// Pedido de aluguel na página do item: pedir, erros, visitante, dono responde e cancelamento.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
const html = fs.readFileSync(path.join(root, 'produto.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '')
  .replace(/<section class="doke-document-preloader"[\s\S]*?<\/section>/, '');
const SCRIPTS = ['core/order-turn.js', 'components/profile-products.js', 'components/store-card.js', 'components/product-view.js', 'components/product-orders.js',
  'components/rental-calendar.js', 'components/submit-dialog.js', 'components/rental-box.js', 'pages/produto.js'];

const isoDay = (ahead) => new Date(Date.now() + ahead * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

function fake({ viewer, requests = [], busy = [], error = null, week = null, times = 0 }) {
  const db = {
    products: [{ id: 'Furadeira', seller_id: 'dono', category_id: 'ferramentas', name: 'Furadeira', description: 'Com maleta.', city: 'Salvador',
      state: 'BA', offers_pickup: true, mode: 'rent', rental_day_cents: 3500, rental_deposit_cents: 15000, rental_week_cents: week, review_status: 'approved',
      paused: false, product_media: [], product_variants: [] }],
    user_profiles: [{ user_id: 'dono', username: 'maria' }, { user_id: 'ana', username: 'ana' }],
    rental_requests: requests,
    rental_blocked_days: []
  };
  window.log = [];
  const ratings = [];
  const query = (table) => {
    const tests = [];
    const q = { select: () => q, order: () => q, limit: () => q,
      eq: (k, v) => { tests.push((r) => r[k] === v); return q; },
      in: (k, v) => { tests.push((r) => v.includes(r[k])); return q; },
      then: (resolve) => resolve({ data: (db[table] || []).filter((r) => tests.every((t) => t(r))).map((r) => ({ ...r })), error: null }) };
    return q;
  };
  window.DokeSupabase = { getClient: () => ({
    auth: { getSession: async () => ({ data: { session: viewer ? { user: { id: viewer } } : null } }) },
    from: query,
    storage: { from: (bucket) => ({
      createSignedUrls: async () => ({ data: [] }),
      upload: async (path) => { window.unexpectedUpload = { bucket, path }; return { error: null }; }
    }) },
    rpc: async (name, args) => {
      if (name === 'rental_busy_dates') return { data: busy, error: null };
      if (name === 'sync_rentals') return { data: null, error: null };
      if (name === 'rental_times') return { data: times, error: null };
      if (name === 'list_rental_renter_ratings') return window.noRenterRatings ? { data: null, error: { message: 'sem a função' } }
        : { data: requests.filter((r) => r.owner_id === viewer && args.p_rental_ids.includes(r.id)).map((r) => ({ rental_id: r.id, ...(window.renterRatings?.[r.id] || { total: 0 }) })), error: null };
      if (name === 'list_my_rental_reviews') return { data: ratings.filter((entry) => args.p_rental_ids.includes(entry.rental_id)), error: null };
      window.log.push([name, args]);
      if (error) return { data: null, error: { message: error } };
      if (name === 'open_rental_conversation') return { data: null, error: { message: 'fora do ar' } };
      if (name === 'request_rental') requests.push({ id: 'r1', product_id: args.p_product_id, renter_id: viewer, owner_id: 'dono',
        starts_on: args.p_starts_on, ends_on: args.p_ends_on, day_cents: 3500, rent_cents: 7000, deposit_cents: 15000, status: 'requested' });
      if (name === 'decide_rental') requests.find((r) => r.id === args.p_id).status = args.p_accept ? 'accepted' : 'declined';
      if (name === 'set_rental_blocked') {
        db.rental_blocked_days = db.rental_blocked_days.filter((r) => r.day !== args.p_day);
        if (args.p_blocked) db.rental_blocked_days.push({ product_id: args.p_product_id, day: args.p_day });
      }
      if (name === 'cancel_rental') Object.assign(requests.find((r) => r.id === args.p_id), { status: 'cancelled', close_reason: args.p_reason });
      if (name === 'hide_rental') db.rental_hidden.push({ rental_id: args.p_id, state: window.hideAs });
      const found = () => requests.find((r) => r.id === args.p_id);
      if (name === 'pay_rental_test') found().paid_at = '2026-12-28T12:00:00Z';
      if (name === 'ask_rental_change') Object.assign(found(), { new_starts_on: args.p_starts_on, new_ends_on: args.p_ends_on, new_rent_cents: 10500 });
      if (name === 'decide_rental_change') {
        const request = found();
        if (args.p_accept) Object.assign(request, { starts_on: request.new_starts_on, ends_on: request.new_ends_on, rent_cents: request.new_rent_cents, status: 'accepted' });
        Object.assign(request, { new_starts_on: null, new_ends_on: null, new_rent_cents: null });
      }
      if (name === 'receive_rental') found().received_at = new Date().toISOString();
      if (name === 'return_rental') found().returned_at = new Date().toISOString();
      if (name === 'finish_rental') found().deposit_returned_at = new Date().toISOString();
      if (name === 'open_rental_problem') Object.assign(found(), { problem_by: viewer, problem_at: new Date().toISOString(), problem_reason: args.p_reason, problem_owner_cents: args.p_owner_cents || 0, problem_kind: args.p_kind });
      if (name === 'answer_rental_problem') Object.assign(found(), args.p_accept
        ? { deposit_to_owner_cents: found().problem_owner_cents || 0, rent_refund_cents: 0, deposit_returned_at: new Date().toISOString() }
        : { problem_answer: args.p_reason, team_requested_at: new Date().toISOString() });
      return { data: null, error: null };
    }
  }) };
  // A janela e o envio de fotos têm teste próprio: aqui ela confirma na hora, sem foto.
  window.DokeChatDialog = { chooseOne: async ({ options }) => { window.offered = options.map((item) => item.label); return window.pick || options[0].id; }, open: async (options) => { window.asked = options.title; await options.submit(window.answers || { files: [] }); return true; } };
  window.DokeReview = { askRenter: async (api, id, name) => { window.ratedRenter = [id, name]; window.renterRatings = { [id]: { my_rating: 5, average: 5, total: 1 } }; return true; },
    starsText: (rating) => '★'.repeat(rating), askRental: async (api, id, name) => { window.rated = [id, name]; ratings.push({ rental_id: id, rating: 5 }); return true; } };
  // A janela de pagamento tem teste próprio: aqui só se confere o que o aluguel pede a ela.
  window.DokeTestPayment = { open: (options) => { window.paying = options; } };
  window.DokeDialog = { confirm: async (text) => { window.confirmed = text; return true; } };
  window.DokeDeclineReasonDialog = { SKIP: 'Prefiro não explicar', request: async (o) => { window.confirmed = o.message; window.kind = o.kind; return window.reason ?? 'Imprevisto'; } };
}

// Toda página que mostra o aluguel carrega o calendário e o estilo dele, senão "Mudar data" não abre.
for (const name of fs.readdirSync(root).filter((file) => file.endsWith('.html'))) {
  const html = fs.readFileSync(path.join(root, name), 'utf8');
  if (!html.includes('components/rental-box.js')) continue;
  assert.ok(html.includes('components/rental-calendar.js'), name + ': calendário');
  assert.ok(html.includes('components/rental-box.css'), name + ': estilo do aluguel');
  // O perfil só usa a agenda de Meus itens: sem janelas de foto e avaliação.
  if (name === 'perfil-profissional.html') continue;
  // As fotos de retirada e devolução usam o envio de fotos que já existe.
  for (const part of ['chat-dialog.js', 'review-dialog.js', 'portfolio-composer.js']) assert.ok(html.includes(part), name + ': ' + part);
  // Quem tem o formulário de pedir mostra o visto de enviado.
  if (html.includes('pages/produto.js')) assert.ok(html.includes('components/submit-dialog.js'), name + ': janela de enviado');
}

(async () => {
  const server = http.createServer((request, response) => {
    const url = decodeURIComponent(request.url.split('?')[0]);
    if (url === '/produto.html') { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return response.end(html); }
    if (url === '/auth/login.html') { response.writeHead(200, { 'content-type': 'text/html' }); return response.end('entrar'); }
    const file = path.join(root, url);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const open = async (options, width = 390) => {
    const tab = await browser.newPage({ viewport: { width, height: 900 } });
    await tab.route((u) => !u.href.startsWith(origin), (route) => route.abort());
    await tab.goto(origin + '/produto.html?id=Furadeira');
    await tab.evaluate(fake, options);
    // Pedidos em andamento aparecem na página de pedidos; o anúncio (ad) só leva até lá.
    const orders = Boolean(options.requests) && !options.ad;
    for (const script of SCRIPTS.filter((name) => !orders || name !== 'pages/produto.js')) await tab.addScriptTag({ url: origin + '/assets/js/' + script });
    if (orders) await tab.evaluate((viewer) => {
      const place = document.createElement('div');
      place.id = 'aluguel';
      document.body.replaceChildren(place);
      return window.KontratRentalBox.renderList(place, window.DokeSupabase.getClient(), viewer);
    }, options.viewer);
    await tab.locator('#aluguel').first().waitFor({ state: 'attached' });
    return tab;
  };
  const log = (tab) => tab.evaluate(() => window.log);
  // Toca no dia do calendário, avançando de mês quando preciso.
  const day = async (box, ahead) => {
    const cell = box.locator('[data-day="' + isoDay(ahead) + '"]');
    for (let back = 0; back < 6; back += 1) {
      const previous = box.getByRole('button', { name: 'Mês anterior' });
      if (await previous.isDisabled()) break;
      await previous.click();
    }
    // Dia que já passou não está adiante: no dia 1º, "ontem" é do mês anterior, que nem abre.
    for (let step = 0; ahead >= 0 && step < 6 && !await cell.count(); step += 1) await box.getByRole('button', { name: 'Próximo mês' }).click();
    return cell;
  };
  const dates = async (box, from, to) => {
    await (await day(box, from)).click();
    await (await day(box, to)).click();
  };
  try {
    // O dono vê a nota de quem pede e, depois da devolução, avalia a pessoa.
    const lent = (extra) => ({ id: 'r9', product_id: 'Furadeira', item_name: 'Furadeira', renter_id: 'ana', owner_id: 'dono', starts_on: isoDay(5), ends_on: isoDay(7), day_cents: 3500, rent_cents: 7000, deposit_cents: 15000, status: 'requested', ...extra });
    const scored = async (extra, ratings, broken) => {
      const view = await open({ viewer: 'dono', requests: [lent(extra)] });
      await view.evaluate(({ ratings, broken }) => {
        window.renterRatings = ratings; window.noRenterRatings = broken;
        return window.KontratRentalBox.renderList(document.getElementById('aluguel'), window.DokeSupabase.getClient(), 'dono');
      }, { ratings, broken });
      return view;
    };
    let view = await scored({}, { r9: { total: 3, average: 4.7, last_comment: 'Devolveu limpo.' } });
    if (process.env.SHOTS) await view.screenshot({ path: process.env.SHOTS + '/nota-de-quem-pede.png' });
    assert.match(await view.locator('#aluguel').textContent(), /Nota de .*: ★ 4,7 em 3 aluguéis.*Devolveu limpo\./s);
    assert.strictEqual(await view.getByRole('button', { name: 'Avaliar quem alugou' }).count(), 0, 'ainda não usou');
    await view.close();
    const done = { status: 'accepted', starts_on: isoDay(-6), ends_on: isoDay(-4), paid_at: '2026-12-20T12:00:00Z', received_at: '2026-12-21T12:00:00Z', returned_at: '2026-12-23T12:00:00Z', deposit_returned_at: '2026-12-23T13:00:00Z' };
    view = await scored(done, {});
    await view.getByRole('button', { name: 'Avaliar quem alugou' }).click();
    await view.locator('#aluguel').getByText(/Sua nota para .*: ★★★★★/).waitFor();
    assert.strictEqual((await view.evaluate(() => window.ratedRenter))[0], 'r9');
    await view.close();
    // Quem não devolveu também recebe nota, depois que a reclamação termina a favor do dono.
    const kept = { ...done, returned_at: null, problem_kind: 'not_returned', problem_at: '2026-12-24T12:00:00Z', problem_by: 'dono', problem_reason: 'Não trouxe de volta.', problem_owner_cents: 15000, deposit_to_owner_cents: 15000, rent_refund_cents: 0 };
    for (const [extra, buttons] of [[{}, 1], [{ deposit_to_owner_cents: 0, problem_owner_cents: 0 }, 1], [{ deposit_returned_at: null, deposit_to_owner_cents: null }, 0], [{ deposit_to_owner_cents: 0, team_decided_at: '2026-12-25T12:00:00Z' }, 0]]) {
      view = await scored({ ...kept, ...extra }, {});
      assert.strictEqual(await view.getByRole('button', { name: 'Avaliar quem alugou' }).count(), buttons, JSON.stringify(extra));
      await view.close();
    }
    view = await scored(done, {}, true);
    assert.strictEqual(await view.getByRole('button', { name: 'Avaliar quem alugou' }).count(), 0, 'sem a resposta não oferece o que pode falhar');
    await view.close();

    // A janela de verdade: sem estrela não envia; com estrela, grava a nota e o comentário.
    view = await open({ viewer: 'dono' });
    await view.evaluate(() => { delete window.DokeReview; delete window.DokeChatDialog; });
    for (const script of ['components/chat-dialog.js', 'components/review-dialog.js']) await view.addScriptTag({ url: origin + '/assets/js/' + script });
    await view.evaluate(() => {
      window.DokeReview.askRenter(window.DokeSupabase.getClient(), 'r9', '@ana').then((sent) => { window.sent = sent; });
    });
    const form = view.getByRole('dialog');
    const send = form.getByRole('button', { name: 'Enviar avaliação' });
    assert.strictEqual(await send.isDisabled(), true);
    await form.locator('label[for="doke-review-rating-4"]').click();
    await form.locator('textarea').fill('Devolveu no dia.');
    if (process.env.SHOTS) await view.screenshot({ path: process.env.SHOTS + '/avaliar-locatario.png' });
    await send.click();
    await view.waitForFunction(() => window.sent === true);
    assert.deepStrictEqual((await log(view)).pop(), ['rate_renter', { p_rental_id: 'r9', p_rating: 4, p_comment: 'Devolveu no dia.' }]);
    await view.close();

    // Pedir: o total acompanha as datas e nada de valor vai ao servidor.
    let tab = await open({ viewer: 'ana', busy: [{ starts_on: isoDay(20), ends_on: isoDay(22) }] });
    let box = tab.locator('#aluguel');
    // O anúncio mostra só o botão; o calendário abre no toque e fecha sem enviar nada.
    const start = box.getByRole('button', { name: 'Pedir para alugar' });
    const ask = box.getByRole('button', { name: 'Enviar pedido' });
    assert.strictEqual(await box.locator('.rental-calendar').isVisible(), false);
    assert.strictEqual(await ask.isVisible(), false);
    await start.click();
    await box.getByRole('button', { name: 'Fechar' }).click();
    assert.strictEqual(await box.locator('.rental-calendar').isVisible(), false);
    await start.click();
    assert.strictEqual(await start.isVisible(), false);
    // O calendário mostra o que está ocupado e não deixa tocar; o passado também não.
    const yesterday = box.locator('[data-day="' + isoDay(-1) + '"]');
    if (isoDay(-1).slice(0, 7) === isoDay(0).slice(0, 7)) {
      assert.strictEqual(await yesterday.isDisabled(), true);
    } else {
      assert.strictEqual(await yesterday.count(), 0);
      assert.strictEqual(await box.getByRole('button', { name: 'Mês anterior' }).isDisabled(), true);
    }
    assert.strictEqual(await (await day(box, 21)).isDisabled(), true);
    assert.match(await (await day(box, 21)).getAttribute('aria-label'), /ocupado/);
    assert.match(await tab.locator('#avaliacoes').textContent(), /Só quem alugou e devolveu pode avaliar/);
    await ask.click();
    assert.match(await box.getByRole('status').textContent(), /dia de retirar e o de devolver/);
    // Um período que passa por cima de dias ocupados não é aceito.
    await dates(box, 18, 24);
    assert.match(await box.getByRole('status').textContent(), /já estão reservadas/);
    await ask.click();
    assert.strictEqual((await log(tab)).length, 0);
    await (await day(box, 5)).click();
    assert.match(await box.textContent(), /Agora toque no dia de devolver/);
    await (await day(box, 7)).click();
    assert.strictEqual(await (await day(box, 6)).getAttribute('class'), 'rental-calendar__day is-between');
    assert.match(await box.textContent(), /2 diárias.*70,00.*Caução.*150,00.*220,00/s);
    if (process.env.SHOTS) await tab.screenshot({ path: process.env.SHOTS + '/pedido.png', fullPage: true });
    await ask.click();
    // Deu certo: janela com o visto que se desenha.
    const sent = tab.getByRole('dialog');
    await sent.getByRole('heading', { name: 'Pedido enviado! 🎉' }).waitFor();
    assert.notStrictEqual(await sent.locator('.doke-success-check circle').evaluate((node) => getComputedStyle(node).animationName), 'none', 'o visto se desenha');
    assert.strictEqual(await sent.getByRole('link', { name: 'Ver em Pedidos' }).getAttribute('href'), 'pedidos.html?tipo=alugueis');
    if (process.env.SHOTS) { await tab.waitForTimeout(900); await tab.screenshot({ path: process.env.SHOTS + '/enviado.png' }); }
    await sent.getByRole('button', { name: 'Fechar' }).click();
    await box.getByText('Você já pediu este item.').waitFor();
    assert.deepStrictEqual(await log(tab), [['request_rental', { p_product_id: 'Furadeira', p_starts_on: isoDay(5), p_ends_on: isoDay(7) }]]);
    assert.strictEqual(await box.getByRole('button', { name: 'Pedir para alugar' }).count(), 0);
    // Os botões do pedido ficam só em Pedidos.
    assert.strictEqual(await box.getByRole('button', { name: 'Cancelar pedido' }).count(), 0);
    assert.strictEqual(await box.getByRole('link', { name: 'Ver em Pedidos' }).getAttribute('href'), 'pedidos.html?tipo=alugueis');
    assert.strictEqual(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await tab.close();

    // Com preço de semana, o total usa a combinação mais barata, igual ao banco.
    tab = await open({ viewer: 'ana', week: 18000 });
    box = tab.locator('#aluguel');
    await box.getByRole('button', { name: 'Pedir para alugar' }).click();
    await dates(box, 5, 14);
    assert.match(await box.textContent(), /9 diárias.*250,00.*400,00/s);
    assert.deepStrictEqual(await tab.evaluate(() => [1, 5, 6, 9, 14, 20, 30].map((days) => window.KontratProfileProducts.rentalPrice(days, 3500, 18000, 50000))),
      [3500, 17500, 18000, 25000, 36000, 50000, 50000]);
    await tab.close();

    // Erro do banco vira frase e o botão volta.
    tab = await open({ viewer: 'ana', error: 'DOKE_RENTAL_LIMIT' });
    box = tab.locator('#aluguel');
    await box.getByRole('button', { name: 'Pedir para alugar' }).click();
    await dates(box, 5, 6);
    await box.getByRole('button', { name: 'Enviar pedido' }).click();
    await box.getByText(/muitos pedidos/).waitFor();
    assert.strictEqual(await box.getByRole('button', { name: 'Enviar pedido' }).isEnabled(), true);
    await tab.close();

    // Visitante: é levado a entrar, sem chamar o banco.
    tab = await open({ viewer: null });
    await tab.getByRole('button', { name: 'Pedir para alugar' }).click();
    await dates(tab.locator('#aluguel'), 5, 6);
    await tab.getByRole('button', { name: 'Enviar pedido' }).click();
    await tab.waitForURL('**/auth/login.html?next=*');
    await tab.close();

    // Dono: o anúncio avisa que há pedido esperando e leva até Pedidos; os dias fechados continuam ali.
    const asked = (status) => ({ id: 'r9', product_id: 'Furadeira', item_name: 'Furadeira', renter_id: 'ana', owner_id: 'dono', starts_on: isoDay(5),
      ends_on: isoDay(7), day_cents: 3500, rent_cents: 6000, deposit_cents: 15000, status });
    tab = await open({ viewer: 'dono', ad: true, requests: [asked('requested')] }, 1280);
    box = tab.locator('#aluguel');
    await box.getByText('1 pedido esperando a sua resposta.').waitFor();
    assert.strictEqual(await box.getByRole('button', { name: 'Aceitar' }).count(), 0);
    assert.strictEqual(await box.getByRole('button', { name: 'Pedir para alugar' }).count(), 0);
    assert.strictEqual(await box.getByRole('link', { name: 'Ver em Pedidos' }).getAttribute('href'), 'pedidos.html?aba=vendas&tipo=alugueis');
    if (process.env.SHOTS) await tab.screenshot({ path: process.env.SHOTS + '/dono.png', fullPage: true });
    await tab.close();

    // O dono fecha os dias em que não pode; o dia alugado não muda.
    tab = await open({ viewer: 'dono', ad: true, requests: [asked('accepted')] }, 1280);
    box = tab.locator('#aluguel');
    await box.getByRole('button', { name: 'Marcar dias que não posso' }).click();
    assert.strictEqual(await (await day(box, 6)).isDisabled(), true);
    const free = await day(box, 10);
    await free.click();
    await box.locator('[data-day="' + isoDay(10) + '"].is-blocked[aria-pressed="true"]').waitFor();
    await box.locator('[data-day="' + isoDay(10) + '"]').click();
    await box.locator('[data-day="' + isoDay(10) + '"]:not(.is-blocked)').waitFor();
    assert.deepStrictEqual((await log(tab)).map((e) => [e[0], e[1].p_day, e[1].p_blocked]),
      [['set_rental_blocked', isoDay(10), true], ['set_rental_blocked', isoDay(10), false]]);
    await tab.close();

    // Em Pedidos o dono vê quem pediu, aceita, conversa e pode cancelar antes da retirada.
    tab = await open({ viewer: 'dono', requests: [asked('requested')] }, 1280);
    box = tab.locator('#aluguel');
    // O valor do pedido é o que o banco gravou.
    assert.match(await box.textContent(), /@ana.*2 diárias.*60,00/s);
    await box.getByRole('button', { name: 'Aceitar' }).click();
    await box.getByText('Aguardando pagamento', { exact: true }).waitFor();
    // Aceito, os dois combinam a retirada por mensagem.
    await box.getByRole('button', { name: 'Conversar' }).click();
    await box.getByText('Não foi possível abrir a conversa.').waitFor();
    await box.getByRole('button', { name: 'Cancelar aluguel' }).click();
    await box.getByText('Cancelado', { exact: true }).waitFor();
    assert.deepStrictEqual((await log(tab)).map((e) => e[0]), ['decide_rental', 'open_rental_conversation', 'cancel_rental']);
    await tab.close();
    // Aviso de aluguel abre o anúncio em #aluguel: quem chega assim vai direto para Pedidos.
    for (const [viewer, target] of [['dono', 'pedidos.html?aba=vendas&tipo=alugueis'], ['ana', 'pedidos.html?tipo=alugueis']]) {
      tab = await browser.newPage();
      await tab.route((u) => !u.href.startsWith(origin), (route) => route.abort());
      await tab.goto(origin + '/produto.html?id=Furadeira#aluguel');
      await tab.evaluate(fake, { viewer });
      // A ida é pedida enquanto a página ainda carrega os scripts.
      const went = tab.waitForRequest((request) => request.url() === origin + '/' + target, { timeout: 8000 });
      for (const script of SCRIPTS) await tab.addScriptTag({ url: origin + '/assets/js/' + script }).catch(() => {});
      await went;
      await tab.close();
    }

    // Aceito e sem pagar: quem aluga paga diárias e caução, dentro do prazo.
    const accepted = () => ({ id: 'r7', product_id: 'Furadeira', item_name: 'Furadeira', renter_id: 'ana', owner_id: 'dono', starts_on: isoDay(5), ends_on: isoDay(7),
      day_cents: 3500, rent_cents: 7000, deposit_cents: 15000, status: 'accepted', pay_by: new Date(Date.now() + 86400000).toISOString(),
      paid_at: null, new_starts_on: null, new_ends_on: null, new_rent_cents: null });
    tab = await open({ viewer: 'ana', requests: [accepted()], busy: [{ starts_on: isoDay(5), ends_on: isoDay(7) }] });
    box = tab.locator('#aluguel');
    await box.getByText('Aguardando pagamento', { exact: true }).waitFor();
    assert.match(await box.textContent(), /Pague até \d\d\/\d\d às \d\d:\d\d/);
    await box.getByRole('button', { name: /^Pagar R\$\s220,00$/ }).click();
    assert.deepStrictEqual(await tab.evaluate(() => [window.paying.kind, window.paying.cents, window.paying.service.split('\n')[0]]), ['rental', 22000, 'Furadeira']);

    // Mudar a data: os próprios dias voltam a ficar livres no calendário.
    await box.getByRole('button', { name: 'Mudar data' }).click();
    const change = box.locator('.rental-box__change');
    assert.strictEqual(await (await day(change, 6)).isDisabled(), false);
    await change.getByRole('button', { name: 'Enviar nova data' }).click();
    await change.getByText(/dia de retirar e o de devolver/).waitFor();
    await dates(change, 9, 12);
    await change.getByRole('button', { name: 'Enviar nova data' }).click();
    await box.getByText(/Nova data pedida/).waitFor();
    assert.deepStrictEqual(await log(tab), [['ask_rental_change', { p_id: 'r7', p_starts_on: isoDay(9), p_ends_on: isoDay(12) }]]);
    assert.strictEqual(await box.getByRole('button', { name: 'Mudar data' }).count(), 0);
    await box.getByRole('button', { name: 'Desistir da mudança' }).click();
    await box.getByRole('button', { name: 'Mudar data' }).waitFor();

    // Pagar de verdade (no teste): o cartão vira Pago e não oferece mais pagar nem mudar a data.
    await box.getByRole('button', { name: /^Pagar/ }).click();
    await tab.evaluate(async () => { await window.paying.pay('pix', window.paying.cents); window.paying.onPaid(); });
    await box.getByText('Pago', { exact: true }).waitFor();
    assert.deepStrictEqual((await log(tab)).pop(), ['pay_rental_test', { p_id: 'r7', p_expected_cents: 22000, p_method: 'pix' }]);
    for (const name of [/^Pagar/, 'Mudar data']) assert.strictEqual(await box.getByRole('button', { name }).count(), 0);
    await tab.close();

    // O dono vê o que falta e responde à data nova com as datas que está vendo.
    tab = await open({ viewer: 'dono', requests: [{ ...accepted(), new_starts_on: isoDay(9), new_ends_on: isoDay(12), new_rent_cents: 10500 }] }, 1280);
    box = tab.locator('#aluguel');
    await box.getByText(/Aguardando o pagamento de @ana/).waitFor();
    assert.match(await box.textContent(), /Quer mudar para.*105,00/s);
    assert.strictEqual(await box.getByRole('button', { name: /^Pagar/ }).count(), 0);
    if (process.env.SHOTS) await tab.screenshot({ path: process.env.SHOTS + '/mudanca-dono.png', fullPage: true });
    await box.getByRole('button', { name: 'Aceitar nova data' }).click();
    await box.getByRole('button', { name: 'Aceitar nova data' }).waitFor({ state: 'detached' });
    assert.deepStrictEqual(await log(tab), [['decide_rental_change', { p_id: 'r7', p_accept: true, p_starts_on: isoDay(9), p_ends_on: isoDay(12) }]]);
    await tab.close();

    // Pago: retirada, devolução e a caução voltando.
    const paid = (extra) => ({ ...accepted(), starts_on: isoDay(0), ends_on: isoDay(2), paid_at: new Date().toISOString(),
      received_at: null, returned_at: null, deposit_returned_at: null, ...extra });
    tab = await open({ viewer: 'ana', requests: [paid()] });
    box = tab.locator('#aluguel');
    await box.getByRole('button', { name: 'Recebi o item' }).click();
    await box.getByText('Em uso', { exact: true }).waitFor();
    await box.getByRole('button', { name: 'Devolvi o item' }).click();
    await box.getByText('Devolvido', { exact: true }).waitFor();
    assert.match(await box.textContent(), /a caução volta sozinha/);
    assert.deepStrictEqual(await log(tab), [['receive_rental', { p_id: 'r7', p_photo: null }], ['return_rental', { p_id: 'r7', p_photo: null }]]);
    assert.strictEqual(await tab.evaluate(() => window.unexpectedUpload), undefined, 'sem foto, não envia arquivo');
    for (const name of ['Recebi o item', 'Devolvi o item', 'Voltou tudo certo']) assert.strictEqual(await box.getByRole('button', { name }).count(), 0);
    await tab.close();

    // O dono confirma a volta.
    tab = await open({ viewer: 'dono', requests: [paid({ starts_on: isoDay(-2), ends_on: isoDay(0), received_at: new Date().toISOString(), returned_at: new Date().toISOString() })] });
    box = tab.locator('#aluguel');
    await box.getByRole('button', { name: 'Voltou tudo certo' }).click();
    await box.getByText('Concluído', { exact: true }).waitFor();
    assert.match(await box.textContent(), /Caução de R\$\s150,00 devolvida/);
    assert.deepStrictEqual((await log(tab)).pop(), ['finish_rental', { p_id: 'r7' }]);
    await tab.close();

    // Antes do dia da retirada só se vê quando é.
    tab = await open({ viewer: 'ana', requests: [paid({ starts_on: isoDay(5), ends_on: isoDay(7) })] });
    await tab.locator('#aluguel').getByText(/Retirada em \d\d\/\d\d/).waitFor();
    assert.strictEqual(await tab.locator('#aluguel').getByRole('button', { name: 'Recebi o item' }).count(), 0);
    await tab.close();

    // Problema: o dono diz o que houve e quanto da caução quer; o outro lado concorda ou não.
    const back = (extra) => paid({ starts_on: isoDay(-2), ends_on: isoDay(0), received_at: new Date().toISOString(), returned_at: new Date().toISOString(),
      problem_by: null, problem_at: null, ...extra });
    tab = await open({ viewer: 'dono', requests: [back()] });
    box = tab.locator('#aluguel');
    await tab.evaluate(() => { window.pick = 'damaged'; window.answers = { files: [], reason: 'A broca partiu', amount: '50,00' }; });
    await box.getByRole('button', { name: 'Informar um problema' }).click();
    await box.getByText('Problema informado', { exact: true }).waitFor();
    assert.deepStrictEqual(await log(tab), [['open_rental_problem', { p_id: 'r7', p_kind: 'damaged', p_reason: 'Voltou quebrado. A broca partiu', p_owner_cents: 5000, p_photo: null }]]);
    // Primeiro as opções; "não devolvido" some quando a devolução já foi marcada.
    assert.deepStrictEqual(await tab.evaluate(() => window.offered), ['Voltou quebrado', 'Faltou peça ou acessório', 'Voltou sujo ou mal cuidado', 'Outro motivo']);
    for (const name of ['Informar um problema', 'Voltou tudo certo', 'Aceitar']) assert.strictEqual(await box.getByRole('button', { name, exact: true }).count(), 0);
    await tab.close();

    const claimed = () => back({ problem_by: 'dono', problem_at: new Date().toISOString(), problem_reason: 'Voltou com a broca quebrada', problem_owner_cents: 5000 });
    tab = await open({ viewer: 'ana', requests: [claimed()] });
    box = tab.locator('#aluguel');
    await box.getByText(/Voltou com a broca quebrada/).waitFor();
    if (process.env.SHOTS) await tab.screenshot({ path: process.env.SHOTS + '/problema.png', fullPage: true });
    assert.match(await box.textContent(), /broca quebrada\. Pede R\$\s50,00 da caução/);
    await box.getByRole('button', { name: 'Aceitar', exact: true }).click();
    await box.getByText('Concluído', { exact: true }).waitFor();
    assert.match(await box.textContent(), /R\$\s50,00 para o dono.*R\$\s100,00 de volta/s);
    assert.deepStrictEqual(await log(tab), [['answer_rental_problem', { p_id: 'r7', p_accept: true, p_reason: '' }]]);
    await tab.close();

    tab = await open({ viewer: 'ana', requests: [claimed()] });
    box = tab.locator('#aluguel');
    await tab.evaluate(() => { window.answers = { files: [], reason: 'A broca já veio assim' }; });
    await box.getByRole('button', { name: 'Não aceitar' }).click();
    await box.getByText('Com a equipe', { exact: true }).waitFor();
    assert.deepStrictEqual(await log(tab), [['answer_rental_problem', { p_id: 'r7', p_accept: false, p_reason: 'A broca já veio assim' }]]);
    assert.strictEqual(await box.getByRole('button', { name: 'Aceitar', exact: true }).count(), 0);
    await tab.close();

    // Quem alugou também informa (não recebeu), sem pedir valor.
    tab = await open({ viewer: 'ana', requests: [paid({ problem_at: null })] });
    box = tab.locator('#aluguel');
    await tab.evaluate(() => { window.answers = { files: [], reason: 'Marquei e ninguém veio' }; });
    await box.getByRole('button', { name: 'Informar um problema' }).click();
    await box.getByText('Problema informado', { exact: true }).waitFor();
    assert.deepStrictEqual(await log(tab), [['open_rental_problem', { p_id: 'r7', p_kind: 'not_received', p_reason: 'Não recebi o item. Marquei e ninguém veio', p_owner_cents: null, p_photo: null }]]);
    assert.deepStrictEqual(await tab.evaluate(() => window.offered), ['Não recebi o item', 'Veio com defeito', 'Veio diferente do anunciado', 'Outro motivo']);
    assert.strictEqual(await box.getByRole('button', { name: 'Recebi o item' }).count(), 0);
    await tab.close();

    // Cada lado só vê o que já poderia ter acontecido.
    const moment = (start, end, extra) => paid({ starts_on: isoDay(start), ends_on: isoDay(end), problem_at: null, ...extra });
    const report = { name: 'Informar um problema' };
    const offered = async (viewer, request) => {
      const view = await open({ viewer, requests: [request] });
      await view.locator('#aluguel .rental-box__dates, #aluguel').first().waitFor();
      await view.waitForTimeout(400);
      const control = view.locator('#aluguel').getByRole('button', report);
      let options = [];
      if (await control.count()) {
        await view.evaluate(() => { window.answers = { files: [], reason: 'Esperei na porta', amount: '10' }; window.offered = null; });
        await control.click();
        await view.waitForFunction(() => window.offered);
        options = await view.evaluate(() => window.offered);
      }
      await view.close();
      return options;
    };
    const taken = { received_at: new Date().toISOString() };
    assert.deepStrictEqual(await offered('dono', moment(0, 2)), []);
    assert.deepStrictEqual(await offered('dono', moment(-1, 1)), ['Não veio buscar', 'Outro motivo']);
    assert.deepStrictEqual(await offered('dono', moment(-1, 1, taken)), []);
    assert.deepStrictEqual(await offered('dono', moment(-4, -2, taken)), ['Não foi devolvido', 'Voltou quebrado', 'Faltou peça ou acessório', 'Voltou sujo ou mal cuidado', 'Outro motivo']);
    assert.deepStrictEqual(await offered('ana', moment(-1, 1, taken)), ['Veio com defeito', 'Veio diferente do anunciado', 'Outro motivo']);
    assert.deepStrictEqual(await offered('ana', moment(-4, -2, taken)), []);

    // Não veio buscar não pede caução: as diárias ficam com o dono.
    tab = await open({ viewer: 'dono', requests: [moment(-1, 1)] });
    box = tab.locator('#aluguel');
    await tab.evaluate(() => { window.answers = { files: [], reason: 'Esperei na porta' }; });
    await box.getByRole('button', report).click();
    await box.getByText('Problema informado', { exact: true }).waitFor();
    assert.deepStrictEqual(await log(tab), [['open_rental_problem', { p_id: 'r7', p_kind: 'no_show', p_reason: 'Não veio buscar. Esperei na porta', p_owner_cents: null, p_photo: null }]]);
    assert.match(await box.textContent(), /A caução volta inteira e as diárias ficam com o dono\./);
    await tab.close();

    // "Outro motivo" antes de poder cobrar dano: sem campo de valor e sem pedir caução.
    tab = await open({ viewer: 'dono', requests: [moment(-1, 1)] });
    box = tab.locator('#aluguel');
    await tab.evaluate(() => { window.pick = 'other'; window.answers = { files: [], reason: 'Ninguém responde' }; });
    await box.getByRole('button', report).click();
    await box.getByText('Problema informado', { exact: true }).waitFor();
    assert.deepStrictEqual(await log(tab), [['open_rental_problem', { p_id: 'r7', p_kind: 'other', p_reason: 'Ninguém responde', p_owner_cents: null, p_photo: null }]]);
    assert.match(await box.textContent(), /A caução volta inteira e as diárias ficam com o dono\./);
    await tab.close();

    // Depois de devolvido, quem alugou avalia uma vez e o anúncio conta a saída.
    const used = paid({ starts_on: isoDay(-5), ends_on: isoDay(-3), item_name: 'Furadeira', rent_cents: 7000, received_at: new Date().toISOString(),
      returned_at: new Date().toISOString(), deposit_returned_at: new Date().toISOString(), problem_at: null });
    // No anúncio fica a contagem e o atalho; a nota é dada em Pedidos.
    tab = await open({ viewer: 'ana', ad: true, requests: [used], times: 2 });
    box = tab.locator('#aluguel');
    await box.getByText('Alugado 2 vezes', { exact: true }).waitFor();
    await box.getByText('Falta avaliar o seu aluguel.').waitFor();
    assert.strictEqual(await box.getByRole('button', { name: 'Avaliar', exact: true }).count(), 0);
    await tab.close();
    tab = await open({ viewer: 'ana', requests: [used] });
    box = tab.locator('#aluguel');
    await box.getByRole('button', { name: 'Avaliar', exact: true }).click();
    await box.getByText('Sua avaliação: ★★★★★').waitFor();
    assert.deepStrictEqual(await tab.evaluate(() => window.rated), ['r7', 'Furadeira']);
    // Quem já alugou volta ao anúncio com um toque; o dono não vê isso.
    assert.strictEqual(await box.getByRole('link', { name: 'Alugar de novo' }).getAttribute('href'), 'produto.html?id=' + used.product_id);
    assert.strictEqual(await box.getByRole('button', { name: 'Avaliar', exact: true }).count(), 0);
    await tab.close();
    tab = await open({ viewer: 'ana', requests: [paid({ problem_at: null })] });
    assert.strictEqual(await tab.locator('#aluguel').getByRole('link', { name: 'Alugar de novo' }).count(), 0);
    await tab.close();
    tab = await open({ viewer: 'dono', requests: [used] });
    assert.strictEqual(await tab.locator('#aluguel').getByRole('link', { name: 'Alugar de novo' }).count(), 0);
    assert.strictEqual(await tab.locator('#aluguel').getByRole('button', { name: 'Avaliar', exact: true }).count(), 0);
    assert.strictEqual(await tab.locator('#aluguel').getByText(/Alugado/).count(), 0);
    await tab.close();

    // Pago e ainda não chegou o dia: os dois podem cancelar, e o dinheiro volta.
    for (const viewer of ['ana', 'dono']) {
      tab = await open({ viewer, requests: [paid({ starts_on: isoDay(3), ends_on: isoDay(4), rent_cents: 7000, problem_at: null })] });
      box = tab.locator('#aluguel');
      await box.getByRole('button', { name: 'Cancelar aluguel' }).click();
      await tab.waitForFunction(() => window.log.some((entry) => entry[0] === 'cancel_rental'));
      assert.match(await tab.evaluate(() => window.confirmed), /R\$\s220,00 de volta/);
      await tab.close();
    }
    tab = await open({ viewer: 'ana', requests: [paid({ problem_at: null })] });
    assert.strictEqual(await tab.locator('#aluguel').getByRole('button', { name: 'Cancelar aluguel' }).count(), 0);
    await tab.close();

    // Recusar pede o motivo, como nos serviços; quem prefere não explicar não grava nada.
    for (const [chosen, stored] of [['Item com defeito', 'Item com defeito'], ['Prefiro não explicar', null], [null, undefined]]) {
      tab = await open({ viewer: 'dono', requests: [{ ...accepted(), status: 'requested' }] });
      await tab.evaluate((value) => { window.reason = value === null ? undefined : value; window.DokeDeclineReasonDialog.request = async (o) => { window.kind = o.kind; return value; }; }, chosen);
      await tab.locator('#aluguel').getByRole('button', { name: 'Recusar' }).click();
      assert.strictEqual(await tab.evaluate(() => window.kind), 'rentalDecline');
      if (chosen) await tab.waitForFunction(() => window.log.some((entry) => entry[0] === 'decide_rental'));
      else await tab.waitForTimeout(150);
      const sent = (await log(tab)).find((entry) => entry[0] === 'decide_rental');
      assert.strictEqual(sent ? sent[1].p_reason : undefined, stored, 'Voltar não recusa');
      await tab.close();
    }

    // Pedido em andamento não tem como ser tirado da lista.
    tab = await open({ viewer: 'ana', requests: [accepted()] });
    await tab.locator('#aluguel').getByRole('button', { name: /^Pagar/ }).waitFor();
    assert.strictEqual(await tab.locator('#aluguel').getByRole('button', { name: 'Tirar da lista' }).count(), 0);
    await tab.close();

    // Prazo vencido: não há o que pagar.
    tab = await open({ viewer: 'ana', requests: [{ ...accepted(), pay_by: new Date(Date.now() - 60000).toISOString() }] });
    await tab.locator('#aluguel').getByText('Prazo vencido').waitFor();
    assert.strictEqual(await tab.locator('#aluguel').getByRole('button', { name: /^Pagar/ }).count(), 0);
    await tab.close();
    console.log('Rental request: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
