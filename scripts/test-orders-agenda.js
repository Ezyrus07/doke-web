// Agenda em Pedidos: visitas combinadas e retiradas/devoluções de aluguel, por dia.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
const source = fs.readFileSync(path.join(root, 'pedidos.html'), 'utf8');
for (const part of ['components/orders-agenda.js', 'components/orders-agenda.css']) assert.ok(source.includes(part), 'pedidos: ' + part);
const html = source.replace(/<script[\s\S]*?<\/script>/g, '')
  .replace(/<section class="doke-document-preloader"[\s\S]*?<\/section>/, '').replace(/data-auth-guard="pending"/g, '');

const isoDay = (ahead) => new Date(Date.now() + ahead * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const at = (ahead, time) => new Date(isoDay(ahead) + 'T' + time + ':00-03:00').toISOString();
const short = (ahead) => isoDay(ahead).slice(8, 10) + '/' + isoDay(ahead).slice(5, 7);

const order = (id, client, professional, title, status = 'accepted') => ({ id, client_id: client, professional_id: professional, title, status });
const rental = (id, owner, renter, name, from, to, extra) => ({ id, owner_id: owner, renter_id: renter, item_name: name, status: 'accepted',
  starts_on: isoDay(from), ends_on: isoDay(to), paid_at: '2026-01-01T00:00:00Z', received_at: null, returned_at: null, ...extra });

const DATA = {
  orders: [order('o1', 'ben', 'eu', 'Pintura de parede'), order('o2', 'eu', 'pro', 'Conserto de torneira'),
    order('o3', 'ben', 'eu', 'Cancelado', 'cancelled'), order('o4', 'ben', 'eu', 'Sem acordo'), order('o5', 'ben', 'eu', 'Já passou')],
  order_visit_times: [
    { order_id: 'o1', starts_at: at(0, '14:00'), accepted_at: at(-1, '10:00') },
    { order_id: 'o2', starts_at: at(4, '09:30'), accepted_at: at(-1, '10:00') },
    { order_id: 'o3', starts_at: at(1, '08:00'), accepted_at: at(-1, '10:00') },
    { order_id: 'o4', starts_at: at(1, '08:00'), accepted_at: null },
    { order_id: 'o5', starts_at: at(-2, '08:00'), accepted_at: at(-3, '10:00') }],
  rental_requests: [
    rental('r1', 'eu', 'ben', 'Furadeira', 1, 4),
    rental('r2', 'pro', 'eu', 'Escada', -3, -1, { received_at: at(-3, '10:00') }),
    rental('r3', 'eu', 'ben', 'Sem pagar', 2, 3, { paid_at: null }),
    rental('r4', 'eu', 'ben', 'Devolvida', -3, 2, { received_at: at(-3, '10:00'), returned_at: at(-1, '10:00') }),
    rental('r5', 'ana', 'zeca', 'De outros', 1, 2)],
  user_profiles: [{ user_id: 'ben', username: 'benedito' }, { user_id: 'pro', username: 'profissional' }]
};

function fake({ data, fail, hang }) {
  const query = (table) => {
    const tests = [];
    const q = { select: () => q, order: () => q, limit: () => q,
      eq: (k, v) => { tests.push((r) => r[k] === v); return q; },
      in: (k, v) => { tests.push((r) => v.includes(r[k])); return q; },
      gte: (k, v) => { tests.push((r) => r[k] >= v); return q; },
      not: (k) => { tests.push((r) => r[k] !== null); return q; },
      then: (resolve) => hang === table ? new Promise(() => {}) : resolve((window.down ?? fail) === table ? { data: null, error: { message: 'fora do ar' } }
        : { data: (data[table] || []).filter((r) => tests.every((t) => t(r))), error: null }) };
    return q;
  };
  window.DokeSupabase = { getClient: () => ({ auth: { getSession: async () => ({ data: { session: { user: { id: 'eu' } } } }) }, from: query,
    rpc: async () => ({ data: null, error: null }) }) };
  window.DokeNavigationRegistry = { isSalesView: () => false, isProfessionalUser: () => true, applyOrdersHead: (scope) => { scope.querySelector('[data-orders-side]').hidden = false; scope.querySelector('.orders-page').dataset.side = 'purchases'; } };
}

(async () => {
  const server = http.createServer((request, response) => {
    const url = decodeURIComponent(request.url.split('?')[0]);
    if (url === '/pedidos.html') { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return response.end(html); }
    const file = path.join(root, url);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const open = async (options, query = '', width = 390) => {
    const tab = await browser.newPage({ viewport: { width, height: 900 } });
    await tab.route((u) => !u.href.startsWith(origin), (route) => route.abort());
    await tab.goto(origin + '/pedidos.html' + query);
    await tab.evaluate(fake, options);
    for (const script of ['load-failed.js', 'rental-calendar.js', 'device-share.js', 'orders-agenda.js', 'orders-products.js']) await tab.addScriptTag({ url: origin + '/assets/js/components/' + script });
    return tab;
  };
  try {
    let tab = await open({ data: DATA });
    const agenda = tab.locator('[data-orders-agenda]');
    const chip = tab.getByRole('button', { name: 'Agenda' });
    assert.strictEqual(await agenda.isVisible(), false);
    // No celular a entrada é o ícone do cabeçalho, que aciona este botão.
    assert.strictEqual(await tab.locator('.orders-head button[data-kind="agenda"]').isVisible(), false);
    await tab.locator('.orders-head button[data-kind="agenda"]').dispatchEvent('click');
    // Dentro da agenda o mesmo botão é a saída, e os tipos de pedido saem da frente.
    const back = tab.getByRole('button', { name: 'Voltar aos pedidos' });
    await back.waitFor();
    assert.strictEqual(await tab.locator('[data-orders-kind]').isVisible(), false);
    await agenda.locator('article').first().waitFor();
    // A agenda junta os dois lados: a troca de lado e os filtros somem.
    assert.strictEqual(await tab.locator('[data-orders-side]').isVisible(), false);
    assert.strictEqual(await tab.locator('[data-orders-quick-filters]').isVisible(), false);
    assert.strictEqual(await tab.locator('[data-orders-select-toggle]:visible').count(), 0);
    const days = await agenda.locator('h2').allTextContents();
    assert.strictEqual(days[0], 'Hoje, ' + short(0));
    assert.strictEqual(days[1], 'Amanhã, ' + short(1));
    assert.ok(days[2].endsWith(', ' + short(4)) && days.length === 3, days.join(' | '));
    const cards = (await agenda.locator('article').allTextContents()).map((text) => text.replace(/\s+/g, ' '));
    assert.strictEqual(cards.length, 5, cards.join(' | '));
    assert.match(cards[0], /14:00.*Pintura de parede.*Atender @benedito.*Conversar/);
    assert.match(cards[1], /Devolução atrasada.*Escada.*Devolver para @profissional/);
    assert.match(cards[2], /Retirada.*Furadeira.*Entregar para @benedito/);
    assert.match(cards[3], /09:30.*Conserto de torneira.*Com @profissional/);
    assert.match(cards[4], /Devolução.*Furadeira.*Receber de @benedito/);
    assert.strictEqual(await agenda.getByRole('link', { name: 'Conversar' }).first().getAttribute('href'), 'mensagens.html?order=o1');
    assert.strictEqual(await agenda.getByRole('link', { name: 'Ver pedido' }).nth(0).getAttribute('href'), 'pedidos.html?tipo=alugueis');
    assert.strictEqual(await agenda.getByRole('link', { name: 'Ver pedido' }).nth(1).getAttribute('href'), 'pedidos.html?aba=vendas&tipo=alugueis');
    assert.strictEqual(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    // Um arquivo só leva todos os compromissos para o calendário do aparelho.
    const [file] = await Promise.all([tab.waitForEvent('download'), agenda.getByRole('button', { name: 'Pôr no meu calendário' }).click()]);
    assert.strictEqual(file.suggestedFilename(), 'agenda-kontrat.ics');
    const ics = fs.readFileSync(await file.path(), 'utf8');
    const compact = (value) => value.replaceAll('-', '');
    assert.strictEqual(ics.split('BEGIN:VEVENT').length - 1, 5);
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
    assert.ok(ics.includes('UID:visita-o1@kontrat') && ics.includes('DTSTART:' + compact(isoDay(0)) + 'T170000Z'), 'visita com hora: ' + ics);
    assert.ok(ics.includes('UID:retirada-r1@kontrat\r\n') && ics.includes('DTSTART;VALUE=DATE:' + compact(isoDay(1))), 'retirada no dia todo');
    assert.ok(ics.includes('SUMMARY:Pintura de parede') && ics.includes('SUMMARY:Retirada: Furadeira') && ics.includes('DESCRIPTION:Entregar para @benedito'));
    // Calendário: dias com compromisso marcados; tocar num dia mostra só ele.
    const calendar = agenda.locator('.rental-calendar');
    const month = (value) => value.slice(0, 7);
    const marked = (await calendar.locator('.has-event').evaluateAll((list) => list.map((node) => node.dataset.day)));
    assert.deepStrictEqual(marked, [0, 1, 4].map(isoDay).filter((value) => month(value) === month(isoDay(0))));
    const pick = async (ahead) => {
      if (!await calendar.locator('[data-day="' + isoDay(ahead) + '"]').count()) await calendar.getByRole('button', { name: 'Próximo mês' }).click();
      await calendar.locator('[data-day="' + isoDay(ahead) + '"]').click();
    };
    await pick(1);
    assert.strictEqual(await agenda.locator('article').count(), 1);
    assert.match(await agenda.locator('article').textContent(), /Retirada/);
    assert.strictEqual(await calendar.locator('[data-day="' + isoDay(1) + '"]').getAttribute('aria-pressed'), 'true');
    await pick(2);
    assert.strictEqual(await agenda.locator('article').count(), 0);
    await agenda.getByText('Nada marcado neste dia.').waitFor();
    await agenda.getByRole('button', { name: 'Ver todos os dias' }).click();
    assert.strictEqual(await agenda.locator('article').count(), 5);
    assert.strictEqual(await calendar.locator('[aria-pressed="true"]').count(), 0);
    assert.strictEqual(await agenda.getByRole('button', { name: 'Pôr no meu calendário' }).count(), 1, 'o botão fica depois de escolher um dia');
    const place = async (width) => {
      await tab.setViewportSize({ width, height: 900 });
      // As duas caixas na mesma leitura: a rolagem muda com o tamanho da janela.
      return tab.evaluate(() => ['.rental-calendar', 'article'].map((part) => document.querySelector('[data-orders-agenda] ' + part).getBoundingClientRect().toJSON()));
    };
    let [side, first] = await place(1280);
    assert.ok(side.x >= first.x + first.width, 'no computador o calendário fica ao lado');
    [side, first] = await place(390);
    assert.ok(side.y + side.height <= first.y, 'no celular o calendário fica em cima ');
    if (process.env.SHOTS) for (const [width, name] of [[390, 'celular'], [820, 'tablet'], [1280, 'computador']]) {
      await tab.setViewportSize({ width, height: 900 });
      await tab.waitForTimeout(300);
      await tab.screenshot({ path: process.env.SHOTS + '/agenda-' + name + '.png', fullPage: true });
    }
    // Daqui em diante no computador, onde o botão Agenda fica na própria tela.
    await tab.setViewportSize({ width: 1280, height: 900 });
    await back.click();
    assert.strictEqual(await agenda.isVisible(), false);
    assert.strictEqual(await chip.isVisible(), true);
    assert.strictEqual(await tab.locator('[data-orders-kind] .is-active').getAttribute('data-kind'), 'services');
    // Quem veio de Compras e aluguéis volta para lá.
    await tab.locator('[data-orders-kind] [data-kind="items"]').click();
    await chip.click();
    await back.click();
    assert.strictEqual(await tab.locator('[data-orders-kind] .is-active').getAttribute('data-kind'), 'items');
    await tab.close();

    // Enquanto carrega, o desenho já tem o formato da agenda: calendário e cartões.
    for (const width of [390, 1280]) {
      tab = await open({ data: DATA, hang: 'rental_requests' }, '?tipo=agenda', width);
      const waiting = tab.locator('[data-orders-agenda]');
      const block = await waiting.locator('.orders-agenda__calendar').boundingBox();
      const line = await waiting.locator('.orders-agenda__list .orders-agenda__skeleton').first().boundingBox();
      assert.ok(Math.abs(block.height - 315) <= 30, 'altura do calendário: ' + block.height);
      assert.ok(width > 1100 ? block.x >= line.x + line.width : block.y + block.height <= line.y, 'lugar do calendário em ' + width);
      if (process.env.SHOTS) await tab.screenshot({ path: process.env.SHOTS + '/espera-' + width + '.png' });
      await tab.close();
    }

    // Endereço direto abre a agenda; sem nada marcado, uma frase.
    tab = await open({ data: {} }, '?tipo=agenda');
    await tab.getByText('Nada marcado por enquanto.').waitFor();
    await tab.close();

    // Falha de leitura é dita, sem parecer agenda vazia.
    tab = await open({ data: DATA, fail: 'rental_requests' }, '?tipo=agenda');
    await tab.getByText('Não foi possível carregar a agenda.').waitFor();
    assert.strictEqual(await tab.getByText('Nada marcado por enquanto.').count(), 0);
    // O banco voltou: o botão traz a agenda sem recarregar a página.
    await tab.evaluate(() => { window.down = ''; });
    await tab.locator('[data-orders-agenda]').getByRole('button', { name: 'Tentar novamente' }).click();
    await tab.locator('[data-orders-agenda] article').first().waitFor();
    assert.strictEqual(await tab.locator('[data-orders-agenda] .doke-error-state').count(), 0);
    await tab.close();
    // O filtro é uma lista só, com os números; o botão mostra quantos esperam você.
    tab = await open({ data: {} });
    await tab.evaluate(() => {
      document.querySelectorAll('[data-orders-quick-filters], .orders-list').forEach((node) => { node.hidden = false; });
      document.querySelector('.orders-list').innerHTML = ['quoted', 'completed', 'completed'].map((status) =>
        '<article class="order-card" data-status="' + status + '" data-needs-you="' + (status === 'quoted') + '">' + status + '</article>').join('');
      window.DokeInitOrdersActionPanels = () => {};
    });
    // Navegação interna: a lista suspensa carrega antes de a tela de Pedidos entrar na página.
    await tab.evaluate(() => { window.filterBox = document.querySelector('[data-orders-quick-filters]'); window.filterMark = document.createComment('filtro'); window.filterBox.replaceWith(window.filterMark); });
    for (const script of ['core/order-turn.js', 'components/doke-lite-select.js']) await tab.addScriptTag({ url: origin + '/assets/js/' + script });
    await tab.evaluate(() => window.filterMark.replaceWith(window.filterBox));
    await tab.addScriptTag({ url: origin + '/assets/js/pages/pedidos.js' });
    const filter = tab.locator('[data-orders-quick-filters] .doke-select__trigger');
    await filter.waitFor();
    assert.match(await filter.textContent(), /Todos/);
    assert.strictEqual((await tab.locator('[data-orders-quick-count]').textContent()).trim(), '1');
    await filter.click();
    const options = tab.locator('.doke-select-menu [role="option"]');
    assert.deepStrictEqual(await options.allTextContents(), ['Todos', 'Aguardando você (1)', 'Concluídos (2)']);
    await options.nth(2).click();
    assert.match(await filter.textContent(), /Concluídos \(2\)/);
    assert.strictEqual(await tab.locator('.order-card:visible').count(), 2);
    assert.strictEqual(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.SHOTS) for (const [width, name] of [[390, 'celular'], [820, 'tablet'], [1280, 'computador']]) {
      await tab.setViewportSize({ width, height: 700 });
      await tab.waitForTimeout(300);
      await tab.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); document.querySelectorAll('[data-orders-hydration-skeleton]').forEach((node) => { node.hidden = true; }); });
      await tab.screenshot({ path: process.env.SHOTS + '/topo-' + name + '.png' });
    }
    await tab.close();
    console.log('orders agenda: ok');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
