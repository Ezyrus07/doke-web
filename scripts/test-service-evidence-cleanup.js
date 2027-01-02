'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const source = fs.readFileSync('supabase/functions/transaction-attachment-cleanup/index.ts', 'utf8');
const start = source.indexOf('  const { data: evidence, error: evidenceError }');
const end = source.indexOf('  console.info', start);
const run = new Function('serviceClient', 'return (async () => { let removed = 0, failed = 0;'
  + source.slice(start, end) + 'return { removed, failed }; })();');

test('cleanup removes only reserved candidates and confirms only successful Storage deletes', async () => {
  const calls = [];
  const client = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      return name === 'claim_service_evidence_cleanup'
        ? { data: [{ object_path: 'expired' }, { object_path: 'retry' }] }
        : { error: null };
    },
    storage: { from: (bucket) => ({
      remove: async ([path]) => {
        calls.push([bucket, path]);
        return { error: path === 'retry' ? new Error('Storage indisponível') : null };
      }
    }) }
  };
  assert.deepEqual(await run(client), { removed: 1, failed: 1 });
  assert.deepEqual(calls, [
    ['claim_service_evidence_cleanup', { p_limit: 100 }],
    ['order-evidence-verified', 'expired'],
    ['finish_service_evidence_cleanup', { p_path: 'expired' }],
    ['order-evidence-verified', 'retry']
  ]);
});
