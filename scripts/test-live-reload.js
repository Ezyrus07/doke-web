// A lista de pedidos se atualiza sozinha com um aviso novo, e não repete por causa dos antigos.
const assert = require('assert');
const path = require('path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="lista"></div>');
    await page.addScriptTag({ path: path.join(__dirname, '..', 'assets/js/components/live-reload.js') });
    await page.evaluate(() => {
      window.times = 0;
      window.KontratLiveReload.watch(document.querySelector('#lista'), /^rental_/, () => { window.times += 1; });
      window.emit = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail }));
    });
    const times = async () => { await page.waitForTimeout(500); return page.evaluate(() => window.times); };
    const old = { id: 'a', type: 'rental_decision' };
    await page.evaluate((item) => window.emit('doke:notifications-synced', { items: [item] }), old);
    assert.strictEqual(await times(), 0, 'o que já existia não recarrega');
    await page.evaluate((item) => window.emit('doke:notifications-synced', { items: [item, { id: 'b', type: 'message_received' }] }), old);
    assert.strictEqual(await times(), 0, 'aviso de outro assunto não recarrega');
    await page.evaluate((item) => window.emit('doke:notifications-synced', { items: [item, { id: 'c', type: 'rental_request' }] }), old);
    assert.strictEqual(await times(), 1);
    await page.evaluate(() => window.emit('doke:notification-created', { notification: { id: 'c', type: 'rental_request' } }));
    assert.strictEqual(await times(), 1, 'o mesmo aviso pelos dois caminhos conta uma vez');
    // Quem está digitando na lista não perde o que escreveu.
    await page.evaluate(() => { document.querySelector('#lista').innerHTML = '<input>'; document.querySelector('input').value = '12,00';
      window.emit('doke:notification-created', { notification: { id: 'e', type: 'rental_request' } }); });
    assert.strictEqual(await times(), 1, 'campo preenchido segura a atualização');
    await page.evaluate(() => { document.querySelector('input').value = ''; window.emit('doke:notification-created', { notification: { id: 'f', type: 'rental_request' } }); });
    assert.strictEqual(await times(), 2);
    await page.evaluate(() => { document.querySelector('#lista').remove(); window.emit('doke:notification-created', { notification: { id: 'd', type: 'rental_request' } }); });
    assert.strictEqual(await times(), 2, 'lista que saiu da tela não recarrega');
    console.log('Live reload: PASS');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
