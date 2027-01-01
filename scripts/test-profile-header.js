'use strict';
// Topo do perfil: capa no fundo, foto à esquerda com o nome e a nota ao lado, números numa linha e abas com um traço.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium, webkit, devices } = require('playwright');

const root = path.resolve(__dirname, '..');

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { response.statusCode = 404; return response.end(); }
    response.setHeader('content-type', { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' }[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const failures = [];
  try {
    for (const [engine, options] of [[webkit, devices['iPhone 13']], [webkit, { viewport: { width: 820, height: 1180 }, hasTouch: true }], [chromium, { viewport: { width: 1536, height: 800 } }]]) {
      const browser = await engine.launch();
      try {
        for (const url of ['perfil-profissional.html', 'perfil.html', 'meu-perfil.html']) {
          const context = await browser.newContext(options);
          const page = await context.newPage();
          await page.route((target) => target.origin !== origin, (route) => route.abort());
          // Só o desenho: sem os scripts da página, o topo é preenchido aqui.
          await page.route('**/assets/js/pages/**', (route) => route.abort());
          await page.route('**/assets/js/core/route-guard.js*', (route) => route.abort());
          await page.goto(origin + '/' + url, { waitUntil: 'load' });
          await page.waitForTimeout(900);
          const found = await page.evaluate(() => {
            const hero = document.querySelector('.profile-hero');
            for (let node = hero; node && node !== document.body; node = node.parentElement) {
              node.hidden = false;
              if (getComputedStyle(node).display === 'none') node.style.display = 'block';
            }
            document.querySelectorAll('[data-profile-hydration-skeleton], [data-professional-profile-hydration-skeleton]').forEach((node) => node.remove());
            hero.querySelector('h1').textContent = '@gabriel';
            const score = hero.querySelector('.profile-heading [data-trust-stat]');
            if (score) { score.hidden = false; score.innerHTML = '<a class="kontrat-trust-score" href="#profile-reviews" data-profile-area><span aria-hidden="true">★</span><b>4,8</b> · 4 avaliações</a>'; }
            const meta = hero.querySelector('.profile-heading__meta');
            meta.textContent = 'Gabriel Antônio · Salvador, BA';
            const badge = hero.querySelector('.profile-badges .doke-badge');
            if (badge) badge.hidden = false;
            hero.querySelectorAll('.profile-reputation__item').forEach((item) => { item.hidden = false; item.querySelector('dd').textContent = '3'; });
            const box = (node) => node.getBoundingClientRect();
            const all = box(hero);
            const inset = (node) => Math.round(box(node).left - all.left);
            const cover = box(hero.querySelector('.profile-hero__cover'));
            const avatar = hero.querySelector('.profile-avatar');
            const name = hero.querySelector('h1');
            const action = hero.querySelector('.profile-actions');
            const stats = hero.querySelector('.profile-reputation');
            const item = hero.querySelector('.profile-reputation__item');
            const columns = [...hero.querySelectorAll('.profile-reputation__item')].map((node) => {
              const number = box(node.querySelector('dd')), label = box(node.querySelector('dt'));
              return { width: Math.round(box(node).width), above: number.bottom <= label.top + 2, off: Math.abs((number.left + number.width / 2) - (label.left + label.width / 2)) };
            });
            const tabs = [...hero.querySelectorAll('.profile-tabs__item')];
            const active = getComputedStyle(tabs[0]), other = getComputedStyle(tabs[1]);
            return {
              phone: innerWidth <= 560,
              columns,
              cover: Math.round(cover.height),
              avatarInset: inset(avatar),
              overlaps: box(avatar).top < cover.bottom && box(avatar).bottom > cover.bottom,
              nameBeside: box(name).left >= box(avatar).right && box(name).top >= cover.bottom - 2,
              score: score ? box(score).top >= box(name).bottom - 2 && box(score).left >= box(avatar).right : null,
              badge: badge ? Math.round(box(badge).width) : null,
              badgeBeside: badge ? Math.abs((box(badge).top + box(badge).height / 2) - (box(name).top + box(name).height / 2)) < 16 : null,
              actionInset: inset(action), actionWidth: Math.round(box(action).width),
              actionLast: stats ? box(action).top >= box(stats).bottom - 2 : box(action).top >= box(avatar).bottom - 2,
              statsInset: item ? inset(item) : null,
              oneLine: item ? Math.abs(box(item.querySelector('dd')).bottom - box(item.querySelector('dt')).bottom) <= 4 && box(item.querySelector('dd')).right <= box(item.querySelector('dt')).left : null,
              tabInset: inset(tabs[0]),
              tab: [active.borderBottomColor, other.borderBottomColor, active.backgroundColor],
              line: [active.borderBottomWidth, active.borderTopLeftRadius],
              solid: hero.querySelectorAll('.profile-actions .doke-btn--primary').length,
              mark: hero.querySelectorAll('.profile-hero__cover-mark').length,
              sideScroll: document.documentElement.scrollWidth - innerWidth
            };
          });
          const where = url + ' ' + options.viewport.width;
          try {
            assert.ok(found.cover >= 100, 'capa no fundo');
            assert.ok(found.avatarInset >= 8 && found.avatarInset <= 40 && found.overlaps, 'foto à esquerda, sobre a capa');
            assert.ok(found.nameBeside, 'nome ao lado da foto, abaixo da capa');
            if (url !== 'meu-perfil.html') assert.equal(found.score, true, 'nota embaixo do nome');
            if (found.badge !== null) assert.ok(found.badge <= 30 && found.badgeBeside, 'selo pequeno ao lado do nome');
            assert.ok(found.actionLast && Math.abs(found.actionInset - found.avatarInset) <= 4 && found.actionWidth <= 440, 'botões por último, alinhados com a foto');
            if (found.statsInset !== null) {
              assert.ok(Math.abs(found.statsInset - found.avatarInset) <= 4, 'números alinhados com a foto');
              if (found.phone) {
                const widths = found.columns.map((column) => column.width);
                assert.ok(Math.max(...widths) - Math.min(...widths) <= 1, 'no celular, colunas iguais');
                assert.ok(found.columns.every((column) => column.above && column.off <= 1), 'no celular, número em cima do nome, no meio');
              } else assert.ok(found.oneLine, 'número e nome na mesma linha');
            }
            assert.ok(Math.abs(found.tabInset - found.avatarInset) <= 4, 'abas começam na mesma margem');
            assert.ok(found.tab[0] !== found.tab[1] && found.tab[2] === 'rgba(0, 0, 0, 0)', 'aba escolhida só com o traço');
            assert.deepEqual(found.line, ['3px', '0px'], 'o traço aparece, reto');
            assert.equal(found.mark, 0, 'capa sem marca escrita');
            if (url !== 'perfil.html') assert.equal(found.solid, 0, 'Editar perfil sem azul cheio');
            assert.ok(found.sideScroll <= 0, 'sem rolagem para o lado');
          } catch (error) { failures.push(where + ': ' + error.message.split('\n')[0] + ' ' + JSON.stringify(found)); }
          await context.close();
        }
      } finally { await browser.close(); }
    }

    // Meus anúncios: só o título e o botão de novo; as estatísticas ficam nos três pontinhos de cada anúncio.
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1536, height: 800 } });
      await page.route((target) => target.origin !== origin, (route) => route.abort());
      await page.route('**/assets/js/pages/**', (route) => route.abort());
      await page.route('**/assets/js/core/route-guard.js*', (route) => route.abort());
      await page.goto(origin + '/perfil-profissional.html', { waitUntil: 'load' });
      await page.evaluate(() => {
        window.Doke = window.Doke || {};
        for (let node = document.querySelector('.profile-service-management'); node && node !== document.body; node = node.parentElement) {
          node.hidden = false;
          if (getComputedStyle(node).display === 'none') node.style.display = 'block';
        }
        document.querySelectorAll('[data-professional-profile-hydration-skeleton]').forEach((node) => node.remove());
      });
      for (const file of ['professional-services-section.js', 'profile-quote-template-metrics.js']) {
        await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'assets/js/pages/profile', file), 'utf8') });
      }
      const show = (services) => page.evaluate((list) => {
        window.Doke.professionalServicesSection.render({ services: list, owner: true, countSelector: '[data-professional-services-count]' });
        window.DokeInitProfileQuoteTemplateMetrics(list);
        window.Doke.professionalServicesSection.bindOwnerActions({ root: document });
        const seen = (selector) => !!document.querySelector(selector)?.checkVisibility();
        return { count: seen('[data-professional-services-count]'), filters: seen('[data-professional-services-filters]'), stats: seen('.profile-service-management__actions [data-quote-metrics-toggle]'), create: seen('.profile-service-management__create') };
      }, services);
      const ad = (id, status) => ({ id, title: 'Anúncio ' + id, status, moderationStatus: 'published' });
      assert.deepEqual(await show([ad('a1', 'active')]), { count: false, filters: false, stats: false, create: true }, 'só título e Novo');
      await page.click('[data-profile-service-menu-trigger]');
      await page.click('[role="menuitem"][data-quote-metrics-toggle]');
      assert.equal(await page.isVisible('[data-quote-template-metrics]'), true, 'abre as estatísticas');
      assert.equal(await page.isVisible('[data-profile-service-menu-popover]'), false, 'menu fecha');
      await page.click('[data-quote-metrics-close]');
      assert.equal(await page.isVisible('[data-quote-template-metrics]'), false, 'fecha as estatísticas');
      assert.equal((await show([ad('a1', 'active'), ad('a2', 'inactive')])).filters, true, 'com inativo, o filtro volta');
    } finally { await browser.close(); }
  } finally { server.close(); }
  assert.deepEqual(failures, []);
  console.log('PASS topo do perfil');
})().catch((error) => { console.error(error.actual || error); process.exit(1); });
