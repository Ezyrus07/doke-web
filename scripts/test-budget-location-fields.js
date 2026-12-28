'use strict';
// Orçamento pede só bairro e cidade: campos na própria etapa, UF do anúncio e bloqueio se faltar.
const fs = require('fs'), path = require('path'), assert = require('node:assert/strict');
const { chromium } = require('playwright');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const markup = JSON.parse(read('assets/js/patterns/budget-modal.js').match(/host\.innerHTML = ("(?:[^"\\]|\\.)*");/)[1]);

(async () => {
  const browser = await chromium.launch();
  const open = async (service) => {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><body></body>');
    for (const file of ['assets/js/patterns/budget-address.js', 'assets/js/patterns/budget-flow.js']) await page.addScriptTag({ content: read(file) });
    await page.evaluate(async ([html, service]) => {
      window.Doke = { services: { services: { getById: async () => service } } };
      const host = document.createElement('div');
      host.innerHTML = html;
      document.body.append(host);
      host.querySelector('[data-budget-ready]').hidden = false;
      host.querySelector('#budget-request-dialog').showModal();
      await window.KontratBudgetFlow(host.querySelector('[data-budget-page]'), new URLSearchParams({ serviceId: 's1' }), { hydration: { mark() {}, error(error) { throw error; } }, isOwner: () => false });
      host.querySelector('[data-step-next]').disabled = false;
      host.querySelector('[data-details-input]').value = 'Pintar a sala e dois quartos com manchas.';
    }, [markup, service]);
    // Descrição e "Para quando?" vêm antes; a terceira tela é a do local (online pula direto).
    await page.click('[data-step-next]');
    await page.click('[data-step-next]');
    return page;
  };
  const onReview = (page) => page.isVisible('[data-step-panel="revisao"]');

  let page = await open({ id: 's1', status: 'active', title: 'Pintura', location: 'Salvador, BA' });
  assert.equal(await page.isVisible('[data-budget-state]'), false);
  assert.equal(await page.locator('[data-open-address-modal]').count(), 0);
  await page.click('[data-step-next]');
  assert.equal(await onReview(page), false, 'sem bairro não avança');
  await page.fill('[data-budget-location-input="bairro"]', 'Pituba');
  await page.fill('[data-budget-location-input="cidade"]', 'Salvador');
  await page.click('[data-step-next]');
  assert.equal(await onReview(page), true);
  assert.equal(await page.textContent('[data-budget-review-address]'), 'Pituba, Salvador');
  assert.equal(await page.inputValue('[data-address-required]'), 'Pituba · Salvador · BA', 'a UF do anúncio segue no pedido');

  page = await open({ id: 's1', status: 'active', title: 'Pintura' });
  assert.equal(await page.isVisible('[data-budget-state]'), true, 'sem UF conhecida, pergunta');

  page = await open({ id: 's1', status: 'active', title: 'Aula', serviceMode: 'online' });
  assert.equal(await page.isVisible('[data-budget-location]'), false);
  assert.equal(await onReview(page), true, 'online não pede local');

  await browser.close();
  console.log('PASS budget location fields');
})().catch((error) => { console.error(error); process.exit(1); });
