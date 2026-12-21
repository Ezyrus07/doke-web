'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const source = fs.readFileSync('assets/js/repositories/finance-repository.js', 'utf8');
const start = source.indexOf('  function uploadOrderEvidence(');
const end = source.indexOf('  function getOrderEvidenceUrl(', start);
const makeUploader = new Function(
  'getSupabaseClient', 'getCurrentSupabaseUser', 'root',
  source.slice(start, end) + 'return uploadOrderEvidence;'
);

test('order evidence accepts JPEG and WEBP and rejects oversize before uploading', async () => {
  const writes = [];
  const client = {
    storage: {
      from(bucket) {
        assert.equal(bucket, 'order-evidence');
        return {
          async upload(path, file, options) {
            writes.push({ path, size: file.size, type: options.contentType });
            return { error: null };
          }
        };
      }
    }
  };
  const upload = makeUploader(() => client, async () => ({ id: 'buyer' }), {
    crypto: { randomUUID: () => 'file-id' }
  });
  const limit = 5 * 1024 * 1024;
  for (const [type, extension] of [['image/jpeg', 'jpg'], ['image/webp', 'webp']]) {
    await assert.rejects(upload('order', { type, size: limit + 1 }), /ultrapassa o limite de 5 MB/);
    assert.equal(await upload('order', { type, size: limit }), 'order/buyer/file-id.' + extension);
  }
  assert.deepEqual(writes, [
    { path: 'order/buyer/file-id.jpg', size: limit, type: 'image/jpeg' },
    { path: 'order/buyer/file-id.webp', size: limit, type: 'image/webp' }
  ]);
});
