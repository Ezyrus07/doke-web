'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

// Cliente falso: devolve as linhas que o banco deixaria mudar.
function load(result) {
  const calls = [];
  const query = {
    update: values => { calls.push(['update', values]); return query; },
    delete: () => { calls.push(['delete']); return query; },
    eq: (column, value) => { calls.push(['eq', column, value]); return query; },
    select: async () => result
  };
  const window = {
    DokeSupabase: {
      getClient: () => ({
        from: () => query,
        storage: { from: () => ({ remove: async paths => { calls.push(['storage.remove', paths.join()]); return {}; } }) }
      })
    }
  };
  vm.runInNewContext(read('assets/js/repositories/professional-portfolio-repository.js'), { window });
  return { repository: window.DokeProfessionalPortfolioRepository, calls };
}

(async () => {
  let run = load({ data: [{ id: 'p1' }] });
  await run.repository.update('dono', 'p1', 'Novo texto');
  assert.strictEqual(run.calls[0][1].description, 'Novo texto');
  assert.deepStrictEqual(run.calls.slice(1).map(call => call.join()), ['eq,id,p1', 'eq,professional_id,dono']);

  run = load({ data: [{ id: 'p1' }] });
  await run.repository.remove('dono', 'p1');
  assert.strictEqual(run.calls.at(-1).join(), 'storage.remove,dono/p1,dono/p1-2,dono/p1-3,dono/p1-4');

  // Sem permissão o banco devolve zero linhas: tem de falhar e não tocar na foto.
  run = load({ data: [] });
  await assert.rejects(run.repository.update('outro', 'p1', 'x'), /sem permissão/);
  await assert.rejects(run.repository.remove('outro', 'p1'), /sem permissão/);
  assert(!run.calls.some(call => call[0] === 'storage.remove'), 'foto apagada sem permissão');

  run = load({ error: new Error('falha do banco') });
  await assert.rejects(run.repository.remove('dono', 'p1'), /falha do banco/);

  // Página inicial: erro do banco chega a quem chamou; sem publicações, lista vazia.
  const chain = result => ({ select() { return this; }, order() { return this; }, is() { return this; }, limit: async () => result });
  for (const result of [{ data: [] }, { error: new Error('falha do banco') }]) {
    const window = { DokeSupabase: { getClient: () => ({ from: () => chain(result) }) } };
    vm.runInNewContext(read('assets/js/repositories/professional-portfolio-repository.js'), { window });
    const call = window.DokeProfessionalPortfolioRepository.listRecent();
    if (result.error) await assert.rejects(call, /falha do banco/);
    else assert.strictEqual((await call).length, 0);
  }

  // Perfil: as publicações vêm de 24 em 24, sem parar nas mais novas.
  const ranges = [];
  const paged = { select() { return this; }, eq() { return this; }, order() { return this; },
    range: async (from, to) => { ranges.push([from, to]); return { data: [] }; } };
  const win = { DokeSupabase: { getClient: () => ({ from: () => paged }) } };
  vm.runInNewContext(read('assets/js/repositories/professional-portfolio-repository.js'), { window: win });
  await win.DokeProfessionalPortfolioRepository.list('dono');
  await win.DokeProfessionalPortfolioRepository.list('dono', 24);
  await win.DokeProfessionalPortfolioRepository.list('dono', 0, 48);
  assert.deepStrictEqual(ranges, [[0, 23], [24, 47], [0, 47]]);

  const sql = read('supabase/migrations/20261216170000_professional_portfolio_edit_delete.sql');
  assert(sql.includes('grant update (description)'), 'só o texto pode ser editado');
  assert.strictEqual((sql.match(/\(select auth\.uid\(\)\)/g) || []).length, 4, 'toda regra limita ao dono');

  console.log('[professional-portfolio-manage] ok');
})().catch(error => { console.error(error); process.exit(1); });
