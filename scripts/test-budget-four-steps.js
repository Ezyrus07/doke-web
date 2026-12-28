'use strict';
// Pedido de orçamento: uma pergunta por tela, até o envio. Cobre sucesso, erro e quem não pode pedir.
const fs = require('fs'), path = require('path'), assert = require('node:assert/strict');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const markup = JSON.parse(read('assets/js/patterns/budget-modal.js').match(/host\.innerHTML = ("(?:[^"\\]|\\.)*");/)[1]);

(async () => {
  const browser = await chromium.launch();
  const open = async (service, { owner = false, saved = null, fail = false } = {}) => {
    const page = await browser.newPage();
    await page.route('http://kontrat.test/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><body></body>' }));
    await page.goto('http://kontrat.test/');
    await page.addStyleTag({ content: read('assets/css/patterns/budget-modal.css') });
    for (const file of ['assets/js/components/forms/form-guided-progress.js', 'assets/js/patterns/budget-address.js', 'assets/js/patterns/budget-flow.js']) await page.addScriptTag({ content: read(file) });
    await page.evaluate(async ([html, service, owner, saved, fail]) => {
      if (saved) {
        localStorage.setItem('doke.address-owner.v1', 'u1');
        localStorage.setItem('doke.defaultServiceLocation', JSON.stringify(saved));
      }
      window.sent = [];
      window.Doke = {
        session: { getCurrentUser: () => ({ id: 'u1' }) },
        services: {
          services: { getById: async () => service },
          orders: { create: async (payload) => { if (fail) throw new Error('Falha de rede'); window.sent.push(payload); return { id: 'o1' }; } }
        }
      };
      const host = document.createElement('div');
      host.innerHTML = html;
      document.body.append(host);
      host.querySelector('[data-budget-ready]').hidden = false;
      host.querySelector('#budget-request-dialog').showModal();
      window.failure = '';
      await window.KontratBudgetFlow(host.querySelector('[data-budget-page]'), new URLSearchParams({ serviceId: 's1' }), {
        hydration: { mark() { host.querySelector('[data-step-next]').disabled = false; }, error(error) { window.failure = error.message; } },
        isOwner: () => owner, onSuccess() {}, onSettled() {}, isLeaving: () => false
      });
    }, [markup, service, owner, saved, fail]);
    return page;
  };
  const screen = (page) => page.evaluate(() => [...document.querySelectorAll('[data-step-panel]')].filter((panel) => !panel.hidden).map((panel) => panel.dataset.stepPanel).join());
  const next = (page) => page.click('[data-step-next]');
  const describe = (page) => page.fill('[data-details-input]', 'Pintar a sala e dois quartos com manchas.');
  const service = { id: 's1', status: 'active', title: 'Pintura', location: 'Salvador, BA' };

  // Erro: descrição curta não avança e diz por quê.
  let page = await open(service);
  assert.equal(await screen(page), 'servico');
  await page.fill('[data-details-input]', 'Pintar');
  await next(page);
  assert.equal(await screen(page), 'servico');
  assert.equal(await page.isVisible('[data-details-error]'), true, 'aviso curto na própria tela');
  await describe(page);
  assert.equal(await page.isVisible('[data-details-error]'), false, 'o aviso some ao escrever');

  // Quando: a data fica escondida até a pessoa pedir.
  await next(page);
  assert.equal(await screen(page), 'prazo');
  assert.equal(await page.isVisible('input[name="data"]'), false);
  await page.click('text=Esta semana');
  await page.click('[data-budget-date-toggle]');
  assert.equal(await page.isVisible('input[name="data"]'), true);

  // Onde: sem endereço salvo, os campos aparecem e o bairro é obrigatório.
  await next(page);
  assert.equal(await screen(page), 'local');
  await next(page);
  assert.equal(await screen(page), 'local', 'sem bairro não avança');
  await page.fill('[data-budget-location-input="bairro"]', 'Pituba');
  await page.fill('[data-budget-location-input="cidade"]', 'Salvador');
  await next(page);

  // Conferir: resumo, sem caixinha, e "Mudar" volta para a tela certa.
  assert.equal(await screen(page), 'revisao');
  assert.equal(await page.locator('input[name="confirmacao"]').count(), 0);
  assert.equal(await page.textContent('[data-budget-review-date]'), 'Esta semana');
  assert.equal(await page.textContent('[data-budget-review-address]'), 'Pituba, Salvador');
  assert.equal(await page.isVisible('[data-budget-review-files]'), false, 'sem anexo, sem linha');
  await page.click('[data-budget-edit="prazo"]');
  assert.equal(await screen(page), 'prazo');
  await next(page);
  await next(page);
  await page.click('[data-step-submit]');
  await page.waitForFunction(() => window.sent.length === 1);
  const order = await page.evaluate(() => window.sent[0]);
  assert.equal(order.urgency, 'Esta semana');

  // Erro no envio: continua na conferência e explica.
  page = await open(service, { fail: true, saved: { bairro: 'Pituba', cidade: 'Salvador', uf: 'BA' } });
  await describe(page);
  await next(page);
  await next(page);
  // Endereço salvo aparece pronto; os campos só abrem a pedido.
  assert.equal(await page.isVisible('[data-budget-saved-address]'), true);
  assert.equal(await page.isVisible('[data-budget-location]'), false);
  assert.match(await page.textContent('[data-budget-saved-address]'), /Pituba, Salvador/);
  await page.click('[data-budget-other-address]');
  assert.equal(await page.isVisible('[data-budget-location]'), true);
  await next(page);
  await page.click('[data-step-submit]');
  await page.waitForSelector('[data-budget-submission-status][data-state="error"]');
  assert.equal(await screen(page), 'revisao');

  // Serviço online: não pergunta onde.
  page = await open({ id: 's1', status: 'active', title: 'Aula', serviceMode: 'online' });
  await describe(page);
  await next(page);
  await next(page);
  assert.equal(await screen(page), 'revisao');
  assert.equal(await page.isVisible('[data-budget-review-address]'), false);
  await page.click('text=Voltar');
  assert.equal(await screen(page), 'prazo');

  // Sem permissão: quem anuncia não pede o próprio serviço.
  page = await open(service, { owner: true });
  assert.match(await page.evaluate(() => window.failure), /pertence a você/);
  assert.equal(await page.isDisabled('[data-step-next]'), true);

  await browser.close();
  console.log('PASS budget four steps');
})().catch((error) => { console.error(error); process.exit(1); });
