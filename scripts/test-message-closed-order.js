'use strict';
// Pedido cancelado, ou ainda não aceito, não recebe mensagem: nem pela API, nem direto no banco.
const assert = require('assert');
const fs = require('fs');
const { sendMessage } = require('../backend/modules/messaging/messaging-service');

const ME = '11111111-1111-4111-8111-111111111111';
const PEER = '22222222-2222-4222-8222-222222222222';
const CONVERSATION = '33333333-3333-4333-8333-333333333333';
const ORDER = '44444444-4444-4444-8444-444444444444';

const fake = (status, inserted) => ({
  from(table) {
    const row = {
      conversations: { id: CONVERSATION, order_id: ORDER, client_id: ME, professional_id: PEER, status: 'active', messages: [] },
      orders: { id: ORDER, client_id: ME, professional_id: PEER, status },
      messages: { id: '55555555-5555-4555-8555-555555555555', conversation_id: CONVERSATION, sender_id: ME, body: 'Oi', status: 'sent' },
    }[table];
    const query = {
      select: () => query,
      eq: () => query,
      update: () => query,
      insert: () => { inserted.push(table); return query; },
      maybeSingle: async () => ({ data: row }),
      single: async () => ({ data: row }),
      then: (resolve) => resolve({ data: row }),
    };
    return query;
  },
});

const send = async (status, actorId = ME) => {
  const inserted = [];
  try {
    await sendMessage({ supabase: fake(status, inserted), body: { body: 'Oi' } }, { id: actorId, role: 'client' }, CONVERSATION);
    return { inserted };
  } catch (error) {
    return { inserted, code: error.code };
  }
};

(async () => {
  for (const status of ['quoted', 'in_progress', 'completed', 'disputed']) {
    assert.deepStrictEqual(await send(status), { inserted: ['messages'] }, status);
  }
  for (const status of ['draft', 'requested']) {
    assert.deepStrictEqual(await send(status), { inserted: [], code: 'DOKE_CONVERSATION_ORDER_NOT_ACCEPTED' }, status);
  }
  assert.deepStrictEqual(await send('cancelled'), { inserted: [], code: 'DOKE_CONVERSATION_ORDER_CLOSED' });
  assert.strictEqual((await send('quoted', '66666666-6666-4666-8666-666666666666')).inserted.length, 0, 'quem não participa');

  // O banco repete a regra para quem grava sem passar pela API.
  const sql = fs.readFileSync('supabase/migrations/20261230270000_message_closed_order_guard.sql', 'utf8');
  assert.match(sql, /before insert on public\.messages/);
  assert.match(sql, /current_user in \('authenticated', 'anon'\)/);
  assert.match(sql, /o\.status in \('draft', 'requested', 'cancelled'\)/);
  console.log('message closed order: ok');
})().catch((error) => { console.error(error); process.exit(1); });
