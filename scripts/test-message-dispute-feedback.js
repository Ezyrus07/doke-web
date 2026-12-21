'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const script = fs.readFileSync('assets/js/pages/mensagens.js', 'utf8');
const source = script.slice(script.indexOf('    const pendingCompletionCommands'), script.indexOf('    const reviewOrder ='));
const running = [];
const conversation = { order: { id: 'order' } };
const finance = {
  async uploadOrderEvidence() { return 'evidence'; },
  async getOrderEvidenceUrl() {
    running.push('generate-preview');
    return 'preview';
  }
};
const state = {
  window: { Doke: { financeRepository: finance } },
  activeId: 'conversation',
  conversations: { conversation },
  completionRows: new Map(),
  syncConversationOrderStatus(current, order) { current.order = order; },
  renderThread() {},
  showCopyToast() { running.push('confirmation'); },
  console: { warn() {} }
};
const settle = vm.runInNewContext(source + '\nsettleCompletion;', state);
const button = { closest() { return null; }, setAttribute() {} };

async function main() {
  let finish;
  const command = settle(button, 'order', {}, async () => {
    running.push('decision');
    await new Promise((resolve) => { finish = resolve; });
    return 'disputed';
  }, 'Contestação enviada');
  assert.equal(await settle(button, 'order', {}, () => {
    assert.fail('A second command must not run while the first is pending');
  }), false);
  finish();
  assert.equal(await command, true);
  assert.equal(conversation.order.status, 'disputed');
  assert.deepEqual(running, ['decision', 'confirmation']);
  assert.equal(await settle(button, 'order', null, async () => { throw new Error('Refused'); }), false);
  console.log('Dispute feedback waits for the decision and does not wait for a preview.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
