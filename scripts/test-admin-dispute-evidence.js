'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const source = fs.readFileSync('assets/js/pages/admin.js', 'utf8');
const start = source.indexOf('  function disputeEvidenceButton(');
const end = source.indexOf('  async function openDisputeEvidence(', start);
const render = new Function('escapeHtml', source.slice(start, end) + 'return disputeEvidenceButton;')(String);

test('evidence buttons point to the folder of the order and its uploader', () => {
  const orderId = 'order-1';
  const clientId = 'client-1';
  assert.match(render(orderId, clientId, 'order-1/client-1/photo.png', 'Abrir foto do cliente'), /data-admin-dispute-evidence="order-1\/client-1\/photo.png"/);
  assert.equal(render(orderId, clientId, 'order-2/client-1/photo.png', 'Abrir'), '');
  assert.equal(render(orderId, clientId, 'order-1/pro-1/photo.png', 'Abrir'), '');
  assert.equal(render(orderId, clientId, 'order-1/client-1/other/photo.png', 'Abrir'), '');
  assert.equal(render(orderId, clientId, 'order-1/client-1/file.pdf', 'Abrir'), '');
  assert.equal(render(orderId, clientId, null, 'Abrir'), '');
});
