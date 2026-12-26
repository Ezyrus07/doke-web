// A ordem ativada no banco precisa ser uma que o site aceita; senão a busca não carrega.
const assert = require('assert');
const fs = require('fs');

const list = fs.readFileSync('assets/js/repositories/search-repository.js', 'utf8')
  .match(/acceptedRankingVersions: Object\.freeze\(\[([^\]]+)\]/)[1];
const accepted = list.match(/search-rank-v\d+/g);

const dir = 'supabase/migrations';
const activations = fs.readdirSync(dir).sort().flatMap((file) =>
  [...fs.readFileSync(`${dir}/${file}`, 'utf8')
    .matchAll(/(?:select|perform)\s+private\.activate_service_search_ranking_version\(\s*'(search-rank-v\d+)'/gi)]
    .map((match) => match[1]));

const active = activations.at(-1) || 'search-rank-v0';
assert(accepted.includes(active), `As migrations deixam ativa ${active}, mas o site aceita ${accepted.join(', ')}.`);
console.log('ok: o site aceita a ordem ativa', active);
