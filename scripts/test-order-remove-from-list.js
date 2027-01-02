'use strict';
// Remover da minha lista: participante e pedido cancelado; a lista esconde só para quem removeu.
const assert = require('node:assert/strict');
const service = require('../backend/modules/orders/orders-service');
const rows = [
  { id: '11111111-1111-4111-8111-111111111111', client_id: 'cli', professional_id: 'pro', status: 'cancelled' },
  { id: '22222222-2222-4222-8222-222222222222', client_id: 'cli', professional_id: 'pro', status: 'quoted' }
];
function fake({ removals = [], tableMissing = false } = {}) {
  const inserted = [];
  return { inserted, from(table) {
    const filters = {};
    const query = {
      select() { return query; }, order() { return query; }, limit() { return query; }, in() { return query; },
      eq(key, value) { filters[key] = value; return query; },
      maybeSingle() { return Promise.resolve({ data: rows.find((row) => row.id === filters.id) || null }); },
      insert(value) { inserted.push(value); return Promise.resolve({ error: null }); },
      then(done, fail) {
        const result = table === 'orders' ? { data: rows }
          : table !== 'order_list_removals' ? { data: [] }
          : tableMissing ? { error: { code: '42P01' } }
          : { data: removals.filter((item) => item.user_id === filters.user_id) };
        return Promise.resolve(result).then(done, fail);
      }
    };
    return query;
  } };
}
(async () => {
  const actor = (id) => ({ id, role: id === 'pro' ? 'professional' : 'client', status: 'active' });
  const ok = fake();
  await service.removeOrderFromList({ supabase: ok }, actor('cli'), rows[0].id);
  assert.deepEqual(ok.inserted, [{ order_id: rows[0].id, user_id: 'cli' }]);
  const denied = fake();
  await assert.rejects(service.removeOrderFromList({ supabase: denied }, actor('outro'), rows[0].id), (e) => e.status === 403);
  await assert.rejects(service.removeOrderFromList({ supabase: denied }, actor('pro'), rows[1].id), (e) => e.status === 409);
  assert.equal(denied.inserted.length, 0);
  const removals = [{ order_id: rows[0].id, user_id: 'cli' }];
  assert.equal((await service.listOrders({ supabase: fake({ removals }) }, actor('cli'))).count, 1);
  assert.equal((await service.listOrders({ supabase: fake({ removals }) }, actor('pro'))).count, 2);
  assert.equal((await service.listOrders({ supabase: fake({ tableMissing: true }) }, actor('cli'))).count, 2);
  // O site lê os pedidos direto do banco: a leitura também precisa esconder os removidos.
  const fs = require('fs');
  assert.match(fs.readFileSync('assets/js/repositories/orders-repository.js', 'utf8'), /!removed\.has\(row\.id\)/);
  assert.match(fs.readFileSync('assets/js/services/orders-service.js', 'utf8'), /ordersBoundaryAction\('removeFromList'/);
  assert.match(fs.readFileSync('assets/js/services/api-repository-provider.js', 'utf8'), /removeFromList: '\/orders\/:id\/remove-from-list'/);
  console.log('PASS order remove from list');
})().catch((error) => { console.error(error); process.exit(1); });
