'use strict';
// Pedido de orçamento: uma pergunta por tela, até o envio. Cobre sucesso, erro e quem não pode pedir.
const fs = require('fs'), path = require('path'), assert = require('node:assert/strict');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const markup = JSON.parse(read('assets/js/patterns/budget-modal.js').match(/host\.innerHTML = ("(?:[^"\\]|\\.)*");/)[1]);

(async () => {
  const browser = await chromium.launch();
  const open = async (service, { owner = false, saved = null, fail = false, guide = null } = {}) => {
    const page = await browser.newPage();
    await page.route('http://kontrat.test/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><body></body>' }));
    await page.goto('http://kontrat.test/');
    if (guide) await page.evaluate((value) => sessionStorage.setItem('kontrat.guide.request', JSON.stringify(value)), guide);
    await page.addStyleTag({ content: read('assets/css/patterns/budget-modal.css') });
    for (const file of ['assets/js/core/error-text.js', 'assets/js/core/service-price.js', 'assets/js/components/forms/form-guided-progress.js', 'assets/js/patterns/budget-address.js', 'assets/js/patterns/budget-flow.js']) await page.addScriptTag({ content: read(file) });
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

  // Quem veio do guia da busca encontra o que escreveu; o de outro anúncio não entra.
  const told = 'Meu chuveiro parou de esquentar. Para quando: hoje.';
  let guided = await open(service, { guide: { service: 's1', text: told } });
  assert.equal(await guided.inputValue('[data-details-input]'), told);
  await guided.close();
  guided = await open(service, { guide: { service: 'outro', text: told } });
  assert.equal(await guided.inputValue('[data-details-input]'), '');
  await guided.close();

  // Quem procura outra pessoa leva o texto do pedido que não foi para a frente, só para o mesmo tipo de serviço.
  guided = await open({ ...service, category: 'Pintura' }, { guide: { category: 'pintura', text: told } });
  assert.equal(await guided.inputValue('[data-details-input]'), told);
  assert.equal(await guided.evaluate(() => sessionStorage.getItem('kontrat.guide.request')), null, 'o texto vale para um pedido só');
  await guided.close();
  guided = await open({ ...service, category: 'Elétrica' }, { guide: { category: 'Pintura', text: told } });
  assert.equal(await guided.inputValue('[data-details-input]'), '');
  await guided.close();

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

  // Período: só depois do dia; aparece o que a pessoa atende naquele dia; "Tanto faz" é o padrão.
  const nextDay = (weekday) => {
    const date = new Date();
    do date.setDate(date.getDate() + 1); while (date.getDay() !== weekday);
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  };
  const periods = () => page.locator('[data-budget-periods] button:visible').allTextContents();
  page = await open({ ...service, availabilitySchedule: [
    { day: 'monday', label: 'Segunda', start: '08:00', end: '18:00' },
    { day: 'tuesday', label: 'Terça', start: '14:00', end: '21:00' }
  ] }, { saved: { bairro: 'Pituba', cidade: 'Salvador', uf: 'BA' } });
  await describe(page);
  await next(page);
  await page.click('[data-budget-date-toggle]');
  assert.deepEqual(await periods(), [], 'sem dia, sem período');
  await page.fill('input[name="data"]', nextDay(1));
  assert.deepEqual(await periods(), ['Manhã', 'Tarde', 'Tanto faz']);
  assert.equal(await page.getAttribute('[data-budget-periods] .is-active', 'data-period'), '');
  await page.click('[data-budget-periods] >> text=Manhã');
  await page.fill('input[name="data"]', nextDay(2));
  assert.deepEqual(await periods(), ['Tarde', 'Noite', 'Tanto faz']);
  assert.equal(await page.getAttribute('[data-budget-periods] .is-active', 'data-period'), '', 'período que o dia não tem volta para Tanto faz');
  await page.click('[data-budget-periods] >> text=Noite');
  await next(page);
  await next(page);
  assert.match(await page.textContent('[data-budget-review-date]'), /, à noite$/);
  await page.click('[data-step-submit]');
  await page.waitForFunction(() => window.sent.length === 1);
  assert.equal(await page.evaluate(() => window.sent[0].shift), 'Noite');

  // Sem escolher, o pedido segue como antes.
  assert.equal(order.shift, 'Flexível');

  // Sem permissão: quem anuncia não pede o próprio serviço.
  page = await open(service, { owner: true });
  assert.match(await page.evaluate(() => window.failure), /pertence a você/);
  assert.equal(await page.isDisabled('[data-step-next]'), true);

  await browser.close();
  console.log('PASS budget four steps');
})().catch((error) => { console.error(error); process.exit(1); });
