'use strict';
// O cartão mostra a foto do perfil da outra pessoa; sem foto, a inicial.
const fs = require('fs'), assert = require('node:assert/strict');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const service = read('assets/js/services/orders-service.js');
const block = service.slice(service.indexOf('  var partyHandleCache'), service.indexOf('  function normalizeOrdersFromProvider'));
const ids = { pro: '11111111-1111-4111-8111-111111111111', cli: '22222222-2222-4222-8222-222222222222' };
const profiles = { [ids.pro]: { username: 'gabriel', avatarUrl: 'https://x.test/g.jpg' }, [ids.cli]: { username: 'cliente', avatarUrl: '' } };
const withPartyHandles = new Function('services', 'normalizeText', block + 'return withPartyHandles;')(
  { profile: { getById: async (id) => profiles[id] } }, (v) => String(v || '').trim());

(async () => {
  const order = await withPartyHandles({ professionalId: ids.pro, clientId: ids.cli });
  assert.equal(order.providerName, '@gabriel');
  assert.equal(order.providerAvatarUrl, 'https://x.test/g.jpg');
  assert.equal(order.clientName, '@cliente');
  assert.equal(order.clientAvatarUrl, undefined);
  const cards = read('assets/js/pages/pedidos-local-orders.js');
  assert.match(cards, /professionalView \? order\.clientAvatarUrl : order\.providerAvatarUrl/);
  assert.doesNotMatch(read('assets/css/components/domain/doke-domain-cards.css'), /\.order-card, \.wallet-panel\):focus-within/);
  console.log('PASS pedidos card photo');
})().catch((error) => { console.error(error.message.slice(0, 300)); process.exit(1); });
