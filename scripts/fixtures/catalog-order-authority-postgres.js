'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const orders = require('../../backend/modules/orders/orders-service');

const quote = value => "'" + String(value).replaceAll("'", "''") + "'";
const literal = value => value == null ? 'null'
  : typeof value === 'object' ? quote(JSON.stringify(value)) + '::jsonb'
  : quote(value);

function session(sql, user) {
  const query = statement => sql(String.raw`set role authenticated;
    select set_config('request.jwt.claim.sub', '${user}', false) \gset
    select set_config('request.jwt.claim.role', 'authenticated', false) \gset
    ${statement}`);
  const json = async statement => JSON.parse(await query(statement));
  return {
    query,
    rpc: (name, args) => {
      assert.ok(['create_order_command', 'transition_order_status'].includes(name));
      const parameters = Object.entries(args).map(([key, value]) => {
        assert.match(key, /^p_[a-z_]+$/);
        return key + ' => ' + literal(value);
      }).join(', ');
      return json(`select to_json(public.${name}(${parameters}));`).then(
        data => ({ data }), error => ({ error: new Error(error.stderr || error.message) })
      );
    },
    from(table) {
      assert.ok(['orders', 'services', 'budgets'].includes(table));
      const filters = [];
      const read = () => json(`select coalesce(json_agg(row), '[]') from public.${table} row
        where true ${filters.join(' ')};`);
      return {
        select() { return this; },
        eq(field, value) {
          assert.ok(['id', 'external_id', 'order_id'].includes(field));
          filters.push('and ' + field + ' = ' + quote(value));
          return this;
        },
        async maybeSingle() {
          const rows = await read();
          assert.ok(rows.length <= 1);
          return { data: rows[0] || null };
        },
        then(resolve, reject) { return read().then(data => ({ data })).then(resolve, reject); }
      };
    }
  };
}

async function profileIsolation(sql, migration, users) {
  const { client, professional, outsider } = users;
  const draft = randomUUID();
  const inactive = randomUUID();
  await sql(`
    insert into users values ('${draft}', 'professional', 'active'), ('${inactive}', 'professional', 'inactive');
    create table professional_profiles (
      user_id uuid primary key references users, setup_status text not null, verification_status text,
      setup_payload jsonb not null, created_at timestamptz default now(), updated_at timestamptz default now(),
      completed_orders_count integer default 0, reviews_count integer default 0, average_rating numeric
    );
    alter table professional_profiles enable row level security;
    grant select on professional_profiles to authenticated;
    create policy fixture_profile_owner on professional_profiles for select to authenticated using (user_id = (select auth.uid()));
    insert into professional_profiles(user_id, setup_status, verification_status, setup_payload) values
      ('${professional}', 'active', 'verified', '{"shortBio":"Biography intended for publication","privateEvidence":"SYNTHETIC_PRIVATE_FIELD"}'),
      ('${draft}', 'draft', 'verified', '{"shortBio":"SYNTHETIC_DRAFT"}'),
      ('${inactive}', 'active', 'verified', '{"shortBio":"SYNTHETIC_INACTIVE"}'),
      ('${client}', 'active', 'verified', '{"shortBio":"SYNTHETIC_CLIENT"}');
  `);
  await migration('20261212110000_public_professional_profile_projection_counters.sql');
  const customer = session(sql, client);
  const provider = session(sql, professional);
  const projection = 'select coalesce(json_agg(p), \'[]\') from public.public_professional_profile_projection p;';
  const anonymous = JSON.parse(await sql('set role anon; ' + projection));
  assert.equal(anonymous.length, 1);
  assert.equal(anonymous[0].user_id, professional);
  assert.equal(anonymous[0].short_bio, 'Biography intended for publication');
  assert.ok(!JSON.stringify(anonymous).includes('SYNTHETIC_'));
  assert.deepEqual(JSON.parse(await customer.query(projection)), anonymous);
  assert.deepEqual(JSON.parse(await provider.query(projection)), anonymous);
  assert.equal(await customer.query(`select count(*) from professional_profiles where user_id = '${professional}';`), '0');
  assert.equal(await provider.query(`select count(*) from professional_profiles where user_id = '${professional}';`), '1');
  await assert.rejects(sql('set role anon; select user_id from public.professional_profiles;'), /permission denied/);
  await quoteDashboardIsolation(sql, migration, professional, outsider);
}

