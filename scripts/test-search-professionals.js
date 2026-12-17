'use strict';
// Perfis: só profissionais, sem carregar a base inteira; o termo não altera o filtro e erro não vira lista vazia.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, '..', 'assets/js/repositories/follows-repository.js'), 'utf8');

function load({ roles, profiles = { data: [] } }) {
  const seen = { limits: [] };
  const from = table => {
    const builder = {
      select: () => builder, order: () => builder,
      eq: (column, value) => { seen[column] = value; return builder; },
      in: (_, ids) => { seen.ids = ids; return builder; },
      or: filter => { seen.filter = filter; return builder; },
      limit: count => { seen.limits.push(count); return builder; },
      then: (resolve, reject) => Promise.resolve(table === 'user_profiles' ? profiles : roles).then(resolve, reject)
    };
    return builder;
  };
  const root = { DokeSupabase: { getClient: () => ({ from }) } };
  new Function('window', source)(root);
  return { repository: root.DokeFollowsRepository, seen };
}

(async () => {
  const found = load({ roles: { data: [{ user_id: 'p' }] }, profiles: { data: [{ user_id: 'p' }, { user_id: 'cliente' }] } });
  const people = await found.repository.searchProfessionals('@ana),id.eq.(x');
  assert.deepStrictEqual(people.map(row => row.user_id), ['p']);
  assert.strictEqual(found.seen.role, 'professional');
  assert.strictEqual(found.seen.filter, 'username.ilike.%anaid.eq.x%,display_name.ilike.%anaid.eq.x%');
  assert.deepStrictEqual(found.seen.limits, [150]);
  const featured = load({ roles: { data: [{ user_id: 'p' }] }, profiles: { data: [{ user_id: 'p' }] } });
  assert.strictEqual((await featured.repository.searchProfessionals('', 8)).length, 1);
  assert.deepStrictEqual(featured.seen.limits, [8]);
  await assert.rejects(load({ roles: { error: new Error('sem permissão') } }).repository.searchProfessionals(''), /sem permissão/);
  // a busca chama a função que desenha os usuários; ela precisa existir
  const page = fs.readFileSync(path.join(__dirname, '..', 'assets/js/pages/search-results.js'), 'utf8');
  assert(page.includes('const renderUsers = ') && page.includes('renderUsers(query, filters)'));
  console.log('[search-professionals] ok');
})().catch(error => { console.error(error); process.exit(1); });
