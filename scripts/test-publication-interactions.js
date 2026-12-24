'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function load({ user = 'u1', result = {} } = {}) {
  const calls = [];
  const query = {
    select() { return this; }, eq() { return this; }, delete() { calls.push(['delete']); return this; },
    insert: async row => { calls.push(['insert', row]); return result; },
    then: (done, fail) => Promise.resolve(result).then(done, fail)
  };
  const window = { DokeSupabase: { getClient: () => ({
    from: () => query,
    rpc: async () => ({ data: 3 }),
    auth: { getSession: async () => ({ data: { session: user ? { user: { id: user } } : null } }) }
  }) } };
  vm.runInNewContext(read('assets/js/repositories/publication-comments-repository.js'), { window, document: { dispatchEvent() {} }, CustomEvent: class { constructor(type, options) { this.type = type; Object.assign(this, options); } } });
  return { repository: window.DokePublicationCommentsRepository, calls };
}

(async () => {
  // Visitante vê o total, sem consultar curtidas de ninguém.
  let run = load({ user: '' });
  assert.strictEqual(JSON.stringify(await run.repository.likes('p1')), '{"total":3,"liked":false}');
  run = load({ result: { data: [{ post_id: 'p1' }] } });
  assert.strictEqual((await run.repository.likes('p1')).liked, true);

  // O navegador não escolhe quem curtiu nem quem denunciou.
  run = load();
  await run.repository.setLike('p1', true);
  await run.repository.report('p1', 'foto de outra pessoa');
  assert.strictEqual(Object.keys(run.calls[0][1]).join(), 'post_id');
  assert.strictEqual(Object.keys(run.calls[1][1]).join(), 'post_id,reason');

  // Repetido não é erro; falta de permissão é.
  run = load({ result: { error: { code: '23505' } } });
  await run.repository.setLike('p1', true);
  await run.repository.report('p1', 'de novo');
  run = load({ result: { error: { code: '42501', message: 'negado' } } });
  await assert.rejects(run.repository.setLike('p1', true));
  await assert.rejects(run.repository.report('p1', 'motivo'));

  const likes = read('supabase/migrations/20261216190000_professional_portfolio_likes.sql');
  assert(likes.includes('grant insert (post_id) '), 'quem curte vem do login');
  const reports = read('supabase/migrations/20261216200000_professional_portfolio_reports.sql');
  assert(reports.includes('grant insert (post_id, reason)'));
  assert(reports.includes('and hidden_at is null);'), 'dono não apaga publicação ocultada');
  assert(reports.includes('where resolved_at is null;'), 'denúncia resolvida pode ser refeita');
  assert(reports.includes("raise exception 'not_allowed'"), 'só a equipe resolve');
  assert(!/grant update/.test(reports), 'ninguém altera a publicação direto');

  console.log('[publication-interactions] ok');
})().catch(error => { console.error(error); process.exit(1); });

// Várias fotos: cada uma no seu caminho, e a contagem vai para o banco.
(async () => {
  const paths = [];
  let row;
  const window = { DokeSupabase: { getClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'dono' } } }) },
    storage: { from: () => ({ upload: async target => { paths.push(target); return {}; } }) },
    from: () => ({ insert: async value => { row = value; return {}; } })
  }) } };
  vm.runInNewContext(read('assets/js/repositories/professional-portfolio-repository.js'), { window });
  await window.DokeProfessionalPortfolioRepository.publish('dono', {
    id: 'p1', description: 'antes e depois', beforeAfter: true, file: { type: 'image/png' }, extras: [{ type: 'image/png' }]
  });
  assert.strictEqual(paths.join(), 'dono/p1,dono/p1-2');
  assert.strictEqual(row.photo_count, 2);
  assert.strictEqual(row.before_after, true);
  console.log('[publication-photos] ok');
})().catch(error => { console.error(error); process.exit(1); });