async function quoteDashboardIsolation(sql, migration, owner, other) {
  const file = '20261215161234_owner_quote_template_dashboard.sql';
  const source = readFileSync(path.join(__dirname, '../../supabase/migrations', file), 'utf8');
  // Materialize only synthetic inputs for the RPC's four owner-scoped projections.
  // Run the migration's RPC body and grants verbatim.
  const projections = [...source.matchAll(/select (professional_id,[\s\S]+?)\s+from public\.(quote_template_[a-z_]+)\s+where professional_id = owner_id/g)];
  assert.equal(projections.length, 4);
  for (const [, fields, relation] of projections) {
    const columns = fields.split(',').slice(1).map(name => {
      assert.match(name.trim(), /^[a-z_]+$/);
      return name.trim() + ' text';
    });
    await sql(`create table public.${relation}(professional_id uuid not null, ${columns.join(', ')});
      insert into public.${relation}(professional_id) values ('${owner}'), ('${other}');`);
  }
  await migration(file);
  const invoke = 'select public.get_owner_quote_template_dashboard();';
  await assert.rejects(sql('set role anon; ' + invoke), /permission denied/);
  const accounts = [owner, other];
  const results = await Promise.all(accounts.map(id => session(sql, id).query(invoke).then(JSON.parse)));
  results.forEach((result, index) => {
    assert.equal(result.ownerId, accounts[index]);
    for (const key of ['metrics', 'dropoff', 'recommendations', 'benchmarks']) {
      assert.deepEqual(result[key].map(row => row.professional_id), [accounts[index]]);
    }
  });
}

async function testCatalogOrderAuthority(sql, migration, readDefinition, users) {
  const { client, professional, outsider } = users;
  await profileIsolation(sql, migration, users);
  await sql(`
    alter table services add column professional_id uuid references users, add column status text,
      add column approved_version_id uuid, add column moderation_status text;
    create table service_versions (
      id uuid primary key, service_id uuid not null references services, professional_id uuid not null references users,
      version_number integer not null, review_status text not null, snapshot jsonb not null
    );
    alter table orders alter column id set default gen_random_uuid(), add column title text, add column description text,
      add column city text, add column state text, add column service_version_id uuid references service_versions,
      add column service_snapshot jsonb;
    create table budgets (
      id uuid primary key default gen_random_uuid(), order_id uuid not null references orders,
      professional_id uuid not null references users, amount_cents integer not null, currency text not null,
      description text, status text not null, valid_until timestamptz, created_at timestamptz default now()
    );
    alter table orders enable row level security;
    create policy orders_participants_select on orders for select to authenticated
      using (auth.uid() = client_id or auth.uid() = professional_id);
    grant select on services, budgets to authenticated;
  `);
  await migration('157_order_service_snapshot_coalesce_fix.sql');
  await sql(readDefinition('20260729201000_ord_a03_order_command_boundary.sql', 'public.create_order_command'));
  await sql(readDefinition('20260729201000_ord_a03_order_command_boundary.sql', 'public.submit_order_quote_command'));
  await migration('20261215233000_order_proposal_approval.sql');
  await sql(`
    create trigger trg_orders_service_snapshot_authority
    before insert or update of status, service_id, professional_id, service_version_id, service_snapshot, metadata
    on public.orders for each row execute function private.canonicalize_order_service_snapshot();
    revoke all on function public.create_order_command(text,text,text,text,text,timestamptz,jsonb,text) from public, anon;
    grant execute on function public.create_order_command(text,text,text,text,text,timestamptz,jsonb,text) to authenticated;
    revoke all on function public.submit_order_quote_command(uuid,text,integer,text,text,timestamptz) from public, anon;
    grant execute on function public.submit_order_quote_command(uuid,text,integer,text,text,timestamptz) to authenticated;
  `);
  const service = randomUUID();
  const approved = randomUUID();
  const pending = randomUUID();
  await sql(`
    insert into services(id, external_id, professional_id, status, approved_version_id, moderation_status)
    values ('${service}', 'catalog-authority-fixture', '${professional}', 'published', '${approved}', 'changes_pending_review');
    insert into service_versions values
      ('${approved}', '${service}', '${professional}', 1, 'approved', '{"title":"Approved listing","priceLabel":"R$ 180"}'),
      ('${pending}', '${service}', '${professional}', 2, 'pending_review', '{"title":"Pending listing","priceLabel":"R$ 999"}');
  `);
  const customer = { id: client, role: 'client' };
  const provider = { id: professional, role: 'professional' };
  const thirdParty = { id: outsider, role: 'client' };
  const body = {
    serviceId: 'catalog-authority-fixture', title: 'Synthetic quote request', idempotencyKey: 'catalog-authority-order',
    professionalId: outsider, serviceSnapshot: { title: 'Client-supplied snapshot' }
  };
  const request = actor => ({ supabase: session(sql, actor.id), body });
  await assert.rejects(orders.createOrder(request(provider), provider), { code: 'DOKE_ORDER_OWN_SERVICE_FORBIDDEN' });
  const calls = await Promise.all([orders.createOrder(request(customer), customer), orders.createOrder(request(customer), customer)]);
  const { order } = calls[0];
  assert.equal(calls[1].order.id, order.id);
  assert.equal(order.professionalId, professional);
  assert.equal(order.clientId, client);
  assert.equal(order.serviceVersionId, approved);
  assert.equal(order.serviceSnapshot.title, 'Approved listing');
  assert.equal(await sql(`select count(*) from orders where external_id = 'catalog-authority-order';`), '1');
  await assert.rejects(orders.getOrder(request(thirdParty), thirdParty, order.id), /Order not found/);
  await assert.rejects(orders.acceptOrder(request(customer), customer, order.id));
  await assert.rejects(request(customer).supabase.query(`update orders set status = 'accepted' where id = '${order.id}';`), /permission denied/);
  await assert.rejects(orders.createOrder(request(thirdParty), thirdParty), /DOKE_ORDER_EXTERNAL_ID_CONFLICT/);

  const transitions = await Promise.all([
    orders.acceptOrder(request(provider), provider, order.id),
    orders.acceptOrder(request(provider), provider, order.id)
  ]);
  assert.deepEqual(transitions.map(result => [result.order.id, result.order.status]),
    [[order.id, 'accepted'], [order.id, 'accepted']]);
  await testAcceptedOrderJourney(sql, order.id, users);
  await sql(`update services set status = 'archived' where id = '${service}';`);
  const [clientRead, providerRead] = await Promise.all([
    orders.getOrder(request(customer), customer, order.id),
    orders.getOrder(request(provider), provider, order.id)
  ]);
  assert.deepEqual(clientRead, providerRead);
  assert.equal(clientRead.order.status, 'completed');
  assert.equal(clientRead.order.serviceSnapshot.priceLabel, 'R$ 180');
  assert.equal(await sql(`select count(*) from private.order_domain_events where order_id = '${order.id}' and event_type = 'order.accepted';`), '1');
  console.log('PostgreSQL: catalog order, immutable approved listing, participant isolation, proposal, concurrent acceptance and completion passed.');
}

