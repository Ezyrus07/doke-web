/* @menções: o banco avisa só membros citados; a tela sugere e destaca os mesmos. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/20261218200000_community_mentions.sql');
const js = read('assets/js/pages/comunidade.js');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/join public\.community_members m on m\.user_id = p\.user_id and m\.community_id = p_community_id\s*limit 10/.test(sql), 'só membros são avisados, no máximo 10');
check((sql.match(/where t\.uid <> new\.author_id/g) || []).length === 2, 'quem escreve não é avisado');
check((sql.match(/n\.type = 'community_mention'\s*and n\.target_url = link and n\.read_at is null/g) || []).length === 2, 'um aviso não lido por comunidade');
check(/t\.uid is distinct from v_author and t\.uid is distinct from v_replied/.test(sql), 'comentário não gera dois avisos para a mesma pessoa');
check(/revoke all on function private\.community_mentioned\(uuid, text\) from public, anon, authenticated/.test(sql), 'cliente não chama a função de membros citados');
check(/const mentionHtml = \(text\) => escapeHtml\(text\)\.replace/.test(js), 'o texto é escapado antes de destacar');
check(/mentionHtml\(row\.body\)\}<\/p>/.test(js) && /<span>\$\{mentionHtml\(row\.body\)\}<\/span>/.test(js), 'publicação e comentário destacam a menção');
check(/capture: true, signal \}\);/.test(js), 'Enter com a lista aberta não envia o formulário');
check(/mentionList\.addEventListener\('pointerdown', \(event\) => event\.preventDefault\(\)/.test(js), 'tocar na sugestão mantém o teclado aberto');

if (failures.length) {
  console.error('Community mentions contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community mentions contract: OK');
