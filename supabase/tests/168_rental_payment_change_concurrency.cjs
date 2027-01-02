'use strict';

// Usage: node this-file.cjs <psql> <port> <user> <disposable-database>
// The disposable database must have test payment enabled.
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

const [psql, port, user, database] = process.argv.slice(2);
assert.ok(psql && /^\d{1,5}$/.test(port) && user && database, 'Provide the local test database arguments');
const args = ['-X', '-w', '-qAt', '-h', '127.0.0.1', '-p', port, '-U', user, '-d', database, '-v', 'ON_ERROR_STOP=1'];
const sql = (statement) => execFileSync(psql, [...args, '-c', statement], { encoding: 'utf8' }).trim();
const day = "(now() at time zone 'America/Sao_Paulo')::date";
const identity = (id) => `set local role authenticated;
  select set_config('request.jwt.claim.sub', '${id}', true);
  select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', true);`;

function connection(label, rental) {
  const name = label + '-' + rental;
  const child = spawn(psql, args, { env: { ...process.env, PGAPPNAME: name }, stdio: ['pipe', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  child.stdin.on('error', () => {});
  const done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, output }));
  });
  return { name, child, done, has: (marker) => output.includes(marker) };
}

async function until(condition) {
  for (let check = 0; check < 80; check += 1) {
    if (condition()) return;
    await delay(50);
  }
  throw new Error('The expected connection state did not occur');
}

function isBlockedBy(waiter, holder) {
  return sql(`select exists (
    select 1 from pg_stat_activity waiting
    join pg_stat_activity holding on holding.pid = any(pg_blocking_pids(waiting.pid))
    where waiting.application_name='${waiter.name}' and holding.application_name='${holder.name}'
  )`) === 't';
}

async function runRace(first) {
  const [renter, owner, product, rental] = Array.from({ length: 4 }, randomUUID);
  let change;
  let payment;
  try {
    sql(`insert into auth.users (id,email) values ('${renter}','${renter}@example.test'), ('${owner}','${owner}@example.test');
      insert into public.users (id,email,role,status,onboarding_status)
      select id,email,'client','active','completed' from auth.users where id in ('${renter}','${owner}')
      on conflict (id) do update set status = 'active';
      insert into private.account_cpfs(user_id,digest,last2)
      values ('${renter}',decode(replace('${renter}','-',''),'hex'),'00');
      insert into public.products(id,seller_id,category_id,name,description,city,state,mode,
        rental_day_cents,rental_deposit_cents,review_status)
      values ('${product}','${owner}','comidas','Rental concurrency fixture','Disposable checkout fixture','Salvador','BA','rent',100,200,'approved');
      insert into public.rental_requests (id,product_id,renter_id,owner_id,item_name,status,starts_on,ends_on,
        day_cents,rent_cents,deposit_cents,pay_by,new_starts_on,new_ends_on,new_rent_cents)
      values ('${rental}','${product}','${renter}','${owner}','Rental fixture','accepted',${day}+1,${day}+3,
        100,200,200,now()+interval '1 day',${day}+4,${day}+7,300);`);
    if (first === 'payment') {
      payment = connection('rental-payment', rental);
      payment.child.stdin.write(`begin; set local statement_timeout='12s';
        ${identity(renter)} select public.pay_rental_test('${rental}',400,'pix');
        \n\\echo PAYMENT_LOCKED\n`);
      await until(() => payment.has('PAYMENT_LOCKED'));

      change = connection('rental-change', rental);
      change.child.stdin.end(`begin; set local statement_timeout='12s';
        ${identity(owner)} select public.decide_rental_change('${rental}',true,${day}+4,${day}+7); commit;\n`);
      await until(() => isBlockedBy(change, payment));
      payment.child.stdin.end('commit;\n');

      const [renterResult, ownerResult] = await Promise.all([payment.done, change.done]);
      const diagnostics = renterResult.output + ownerResult.output;
      assert.doesNotMatch(diagnostics, /deadlock detected/i);
      assert.equal(renterResult.code, 0, diagnostics);
      assert.notEqual(ownerResult.code, 0, diagnostics);
      assert.match(ownerResult.output, /DOKE_RENTAL_CHANGED/);
      assert.equal(sql(`select (paid_at is not null and payment_method='sandbox_pix'
        and starts_on=${day}+1 and ends_on=${day}+3 and rent_cents=200 and deposit_cents=200
        and new_starts_on is null and new_ends_on is null and new_rent_cents is null)
        from public.rental_requests where id='${rental}'`), 't');
      console.log('PASS: payment wins, the original dates and total remain, and the change is refused.');
      return;
    }

    change = connection('rental-change', rental);
    change.child.stdin.write(`begin; set local statement_timeout='12s';
      select 1 from public.products where id='${product}' for update;
      \n\\echo PRODUCT_LOCKED\n`);
    await until(() => change.has('PRODUCT_LOCKED'));
    payment = connection('rental-payment', rental);
    payment.child.stdin.end(`begin; set local statement_timeout='12s';
      ${identity(renter)} select public.pay_rental_test('${rental}',400,'pix'); commit;\n`);
    await until(() => isBlockedBy(payment, change));
    change.child.stdin.end(`${identity(owner)}
      select public.decide_rental_change('${rental}',true,${day}+4,${day}+7); commit;\n`);
    const [ownerResult, renterResult] = await Promise.all([change.done, payment.done]);
    const diagnostics = ownerResult.output + renterResult.output;
    assert.doesNotMatch(diagnostics, /deadlock detected/i);
    assert.equal(ownerResult.code, 0, diagnostics);
    assert.notEqual(renterResult.code, 0, diagnostics);
    assert.match(renterResult.output, /DOKE_RENTAL_CHANGED/);
    assert.equal(sql(`select (starts_on=${day}+4 and ends_on=${day}+7 and rent_cents=300 and paid_at is null)
      from public.rental_requests where id='${rental}'`), 't');
    sql(`begin; ${identity(renter)} select public.pay_rental_test('${rental}',500,'pix'); commit;`);
    assert.equal(sql(`select (paid_at is not null and starts_on=${day}+4 and rent_cents=300)
      from public.rental_requests where id='${rental}'`), 't');
    console.log('PASS: date change wins, old total is refused, and the new total confirms payment.');
  } finally {
    for (const session of [change, payment]) {
      if (!session) continue;
      if (!session.child.stdin.destroyed && !session.child.stdin.writableEnded) session.child.stdin.end('rollback;\n');
      await session.done;
    }
    sql(`delete from public.rental_requests where id='${rental}';
      delete from public.products where id='${product}';
      delete from public.users where id in ('${renter}','${owner}');
      delete from auth.users where id in ('${renter}','${owner}');`);
  }
}

runRace('change').then(() => runRace('payment')).catch((error) => { console.error(error); process.exitCode = 1; });
