'use strict';
// A busca de usuários lê só profissionais; o termo não altera o filtro e erro não vira lista vazia.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, '..', 'assets/js/repositories/follows-repository.js'), 'utf8');

function load({ roles, profiles = { data: [] } }) {
  const seen = {};
  const from = table => {
    const builder = {
      select: () => builder, order: () => builder,
      eq: (column, value) => { seen[column] = value; return builder; },
      in: (_, ids) => { seen.ids = ids; return builder; },
      or: filter => { seen.filter = filter; return builder; },
      limit: () => builder,
      then: (resolve, reject) => Promise.resolve(table === 'user_profiles' ? profiles : roles).then(resolve, reject)
    };
    return builder;
  };
  const root = { DokeSupabase: { getClient: () => ({ from }) } };
  new Function('window', source)(root);
  return { repository: root.DokeFollowsRepository, seen };
}

(async () => {
  const found = load({ roles: { data: [{ user_id: 'p' }] }, profiles: { data: [{ user_id: 'p' }] } });
  assert.strictEqual((await found.repository.searchProfessionals('@ana),id.eq.(x')).length, 1);
  assert.strictEqual(found.seen.role, 'professional');
  assert.deepStrictEqual(found.seen.ids, ['p']);
  assert.strictEqual(found.seen.filter, 'username.ilike.%anaid.eq.x%,display_name.ilike.%anaid.eq.x%');
  await assert.rejects(load({ roles: { error: new Error('sem permissão') } }).repository.searchProfessionals('a'), /sem permissão/);
  console.log('[search-professionals] ok');
})().catch(error => { console.error(error); process.exit(1); });
