/* Avisos da comunidade: cada evento avisa só a pessoa afetada, nunca quem agiu, e banir gera um aviso só.
   São gatilhos no banco; a tela de Notificações mostra o que eles gravam. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261218160000_community_missing_notifications.sql'), 'utf8').replace(/\r\n/g, '\n');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

for (const trigger of ['community_ban_notification', 'community_moderator_notification', 'community_cargo_notification', 'community_report_notification']) {
  check(new RegExp(`create trigger ${trigger} `).test(sql), `existe o gatilho ${trigger}`);
}
for (const fn of ['notify_community_ban', 'notify_community_moderator', 'notify_community_cargo', 'notify_community_report']) {
  check(new RegExp(`revoke all on function private\\.${fn}\\(\\) from public, anon, authenticated`).test(sql), `${fn} não é executável pelo cliente`);
}
check(/not private\.is_community_banned\(old\.community_id, old\.user_id\)/.test(sql), 'o aviso de remoção se cala quando há banimento');
const remove = sql.slice(sql.indexOf('create or replace function public.remove_community_member'));
check(remove.indexOf('insert into public.community_bans') < remove.indexOf('delete from public.community_members'), 'o banimento é gravado antes de tirar o membro');
check(/private\.community_can\(p_community_id, uid, 'manage_members'\)/.test(remove) && /is_community_owner_or_staff/.test(remove), 'remover continua exigindo as mesmas permissões');
check(/new\.reporter_id is not distinct from auth\.uid\(\)/.test(sql), 'quem decide a própria denúncia não é avisado');
check(!/reporter_id[^;]*insert into public\.notifications[^;]*new\.target_id/.test(sql) && !/'community_report'[\s\S]{0,200}actor_id/.test(sql), 'o aviso de denúncia não expõe quem decidiu');

if (failures.length) {
  console.error('Community notifications contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community notifications contract: OK');
