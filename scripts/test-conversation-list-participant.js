// A lista de conversas vale para quem participa, seja qual for o tipo da conta: conta profissional
// que aluga ou compra é a "cliente" da conversa e precisa vê-la.
const assert = require('assert');
const { listConversations } = require('../backend/modules/messaging/messaging-service');

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const STRANGER = '33333333-3333-4333-8333-333333333333';
const rows = [
  { id: 'como-cliente', client_id: ME, professional_id: OTHER, messages: [] },
  { id: 'como-prestador', client_id: OTHER, professional_id: ME, messages: [] },
  { id: 'de-outros', client_id: OTHER, professional_id: STRANGER, messages: [] }
];

const fake = () => {
  const tests = [];
  const query = {
    select: () => query, order: () => query, limit: () => query,
    eq: (column, value) => { tests.push((row) => row[column] === value); return query; },
    or: (filters) => {
      const options = filters.split(',').map((part) => part.split('.eq.'));
      tests.push((row) => options.some(([column, value]) => row[column] === value));
      return query;
    },
    then: (resolve) => resolve({ data: rows.filter((row) => tests.every((test) => test(row))), error: null })
  };
  return { from: () => query };
};

(async () => {
  for (const role of ['client', 'professional']) {
    const { conversations } = await listConversations({ supabase: fake(), query: {} }, { id: ME, role });
    assert.deepStrictEqual(conversations.map((item) => item.id).sort(), ['como-cliente', 'como-prestador'], role);
  }
  // Sem identificação não há lista.
  await assert.rejects(async () => listConversations({ supabase: fake(), query: {} }, {}));
  console.log('Conversation list participant: PASS');
})().catch((error) => { console.error(error); process.exitCode = 1; });
