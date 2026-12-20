'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const orderId = 'aa000000-0000-4000-8000-000000000001';

function load(file, window, globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  vm.runInNewContext(source, { window, console, ...globals }, { filename: file });
}

test('quote submission metrics link the API UUID and preserve legacy order references', async () => {
  const events = [];
  const service = { id: 'service', professional_id: 'professional' };
  const serviceQuery = {
    select() { return this; },
    limit() { return this; },
    eq() { return this; },
    async maybeSingle() { return { data: service }; }
  };
  const client = {
    auth: { async getUser() { return { data: { user: { id: 'customer' } } }; } },
    from(table) {
      if (table === 'services') return serviceQuery;
      assert.equal(table, 'quote_template_funnel_events');
      return { async insert(event) { events.push(event); return {}; } };
    }
  };
  const window = { DokeSupabase: { getClient: () => client } };
  load('assets/js/repositories/quote-template-metrics-repository.js', window);
  const metrics = window.Doke.repositories.quoteTemplateMetrics;
  const base = { eventType: 'submitted', serviceId: 'service', sessionKey: 'session', visitorKey: 'visitor' };

  await metrics.recordFunnelEvent({ ...base, orderExternalId: orderId });
  await metrics.recordFunnelEvent({ ...base, orderExternalId: 'legacy-order' });
  await metrics.recordFunnelEvent({ ...base, orderId, orderExternalId: 'legacy-order' });

  assert.deepEqual(events.map(event => [event.order_id, event.order_external_id]), [
    [orderId, orderId], [null, 'legacy-order'], [orderId, 'legacy-order']
  ]);
});

test('API proposal keeps its chat summary without requesting a second notification', async () => {
  const calls = [];
  const order = { id: orderId, status: 'quoted' };
  const message = { id: 'message' };
  const window = {
    Doke: {
      runtimeConfig: { environment: 'staging' },
      session: { getCurrentUser: () => ({ id: 'professional', role: 'professional' }) },
      repositoryBoundary: {
        getDataProviderStatus: () => ({ activeProvider: 'api', apiReady: true }),
        async action(resource, action) {
          calls.push(action);
          assert.equal(resource, 'orders');
          assert.equal(action, 'quote');
          return { order };
        }
      },
      services: {
        messages: {
          listLocalConversations: () => [{ id: 'conversation', orderId }],
          async sendMessage(id, payload) {
            calls.push('summary');
            assert.equal(id, 'conversation');
            assert.match(payload.body, /125,00/);
            if (!payload.deferSideEffects) calls.push('client notification');
            return message;
          }
        }
      }
    }
  };
  load('assets/js/services/orders-service.js', window, {
    document: { dispatchEvent() {} },
    CustomEvent: class {}
  });
  const result = await window.Doke.services.orders.submitProposal(orderId, { amount: '125,00' });
  assert.equal(result.order.id, orderId);
  assert.equal(result.message, message);
  assert.deepEqual(calls, ['quote', 'summary']);
});

test('server-owned message delivery leaves notification creation to the database', async () => {
  const calls = [];
  const conversation = { id: 'conversation', clientId: orderId, professionalId: 'professional' };
  let actor = { id: orderId, role: 'client' };
  const window = { Doke: {
    session: { getCurrentUser: () => actor },
    repositories: { messages: { async getById() { return conversation; } } },
    services: { notifications: { async createMessageReceived() { calls.push('local notification'); } } }
  } };
  load('assets/js/services/message-service.js', window, {
    document: { dispatchEvent(event) { calls.push(event.type); } },
    CustomEvent: class { constructor(type) { this.type = type; } }
  });

  const service = window.Doke.services.messages;
  const message = { id: 'message', senderId: orderId, text: 'Mensagem de teste' };
  assert.equal(await service.commitMessageEffects(conversation.id, message), message);
  assert.deepEqual(calls, ['doke:message-sent']);

  calls.length = 0;
  actor = { id: 'professional', role: 'professional' };
  assert.equal(await service.commitMessageEffects(conversation.id, message), message);
  assert.deepEqual(calls, ['local notification', 'doke:message-sent']);
});
