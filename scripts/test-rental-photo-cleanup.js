'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const source = fs.readFileSync('supabase/functions/transaction-attachment-cleanup/index.ts', 'utf8');
const start = source.indexOf('  const { data: rentalDrafts, error: rentalError }');
const end = source.indexOf('  console.info', start);
const run = new Function('serviceClient', 'return (async () => { let removed = 0, failed = 0;'
  + source.slice(start, end) + 'return { removed, failed }; })();');

test('the browser reserves the rental and stage before uploading', async () => {
  const rental = fs.readFileSync('assets/js/components/rental-box.js', 'utf8');
  const upload = new Function('root', 'PHOTOS', rental.slice(rental.indexOf('  async function uploadRentalDraft('),
    rental.indexOf('  const handOver =')) + 'return uploadRentalDraft;')(
    { DokePortfolioComposer: { shrink: async (file) => file } }, 'rental-photos'
  );
  const events = [];
  const api = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'renter' } } } }) },
    rpc: async (name, args) => { events.push([name, args]); return { data: 'draft' }; },
    storage: { from: (bucket) => ({ upload: async (path) => { events.push([bucket, path]); return {}; } }) }
  };
  assert.equal(await upload(api, 'rental', 'return', { type: 'image/png' }), 'draft');
  assert.deepEqual(events, [
    ['reserve_rental_photo_draft', { p_id: 'rental', p_stage: 'return' }],
    ['rental-photos', 'renter/draft']
  ]);
  api.rpc = async () => ({ error: new Error('DOKE_RENTAL_PHOTO_DRAFT_LIMIT') });
  await assert.rejects(upload(api, 'rental', 'return', { type: 'image/png' }), /DRAFT_LIMIT/);
  assert.equal(events.length, 2);
});

test('rental cleanup removes only claimed drafts and confirms only successful deletions', async () => {
  const calls = [];
  const client = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      return name === 'claim_rental_photo_cleanup'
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
    ['claim_rental_photo_cleanup', { p_limit: 100 }],
    ['rental-photos', 'expired'],
    ['finish_rental_photo_cleanup', { p_path: 'expired' }],
    ['rental-photos', 'retry'],
    ['claim_service_evidence_cleanup', { p_limit: 100 }]
  ]);
});
