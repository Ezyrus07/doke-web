'use strict';

const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { readFileSync, realpathSync } = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { testPaymentAuthorities } = require('./fixtures/payment-authority-postgres');
const { testCatalogOrderAuthority } = require('./fixtures/catalog-order-authority-postgres');
const { testAttachmentAuthority } = require('./fixtures/attachment-authority-postgres');

const exec = promisify(execFile);
const root = path.resolve(__dirname, '..');
const migrations = path.join(root, 'supabase', 'migrations');
const [port, clusterPath] = process.argv.slice(2);
const psql = process.env.ORDER_TEST_PSQL || 'psql';
const database = 'order_release_' + randomUUID().replaceAll('-', '');
const quote = value => "'" + String(value).replaceAll("'", "''") + "'";
const client = randomUUID();
const professional = randomUUID();
const outsider = randomUUID();

async function psqlRun(db, args, input) {
  const pending = exec(psql, [
    '-X', '-w', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1',
    '-p', port, '-U', 'postgres', '-d', db, ...args
  ], { timeout: 15000, env: { ...process.env, PGCLIENTENCODING: 'UTF8' } });
  if (input !== undefined) {
    pending.child.stdin.on('error', () => {});
    pending.child.stdin.end(input, 'utf8');
  }
  const { stdout } = await pending;
  return stdout.trim();
}

const sql = query => psqlRun(database, ['-f', '-'], query);
const migration = name => psqlRun(database, ['-f', path.join(migrations, name)]);

function readDefinition(filename, name) {
  const source = readFileSync(path.join(migrations, filename), 'utf8');
  const start = source.indexOf('create or replace function ' + name + '(');
  assert.ok(start >= 0, name + ' not found');
  const body = source.slice(start).match(/\bas (\$\w*\$)[\s\S]*?\1;/iu);
  assert.ok(body, name + ' has no function body');
  return source.slice(start, start + body.index + body[0].length);
}

async function command(actor, action, payload, role = 'service_role') {
  const data = await sql(`set role ${role};
    select public.execute_staging_finance_sandbox_internal(
      ${quote(actor)}::uuid, ${quote(action)}, ${quote(JSON.stringify(payload))}::jsonb
    );`);
  return JSON.parse(data);
}

async function setup() {
  await psqlRun(database, ['-f', path.join(__dirname, 'fixtures', 'order-completion-postgres.sql')]);
  await migration('051_order_state_machine.sql');
  await migration('053_order_transaction_events.sql');
  await migration('20260729223000_ord_a05_explicit_persona_precedence.sql');
  await sql(readDefinition('20260801183000_sched_b04d_canonical_order_projection_guard.sql', 'private.enforce_order_state_machine'));
  for (const name of ['public.finance_resolve_order', 'public.release_order_receivable']) {
    await sql(readDefinition('014_finance_wallet_shared_runtime.sql', name));
  }
  await sql(readDefinition('110_notification_authority.sql', 'public.create_transaction_notification'));
  await sql(`
    alter function public.release_order_receivable(text,text,text,timestamptz) set search_path = pg_catalog;
    revoke all on function public.release_order_receivable(text,text,text,timestamptz)
      from public, anon, authenticated, service_role;
  `);
  await migration('137_staging_finance_sandbox_foundation.sql');
  await migration('20261212150000_staging_finance_sandbox_order_completion.sql');
  await migration('20261212160000_staging_finance_sandbox_evidence_contest.sql');
  await migration('20261212170000_staging_finance_sandbox_contest_settlement.sql');
  await sql(`
    insert into users values
      ('${client}', 'client', 'active'), ('${professional}', 'professional', 'active'),
      ('${outsider}', 'client', 'active');
    insert into wallets(user_id, pending_cents, balance_cents) values ('${professional}', 0, 100);
  `);
}

async function heldOrder() {
  const orderId = randomUUID();
  await sql(`
    insert into orders(id, client_id, professional_id, status)
    values ('${orderId}', '${client}', '${professional}', 'quoted');
    insert into conversations(order_id, client_id, professional_id)
    values ('${orderId}', '${client}', '${professional}');
    with payment as (
      insert into payments(order_id, client_id, professional_id, status, escrow_status, charged_amount_cents)
      values ('${orderId}', '${client}', '${professional}', 'held', 'held', 1000) returning id
    ), receipt as (
      insert into transactions(order_id, payment_id, wallet_user_id, status, net_amount_cents)
      select '${orderId}', id, '${professional}', 'held', 900 from payment returning id
    )
    insert into wallet_receivables(transaction_id, status) select id, 'held' from receipt;
    update wallets set pending_cents = pending_cents + 900 where user_id = '${professional}';
    update orders set status = 'in_progress' where id = '${orderId}';
  `);
  return orderId;
}

async function verifyState(orderId, expected) {
  const result = await sql(`select concat_ws('|', o.status, c.status, p.status, p.escrow_status, t.status, r.status,
      w.pending_cents, w.balance_cents,
      (select count(*) from transactions where order_id = o.id),
      (select count(*) from notifications where order_id = o.id and type = 'payment_released'))
    from orders o join order_completions c on c.order_id = o.id
    join payments p on p.order_id = o.id join transactions t on t.payment_id = p.id
    join wallet_receivables r on r.transaction_id = t.id join wallets w on w.user_id = o.professional_id
    where o.id = '${orderId}';`);
  assert.equal(result, expected);
}

