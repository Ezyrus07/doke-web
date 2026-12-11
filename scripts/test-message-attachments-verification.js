#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const service = require('../backend/modules/messaging/messaging-service.js');

const CLIENT = '11111111-1111-4111-8111-111111111111';
const PRO = '22222222-2222-4222-8222-222222222222';
const OUTSIDER = '99999999-9999-4999-8999-999999999999';
const CONV = '44444444-4444-4444-8444-444444444444';
const OTHER_CONV = '55555555-5555-4555-8555-555555555555';
const FILE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FILE_ID_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function fake({ objects = [], noStorage = false } = {}) {
  const trace = { inserted: [], listed: [], updated: [] };
  const supabase = {
    from(table) {
      if (table === 'conversations') {
        const q = {
          select() { return q; },
          eq() { return q; },
          update(payload) { trace.updated.push(payload); return q; },
          async maybeSingle() { return { data: { id: CONV, client_id: CLIENT, professional_id: PRO, status: 'active' }, error: null }; },
          then(ok, fail) { return Promise.resolve({ data: null, error: null }).then(ok, fail); }
        };
        return q;
      }
      const m = {
        insert(payload) { trace.inserted.push(payload); this.payload = payload; return this; },
        select() { return this; },
        async maybeSingle() { return { data: Object.assign({ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', created_at: '2026-12-11T12:00:00Z' }, this.payload), error: null }; }
      };
      return m;
    }
  };
  if (!noStorage) {
    supabase.storage = { from(bucket) {
      assert.equal(bucket, 'transaction-attachments');
      return { async list(folder, options) { trace.listed.push([folder, options && options.search]); return { data: objects, error: null }; } };
    } };
  }
  return { supabase, trace };
}

const obj = (name, size, mimetype) => ({ name, metadata: { size, mimetype } });
const send = (env, actor, body) => service.sendMessage({ supabase: env.supabase, body }, actor, CONV);
const mine = { id: CLIENT, role: 'client' };
const path = (conv, user, id, ext) => `conversations/${conv}/${user}/${id}.${ext}`;

(async () => {
  // Foto válida: o servidor confere tipo e tamanho no armazenamento, não no que o navegador diz.
  const ok = fake({ objects: [obj(`${FILE_ID}.png`, 2048, 'image/png')] });
  const sent = await send(ok, mine, { attachments: [{ path: path(CONV, CLIENT, FILE_ID, 'png'), name: 'foto da pia.png', type: 'application/pdf', size: 1 }] });
  assert.equal(sent.status, 'sent');
  assert.equal(sent.message.type, 'image');
  assert.deepEqual(sent.message.attachments[0], { bucket: 'transaction-attachments', path: path(CONV, CLIENT, FILE_ID, 'png'), name: 'foto da pia.png', type: 'image/png', size: 2048 });
  assert.equal(ok.trace.inserted[0].body, '');

  // PDF com texto junto.
  const pdf = fake({ objects: [obj(`${FILE_ID}.pdf`, 5000, 'application/pdf')] });
  const withText = await send(pdf, mine, { text: 'Segue o orçamento', attachments: [{ path: path(CONV, CLIENT, FILE_ID, 'pdf'), name: 'orcamento.pdf' }] });
  assert.equal(withText.message.type, 'attachment');
  assert.equal(withText.message.text, 'Segue o orçamento');

  // Recusas.
  const reject = async (label, env, body, expected = { status: 400 }) => {
    await assert.rejects(send(env, mine, body), expected, label);
    assert.equal(env.trace.inserted.length, 0, label + ': nada pode ser gravado');
  };
  const good = () => fake({ objects: [obj(`${FILE_ID}.png`, 2048, 'image/png')] });
  await reject('caminho de outra conversa', good(), { attachments: [{ path: path(OTHER_CONV, CLIENT, FILE_ID, 'png') }] });
  await reject('caminho de outro usuário', good(), { attachments: [{ path: path(CONV, PRO, FILE_ID, 'png') }] });
  await reject('caminho com ..', good(), { attachments: [{ path: `conversations/${CONV}/${CLIENT}/../${PRO}/${FILE_ID}.png` }] });
  await reject('extensão não permitida', good(), { attachments: [{ path: path(CONV, CLIENT, FILE_ID, 'exe') }] });
  await reject('nome sem uuid', good(), { attachments: [{ path: `conversations/${CONV}/${CLIENT}/foto.png` }] });
  await reject('arquivo que não existe', fake({ objects: [] }), { attachments: [{ path: path(CONV, CLIENT, FILE_ID, 'png') }] });
  await reject('tipo real diferente da extensão', fake({ objects: [obj(`${FILE_ID}.png`, 2048, 'application/pdf')] }), { attachments: [{ path: path(CONV, CLIENT, FILE_ID, 'png') }] });
  await reject('acima de 10 MB', fake({ objects: [obj(`${FILE_ID}.png`, 10 * 1024 * 1024 + 1, 'image/png')] }), { attachments: [{ path: path(CONV, CLIENT, FILE_ID, 'png') }] });
  await reject('arquivo vazio', fake({ objects: [obj(`${FILE_ID}.png`, 0, 'image/png')] }), { attachments: [{ path: path(CONV, CLIENT, FILE_ID, 'png') }] });
  await reject('mesmo arquivo duas vezes', good(), { attachments: [{ path: path(CONV, CLIENT, FILE_ID, 'png') }, { path: path(CONV, CLIENT, FILE_ID, 'png') }] });
  await reject('mais de 4 anexos', good(), { attachments: Array.from({ length: 5 }, (_, i) => ({ path: path(CONV, CLIENT, FILE_ID, 'png') + i })) });
  await reject('anexos que não é lista', good(), { attachments: 'x' });
  await reject('sem texto e sem anexo', good(), { attachments: [] });
  await reject('verificação indisponível', fake({ noStorage: true }), { attachments: [{ path: path(CONV, CLIENT, FILE_ID, 'png') }] }, { code: 'DOKE_ATTACHMENT_VERIFICATION_UNAVAILABLE' });

  // Quem não participa continua barrado antes de qualquer conferência.
  const out = fake({ objects: [obj(`${FILE_ID}.png`, 2048, 'image/png')] });
  await assert.rejects(send(out, { id: OUTSIDER, role: 'client' }, { attachments: [{ path: path(CONV, OUTSIDER, FILE_ID, 'png') }] }), { status: 403 });
  assert.equal(out.trace.listed.length, 0);

  // Mensagem removida não devolve o anexo.
  const removed = service.normalizeMessage({ id: 'x', status: 'removed', body: '', attachments: [{ path: 'a' }] }, { id: CONV });
  assert.deepEqual(removed.attachments, []);
  // Áudio: um arquivo só, tipo real conferido, duração limitada.
  const audioObj = [obj(`${FILE_ID_2}.webm`, 40000, 'audio/webm')];
  const audio = await send(fake({ objects: audioObj }), mine, { attachments: [{ path: path(CONV, CLIENT, FILE_ID_2, 'webm'), name: 'audio.webm', duration: 12.4 }] });
  assert.equal(audio.message.type, 'audio');
  assert.equal(audio.message.attachments[0].duration, 12);
  assert.equal(audio.message.attachments[0].type, 'audio/webm');
  const longAudio = await send(fake({ objects: audioObj }), mine, { attachments: [{ path: path(CONV, CLIENT, FILE_ID_2, 'webm'), duration: 99999 }] });
  assert.equal(longAudio.message.attachments[0].duration, undefined);
  await reject('áudio com tipo de vídeo', fake({ objects: [obj(`${FILE_ID_2}.webm`, 40000, 'video/webm')] }), { attachments: [{ path: path(CONV, CLIENT, FILE_ID_2, 'webm') }] });
  await reject('áudio junto com foto', fake({ objects: [...audioObj, obj(`${FILE_ID}.png`, 2048, 'image/png')] }), { attachments: [{ path: path(CONV, CLIENT, FILE_ID_2, 'webm') }, { path: path(CONV, CLIENT, FILE_ID, 'png') }] });
  // Campos extras num anexo (como um link pronto) não chegam à tela.
  const sanitized = service.normalizeMessage({ id: 'y', status: 'sent', body: '', attachments: [{ path: 'conversations/a/b/c.png', name: 'a/b.png', url: 'javascript:alert(1)', downloadUrl: 'x', type: 'image/png', size: 5 }, { url: 'x' }, null] }, { id: CONV });
  assert.deepEqual(sanitized.attachments, [{ bucket: 'transaction-attachments', path: 'conversations/a/b/c.png', name: 'a_b.png', type: 'image/png', size: 5 }]);
  // Texto puro segue igual.
  const plain = await send(fake(), mine, { text: 'oi' });
  assert.equal(plain.message.type, 'text');

  console.log('MSG-ATTACHMENTS PASS: caminho, tipo e tamanho conferidos no servidor; recusas sem gravar nada.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
