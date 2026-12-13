'use strict';
// Fotos do pedido sem o lifecycle: pasta do pedido e de quem envia; lista pelo que o servidor deixa ver.
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const ORDER = '22222222-2222-4222-8222-222222222222';
const CLIENT = '11111111-1111-4111-8111-111111111111';

function load({ denied = false, failUpload = false } = {}) {
  const calls = [];
  const bucket = {
    async upload(path) { calls.push(['upload', path]); return failUpload ? { error: new Error('recusado') } : { data: {} }; },
    async list(folder) {
      calls.push(['list', folder]);
      if (denied) return { data: [] }; // RLS: quem não participa recebe lista vazia
      if (folder === 'orders/' + ORDER) return { data: [{ name: CLIENT, id: null }] };
      return { data: [{ name: 'a.jpg', id: '1', metadata: { mimetype: 'image/jpeg', size: 10 } }, { name: 'b.pdf', id: '2', metadata: { mimetype: 'application/pdf', size: 20 } }] };
    },
    async createSignedUrl(path) { return { data: { signedUrl: 'https://x.test/' + path } }; }
  };
  const client = { storage: { from: () => bucket }, auth: { async getSession() { return { data: { session: { user: { id: CLIENT } } } }; } } };
  const sandbox = { console: { warn() {} }, Date, Math, Promise, Object, Array, String, Number, Boolean, RegExp, JSON, Map, setTimeout, clearTimeout,
    document: { documentElement: { setAttribute() {} } }, localStorage: { getItem: () => null, setItem() {} },
    DOKE_SUPABASE_CONFIG: { enabled: true, url: 'https://x.test', anonKey: 'k', attachmentLifecycleEnabled: false },
    supabase: { createClient: () => client },
    Doke: { session: { getCurrentUser: () => ({ id: CLIENT }) } } };
  sandbox.window = sandbox;
  vm.runInNewContext(fs.readFileSync('assets/js/repositories/attachments-repository.js', 'utf8'), sandbox);
  return { repo: sandbox.Doke.repositories.attachments, calls };
}

const photo = { name: 'sala.jpg', type: 'image/jpeg', size: 10 };

(async () => {
  const ok = load();
  const [sent] = await ok.repo.uploadOrderFiles(ORDER, [photo]);
  assert(new RegExp('^orders/' + ORDER + '/' + CLIENT + '/[^/]+\\.jpg$').test(sent.path), sent.path);
  assert.strictEqual(sent.source, 'order');

  const listed = await ok.repo.listOrderFiles(ORDER);
  assert.strictEqual(listed.map(item => item.name).join(), 'Foto 1,Documento 2');
  assert(listed.every(item => item.url.startsWith('https://x.test/orders/' + ORDER)));

  assert.strictEqual(await load().repo.countOrderFiles(ORDER), 2);
  assert.strictEqual(await load({ denied: true }).repo.countOrderFiles(ORDER), 0);
  await assert.rejects(load({ failUpload: true }).repo.uploadOrderFiles(ORDER, [photo]), /Não foi possível enviar/);
  await assert.rejects(load().repo.uploadOrderFiles(ORDER, [{ name: 'v.mp4', type: 'video/mp4', size: 10 }]), /foto/);
  await assert.rejects(load().repo.uploadOrderFiles('ped-local', [photo]));
  assert.strictEqual((await load({ denied: true }).repo.listOrderFiles(ORDER)).length, 0);
  assert.strictEqual((await load().repo.listOrderFiles('ped-local')).length, 0);
  console.log('PASS order photos direct upload');
})().catch(error => { console.error(error); process.exit(1); });
