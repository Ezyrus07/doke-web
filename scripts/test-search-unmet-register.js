// Busca sem resultado: registrar o que procura (sucesso, repetido, erro e visitante).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
let user = { id: 'u1' };
let error = null;
const rows = [];
const window = {
  Doke: { session: { getCurrentUser: () => user } },
  DokeSupabase: { getClient: () => ({ from: () => ({ insert: (row) => { rows.push(row); return Promise.resolve({ error }); } }) }) }
};
vm.runInNewContext(read('assets/js/services/search-demand-service.js'), { window, URLSearchParams });

(async () => {
  const { register } = window.DokeSearchDemand;
  assert.equal(await register('?q=piscineiro&state=ba&city=Salvador&neighborhood=Pituba'), 'saved');
  assert.deepEqual({ ...rows[0] }, { query: 'piscineiro', category: '', state: 'BA', city: 'Salvador', neighborhood: 'Pituba' });
  error = { code: '23505' };
  assert.equal(await register('?q=x'), 'saved');
  error = { code: '500' };
  assert.equal(await register('?q=x'), 'error');
  error = { code: '42501' };
  assert.equal(await register('?q=x'), 'login');
  user = null;
  assert.equal(await register('?q=x'), 'login');
  assert.match(read('resultados.html'), /data-results-empty-register hidden/);
  console.log('PASS search unmet register');
})();
