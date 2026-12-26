// A ordem ativada no banco precisa ser a que o site aceita; senão a busca não carrega.
const assert = require('assert');
const fs = require('fs');

const accepted = fs.readFileSync('assets/js/repositories/search-repository.js', 'utf8')
  .match(/rankingVersion: '(search-rank-v\d+)'/)[1];

const dir = 'supabase/migrations';
const activations = fs.readdirSync(dir).sort().flatMap((file) =>
  [...fs.readFileSync(`${dir}/${file}`, 'utf8')
    .matchAll(/(?:select|perform)\s+private\.activate_service_search_ranking_version\(\s*'(search-rank-v\d+)'/gi)]
    .map((match) => match[1]));

assert.strictEqual(activations.at(-1) || 'search-rank-v0', accepted,
  `As migrations deixam ativa ${activations.at(-1)}, mas o site só aceita ${accepted}.`);
console.log('ok: ordem ativa e ordem aceita pelo site são a mesma', accepted);
