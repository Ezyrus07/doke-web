'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const source = fs.readFileSync('assets/js/repositories/finance-repository.js', 'utf8');
const start = source.indexOf('  async function uploadOrderEvidence(');
const end = source.indexOf('  function getOrderEvidenceUrl(', start);
const makeUploader = new Function('getSupabaseClient', source.slice(start, end) + 'return uploadOrderEvidence;');

test('evidence uploads only through server validation and forwards server rejection', async () => {
  const writes = [];
  const limit = 5 * 1024 * 1024;
  const file = { type: 'image/webp', size: limit };
  const upload = makeUploader(() => ({
    functions: {
      async invoke(route, options) {
        writes.push({ route, options });
        return { data: { path: 'order/buyer/server-generated.webp' } };
      }
    }
  }));
  await assert.rejects(upload('order', { size: limit + 1 }), /ultrapassa o limite de 5 MB/);
  assert.equal(await upload('order', file), 'order/buyer/server-generated.webp');
  assert.deepEqual(writes, [{
    route: 'order-evidence-upload?orderId=order',
    options: { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' } }
  }]);
  const reject = makeUploader(() => ({
    functions: { async invoke() { return { error: { context: { status: 422 } } }; } }
  }));
  await assert.rejects(reject('order', file), /imagem JPEG, PNG ou WEBP válida/);
});