async function testAcceptedOrderJourney(sql, orderId, users) {
  const { client, professional, outsider, command } = users;
  const customer = session(sql, client);
  const provider = session(sql, professional);
  const thirdParty = session(sql, outsider);
  await sql(`insert into conversations(order_id, client_id, professional_id)
    values ('${orderId}', '${client}', '${professional}');`);
  const submit = `select public.submit_order_quote_command('${orderId}', 'accepted', 1000);`;
  await assert.rejects(customer.query(submit), /DOKE_ORDER_PROFESSIONAL_REQUIRED/);
  const { budget } = JSON.parse(await provider.query(submit));
  const approve = `select public.approve_order_proposal_command('${orderId}', '${budget.id}');`;
  await assert.rejects(provider.query(approve), /DOKE_ORDER_CLIENT_REQUIRED/);
  await assert.rejects(thirdParty.query(approve), /DOKE_ORDER_CLIENT_REQUIRED/);
  await assert.rejects(sql(`set role anon; ${approve}`), /permission denied/);
  const receipts = await Promise.all([customer.query(approve), customer.query(approve)]);
  assert.deepEqual(...receipts.map(receipt => JSON.parse(receipt).decision));
  assert.equal(await thirdParty.query(`select public.read_order_proposal_decision('${orderId}') is null;`), 't');
  assert.equal(await provider.query(`select public.read_order_proposal_decision('${orderId}') ->> 'budgetId';`), budget.id);

  // Isolate the retained-payment fixture from PSP and funding authority. From this
  // point the real completion RPC controls settlement on the same catalog order.
  await sql(`
    with payment as (
      insert into payments(order_id, client_id, professional_id, status, escrow_status, charged_amount_cents)
      values ('${orderId}', '${client}', '${professional}', 'held', 'held', 1000) returning id
    ), receipt as (
      insert into transactions(order_id, payment_id, wallet_user_id, status, net_amount_cents)
      select '${orderId}', id, '${professional}', 'held', 900 from payment returning id
    )
    insert into wallet_receivables(transaction_id, status) select id, 'held' from receipt;
    update wallets set pending_cents = pending_cents + 900 where user_id = '${professional}';
  `);
  await customer.query(`select public.transition_order_status('${orderId}', 'quoted', 'in_progress');`);
  await command(professional, 'request_order_completion', { orderId });
  const approval = { orderId, expectedAmountCents: 1000 };
  await assert.rejects(command(outsider, 'approve_order_completion', approval), /CLIENT_REQUIRED/);
  const completions = await Promise.all([
    command(client, 'approve_order_completion', approval),
    command(client, 'approve_order_completion', approval)
  ]);
  assert.deepEqual(completions.map(result => result.updated).sort(), [false, true]);
  assert.equal(await sql(`select concat_ws('|', o.status, p.status, r.status,
    (select count(*) from private.order_domain_events e where e.order_id = o.id and e.event_type = 'order.proposal_approved'),
    (select count(*) from notifications n where n.order_id = o.id and n.type = 'payment_released'))
    from orders o join payments p on p.order_id = o.id join transactions t on t.payment_id = p.id
    join wallet_receivables r on r.transaction_id = t.id where o.id = '${orderId}';`), 'completed|released|available|1|1');
}

module.exports = { testCatalogOrderAuthority };
