'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const source = fs.readFileSync('assets/js/pages/admin.js', 'utf8');
const start = source.indexOf('  function disputeEvidenceButton(');
const end = source.indexOf('  async function openDisputeEvidence(', start);
const render = new Function('escapeHtml', source.slice(start, end) + 'return disputeEvidenceButton;')(String);

test('each opening downloads with the session, and denial creates no preview', async () => {
  const repo = fs.readFileSync('assets/js/repositories/finance-repository.js', 'utf8');
  const reads = [];
  const client = { storage: { from: (bucket) => ({
    download: async (path, _options, request) => {
      reads.push([bucket, path, request.cache]);
      return reads.length === 1 ? { data: new Blob(['foto']) } : { error: new Error('403') };
    }
  }) } };
  const download = new Function('getSupabaseClient', repo.slice(
    repo.indexOf('  async function downloadOrderEvidence('), repo.indexOf('  function loadDispute(')
  ) + 'return downloadOrderEvidence;')(() => client);
  const notices = [];
  const previews = [];
  const revoked = [];
  const open = new Function('canUseAdmin', 'Doke', 'showToast', 'URL', 'window', source.slice(
    end, source.indexOf('  function renderDisputeHistory(', end)
  ) + 'return openDisputeEvidence;')(
    () => true, { financeRepository: { downloadOrderEvidence: download } },
    (message) => notices.push(message),
    { createObjectURL: () => 'blob:fixture', revokeObjectURL: (url) => revoked.push(url) },
    { DokeChatDialog: { open: async ({ onMount }) => {
      const image = {};
      onMount({ querySelector: () => image });
      previews.push(image.src);
    } } }
  );
  const button = { isConnected: true, dataset: { adminDisputeEvidence: 'order/client/photo.png' } };
  await open(button);
  await open(button);
  assert.deepEqual(reads, Array(2).fill(['order-evidence-verified', 'order/client/photo.png', 'no-store']));
  assert.deepEqual(previews, ['blob:fixture']);
  assert.deepEqual(revoked, previews);
  assert.deepEqual(notices, ['Não foi possível abrir o anexo.']);
  assert.equal(button.disabled, false);
});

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
