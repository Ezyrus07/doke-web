// Painel: agrupa o que as pessoas procuraram e não acharam, por serviço e lugar.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const window = {};
vm.runInNewContext(read('assets/js/pages/admin-search-demand.js'), { window });
const row = (user_id, query, city, created_at) => ({ user_id, query, category: '', state: 'BA', city, neighborhood: '', created_at });
const groups = window.KontratAdminSearchDemand.group([
  row('a', 'Piscineiro', 'Salvador', '2026-12-25'),
  row('b', 'piscineiro', 'salvador', '2026-12-26'),
  row('a', 'babá', 'Feira', '2026-12-27')
]);
assert.equal(groups.length, 2);
assert.equal(groups[0].total, 2);
assert.equal(groups[0].place, 'Salvador - BA');
assert.equal(groups[0].last, '2026-12-26');
assert.equal(window.KontratAdminSearchDemand.group([]).length, 0);
assert.match(read('admin.html'), /data-admin-list="demand"/);
console.log('PASS admin search demand');
