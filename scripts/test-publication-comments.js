'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

// Cliente falso: cada tabela devolve o resultado combinado.
function load(results) {
  const calls = [];
  const window = {
    DokeSupabase: {
      getClient: () => ({
        from: table => {
          const query = {
            select() { return this; }, eq() { return this; }, order() { return this; }, delete() { return this; },
            in: async () => results.user_profiles,
            insert: async row => { calls.push(['insert', row]); return results[table]; },
            limit: async () => results[table],
            then: (done, fail) => Promise.resolve(results[table]).then(done, fail)
          };
          return query;
        }
      })
    }
  };
  vm.runInNewContext(read('assets/js/repositories/publication-comments-repository.js'), { window });
  return { repository: window.DokePublicationCommentsRepository, calls };
}

(async () => {
  const table = 'professional_portfolio_comments';
  let run = load({
    [table]: { count: 2, data: [{ id: 'c2', author_id: 'a', body: 'depois' }, { id: 'c1', author_id: 'a', body: 'antes' }] },
    user_profiles: { data: [{ user_id: 'a', username: 'marina' }] }
  });
  const { total, comments } = await run.repository.list('p1');
  assert.strictEqual(total, 2);
  assert.strictEqual(comments.map(item => item.id).join(), 'c1,c2');
  assert.strictEqual(comments[0].author.name, '@marina');

  // O navegador não escolhe o autor.
  run = load({ [table]: {} });
  await run.repository.add('p1', 'oi');
  assert.strictEqual(Object.keys(run.calls[0][1]).join(), 'post_id,body');

  run = load({ [table]: { error: new Error('sem login') } });
  await assert.rejects(run.repository.add('p1', 'oi'), /sem login/);
  await assert.rejects(run.repository.list('p1'), /sem login/);

  run = load({ [table]: { data: [] } });
  await assert.rejects(run.repository.remove('c1'), /sem permissão/);
  run = load({ [table]: { data: [{ id: 'c1' }] } });
  await run.repository.remove('c1');

  const sql = read('supabase/migrations/20261216180000_professional_portfolio_comments.sql');
  assert(sql.includes('grant insert (post_id, body)'), 'autor e data são do banco');
  assert(!/grant update/.test(sql), 'comentário não se edita');
  assert(sql.includes('enable row level security'));

  console.log('[publication-comments] ok');
})().catch(error => { console.error(error); process.exit(1); });
