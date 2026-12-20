'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

test('certificate removal retires the record before cleaning up the photo', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../assets/js/components/profile-certificates.js'), 'utf8');
  const buttons = [];
  const calls = [];
  const box = { replaceChildren() {} };
  const row = { id: 'certificate', professional_id: 'owner', status: 'approved' };
  let removeError;
  let rows = [row];
  const query = {
    eq() { return this; },
    order() { return this; },
    then(resolve) { return Promise.resolve({ data: rows }).then(resolve); }
  };
  const api = {
    auth: { async getSession() { return { data: { session: { user: { id: 'owner' } } } }; } },
    from() {
      return {
        select() { calls.push('load'); return query; },
        delete() {
          return { async eq(_column, id) {
            assert.equal(id, row.id);
            calls.push('record');
            if (!removeError) rows = [];
            return { error: removeError };
          } };
        }
      };
    },
    storage: { from() {
      return {
        async createSignedUrls() { return { data: [] }; },
        async remove(paths) {
          assert.deepEqual(Array.from(paths), ['owner/certificate']);
          calls.push('file');
          return { error: null };
        }
      };
    } }
  };
  const document = {
    getElementById: () => ({ querySelector: selector => selector === '[data-profile-certificates]' ? box : null }),
    createElement(tag) {
      return {
        dataset: {}, setAttribute() {}, append() {}, replaceChildren() {},
        addEventListener(event, handler) { if (tag === 'button' && event === 'click') buttons.push(handler); }
      };
    }
  };
  const window = { DokeSupabase: { getClient: () => api }, DokeDialog: { confirm: async () => true } };
  vm.runInNewContext(source, { window, document, console });
  await window.KontratProfileCertificates.mount('owner');

  removeError = new Error('database unavailable');
  await buttons[0]();
  assert.deepEqual(calls, ['load', 'record']);

  removeError = null;
  await buttons[0]();
  assert.deepEqual(calls, ['load', 'record', 'record', 'file', 'load']);
});
