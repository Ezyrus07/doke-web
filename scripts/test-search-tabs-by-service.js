// Workers e Usuários também acham quem anuncia o serviço buscado; se a busca de anúncios falhar, seguem só por nome e descrição.
const assert = require('assert');
const fs = require('fs');

const page = fs.readFileSync('assets/js/pages/search-results.js', 'utf8').replace(/\r\n/g, '\n');
const source = page.match(/const advertisers = (async \(query\) => \{[\s\S]*?\n  \});/)[1];
const run = (queryPage) => new Function('window', `return ${source}`)({ Doke: { repositories: { search: { queryPage } } } });

(async () => {
  const calls = [];
  const found = run(async (request) => {
    calls.push(request.query);
    return { items: [{ providerId: 'a' }, { providerId: 'a' }, { providerId: 'b' }, {}] };
  });
  assert.deepStrictEqual(await found('workers pintura'), ['a', 'b']);
  assert.deepStrictEqual(calls, ['pintura']);
  assert.deepStrictEqual(await found('videos'), []);
  assert.deepStrictEqual(await run(async () => { throw new Error('fora do ar'); })('pintura'), []);
  assert.match(page, /offering\.has\(post\.professional_id\)/);
  assert.match(page, /professionalsByIds\(offering/);
  // Só perfis de profissional entram.
  assert.match(fs.readFileSync('assets/js/repositories/follows-repository.js', 'utf8'), /professionalsByIds[\s\S]*?eq\('role', 'professional'\)/);
  console.log('PASS search tabs by service');
})();
