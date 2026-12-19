// Responder e reagir: o banco decide quem pode, a tela usa a mesma regra.
const fs = require('fs');
const path = require('path');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const sql = read('supabase/migrations/20261219150000_community_reply_reactions.sql');
const dbTest = read('supabase/tests/075_community_reply_reactions_validation.sql');
const js = read('assets/js/pages/comunidade.js');
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); };

check(/private\.is_community_member\(v_community, uid\)/.test(sql), 'reagir exige ser membro');
check(/revoke all on function public\.react_community_post\(uuid, text\) from public, anon/.test(sql), 'visitante não chama a reação');
check(/q\.community_id = new\.community_id and q\.channel_id is not distinct from new\.channel_id/.test(sql), 'só responde na mesma comunidade e canal');
['citacao errada', 'citou publicacao de outra comunidade', 'aceitou reacao desconhecida', 'quem nao e membro reagiu']
  .forEach((phrase) => check(dbTest.includes(phrase), `teste 075 sem o caso: ${phrase}`));
check(js.includes("if (id === 'reply' && postForm.hidden) return false;"), 'só responde quem pode publicar');
check(js.includes('noReactions: !state.room?.is_member'), 'menu sem reações para quem não é membro');

if (failures.length) {
  console.error('Community reply and reactions contract: FAILED\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log('Community reply and reactions contract: OK');
