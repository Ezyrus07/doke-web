// Contrato dos "Indicados pelos vizinhos": escolha do cliente, sem expor quem indicou.
const fs = require('fs');
const read = (file) => fs.readFileSync(file, 'utf8');
const sql = read('supabase/migrations/20261219180000_community_recommendations.sql');
const page = read('assets/js/pages/comunidade.js');
const html = read('comunidade.html');
const review = read('assets/js/components/review-dialog.js');
const checks = [
  ['tabela fechada com RLS', sql.includes('enable row level security') && sql.includes('revoke all on table public.community_recommendations from anon, authenticated')],
  ['sem indicar avaliação anônima', sql.includes('not v.anonymous')],
  ['lista não devolve o cliente', !/returns table \([^)]*client/.test(sql)],
  ['só condomínio', sql.includes("c.category = 'condominios'") && page.includes("state.room.category === 'condominios'")],
  ['sala e botão', html.includes('data-community-room-neighbors') && html.includes('data-community-open-neighbors')],
  ['caixa desmarcada por padrão', review.includes('name="doke-review-neighbor"') && !/doke-review-neighbor" value="[^>]*checked/.test(review)],
  ['anônima não indica', review.includes('form.anonymous ? [] :')]
];
const failed = checks.filter(([, ok]) => !ok);
if (failed.length) {
  console.error('Community recommendations contract failed:', failed.map(([name]) => name).join(', '));
  process.exit(1);
}
console.log('Community recommendations contract: OK');