async function testFlow() {
  const orderId = await heldOrder();
  const approve = { orderId, expectedAmountCents: 1000 };
  await assert.rejects(command(professional, 'request_order_completion', { orderId }), /DOKE_FINANCE_SANDBOX_DISABLED/);

  // The shipped gate must reject loopback. Install the test gate only in the disposable database.
  await sql(`insert into vault.decrypted_secrets values ('doke_project_url', 'http://127.0.0.1');`);
  await assert.rejects(command(professional, 'request_order_completion', { orderId }), /DOKE_FINANCE_SANDBOX_DISABLED/);
  await sql(`
    create or replace function private.assert_staging_finance_sandbox()
    returns void language plpgsql security definer set search_path = pg_catalog as $function$
    begin
      if inet_server_addr() is distinct from inet '127.0.0.1'
         or inet_client_addr() is distinct from inet '127.0.0.1'
         or current_database() <> ${quote(database)}
         or not exists (
           select from vault.decrypted_secrets
            where name = 'doke_local_finance_database' and decrypted_secret = current_database()
         ) then
        raise exception using errcode = '42501', message = 'DOKE_FINANCE_SANDBOX_DISABLED';
      end if;
    end;
    $function$;
  `);
  await assert.rejects(command(professional, 'request_order_completion', { orderId }), /DOKE_FINANCE_SANDBOX_DISABLED/);
  await sql(`insert into vault.decrypted_secrets values ('doke_local_finance_database', current_database());`);
  await assert.rejects(command(professional, 'request_order_completion', { orderId }, 'authenticated'), /permission denied/);
  assert.equal(await sql(`select has_function_privilege(
    'authenticated', 'public.release_order_receivable(text,text,text,timestamptz)', 'execute'
  );`), 'f');
  await assert.rejects(command(client, 'request_order_completion', { orderId }), /PROFESSIONAL_REQUIRED/);
  await assert.rejects(command(client, 'approve_order_completion', approve), /COMPLETION_NOT_REQUESTED/);
  const requested = await command(professional, 'request_order_completion', { orderId });
  assert.equal(requested.updated, true);
  const requestedAgain = await command(professional, 'request_order_completion', { orderId });
  assert.equal(requestedAgain.updated, false);
  assert.equal(requestedAgain.completion.message_id, requested.completion.message_id);

  await assert.rejects(command(outsider, 'approve_order_completion', approve), /CLIENT_REQUIRED/);
  await assert.rejects(command(client, 'approve_order_completion', { ...approve, expectedAmountCents: 1 }), /QUOTE_CHANGED/);
  await verifyState(orderId, 'in_progress|requested|held|held|held|held|900|100|1|0');

  await sql(`alter table notifications add constraint fixture_notification_failure check (type <> 'payment_released');`);
  await assert.rejects(command(client, 'approve_order_completion', approve), /fixture_notification_failure/);
  await verifyState(orderId, 'in_progress|requested|held|held|held|held|900|100|1|0');
  await sql('alter table notifications drop constraint fixture_notification_failure;');

  const approvals = await Promise.all([
    command(client, 'approve_order_completion', approve),
    command(client, 'approve_order_completion', approve)
  ]);
  assert.deepEqual(approvals.map(result => result.updated).sort(), [false, true]);
  assert.equal(approvals.find(result => result.updated).releasedCents, 1000);
  assert.equal((await command(client, 'approve_order_completion', approve)).updated, false);
  await verifyState(orderId, 'completed|approved|released|released|available|available|0|1000|1|1');

  const disputedId = await heldOrder();
  await command(professional, 'request_order_completion', { orderId: disputedId });
  const contest = { orderId: disputedId, reason: 'Outro motivo', description: 'O resultado ainda precisa ser conferido.' };
  await assert.rejects(command(outsider, 'contest_order_completion', contest), /CLIENT_REQUIRED/);
  assert.equal((await command(client, 'contest_order_completion', contest)).updated, true);
  assert.equal((await command(client, 'contest_order_completion', contest)).updated, false);
  await assert.rejects(command(client, 'approve_order_completion', { ...approve, orderId: disputedId }), /ORDER_NOT_IN_PROGRESS/);
  await verifyState(disputedId, 'disputed|contested|held|held|held|blocked|900|1000|1|0');
  const response = { orderId: disputedId, response: 'Enviei a resposta sobre o resultado.' };
  await assert.rejects(command(client, 'respond_contest', response), /PROFESSIONAL_REQUIRED/);
  assert.equal((await command(professional, 'respond_contest', response)).updated, true);
  const withdraw = { ...approve, orderId: disputedId };
  const withdrawals = await Promise.all([
    command(client, 'withdraw_contest', withdraw),
    command(client, 'withdraw_contest', withdraw)
  ]);
  assert.deepEqual(withdrawals.map(result => result.updated).sort(), [false, true]);
  await verifyState(disputedId, 'completed|approved|released|released|available|available|0|1900|1|1');
  assert.equal(await sql(`select count(*) from payment_disputes where order_id = '${disputedId}' and status = 'released';`), '1');
}

async function main() {
  assert.match(port || '', /^\d{4,5}$/u);
  assert.ok(clusterPath, 'Pass the data directory of a fresh disposable cluster');
  const directory = await psqlRun('postgres', ['-c', 'show data_directory;']);
  assert.equal(realpathSync(directory), realpathSync(clusterPath));
  await psqlRun('postgres', ['-c', 'create database ' + database]);
  try {
    await setup();
    await testFlow();
    console.log('PostgreSQL: role checks, rollback, concurrent approval, dispute, withdrawal and single release passed.');
    await testPaymentAuthorities(sql, migration, readDefinition, { heldOrder, command, client, professional });
    await testCatalogOrderAuthority(sql, migration, readDefinition, { client, professional, outsider, command });
    await testAttachmentAuthority(sql, migration, { client, professional, outsider });
  } finally {
    await psqlRun('postgres', ['-c', 'drop database ' + database]);
  }
}

main().catch(error => {
  console.error(error.stderr || error);
  process.exitCode = 1;
});
