'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const runtimeSource = fs.readFileSync('assets/js/core/runtime-config.js', 'utf8');
const boundarySource = fs.readFileSync('assets/js/services/repository-boundary.js', 'utf8');

function runtimeFor({ hostname, search = '', storageEntries = [], windowConfig = undefined }) {
  const storage = new Map(storageEntries);
  const window = {
    location: { hostname, origin: 'https://' + hostname, protocol: 'https:', search },
    localStorage: { getItem(key) { return storage.has(key) ? storage.get(key) : null; } },
    DOKE_RUNTIME_CONFIG: windowConfig
  };
  window.window = window;
  vm.runInNewContext(runtimeSource, { window, URLSearchParams, Object, String, Boolean }, { filename: 'runtime-config.js' });
  return window.Doke.runtimeConfig;
}

const preview = runtimeFor({
  hostname: 'doke-web-git-codex-kontrat-staging-authority-polic-8bea12-doke1.vercel.app',
  search: '?dokeDataProvider=mock&dokeOrdersWriteCanary=1&dokeOrdersProvider=mock',
  storageEntries: [
    ['doke.dataProvider', 'mock'],
    ['doke.canary.ordersWrite.enabled', 'true'],
    ['doke.ordersProvider', 'mock']
  ]
});
assert.strictEqual(preview.environment, 'staging');
assert.strictEqual(preview.remoteAuthorityRequired, true);
assert.strictEqual(preview.mockAuthorityAllowed, false);
assert.strictEqual(preview.dataProvider, 'api');
assert.strictEqual(preview.flags.enableNetworkRequests, true);
assert.strictEqual(preview.apiBaseUrl, 'https://kontrat-staging-api-runtime-git-codex-kontrat-stag-387b11-doke1.vercel.app');
assert.strictEqual(preview.ordersProvider, 'supabase-read');
assert.strictEqual(preview.ordersReadProvider, 'supabase-read');
assert.strictEqual(preview.ordersWriteCanary, false);

const integrationPreview = runtimeFor({
  hostname: 'doke-web-git-codex-kontrat-integration-001-experim-05cf6f-doke1.vercel.app',
  search: '?dokeDataProvider=mock&dokeApiBaseUrl=https://untrusted.example&dokeOrdersWriteCanary=1'
});
assert.strictEqual(integrationPreview.environment, 'staging');
assert.strictEqual(integrationPreview.apiBaseUrl, '/api/staging-gateway');
assert.strictEqual(integrationPreview.dataProvider, 'api');
assert.strictEqual(integrationPreview.remoteAuthorityRequired, true);
assert.strictEqual(integrationPreview.mockAuthorityAllowed, false);
assert.strictEqual(integrationPreview.flags.enableNetworkRequests, true);
assert.strictEqual(integrationPreview.ordersWriteCanary, false);

const stagingApi = runtimeFor({
  hostname: 'preview.doke.example',
  windowConfig: { environment: 'staging', dataProvider: 'api', apiBaseUrl: 'https://api.staging.doke.example', enableNetworkRequests: true }
});
assert.strictEqual(stagingApi.dataProvider, 'api');
assert.strictEqual(stagingApi.flags.enableNetworkRequests, true);

const unauthorizedPreview = runtimeFor({
  hostname: 'doke-web-git-unrelated-preview-doke1.vercel.app',
  search: '?dokeDataProvider=mock&dokeApiBaseUrl=https://untrusted.example&dokeEnableNetwork=1',
  storageEntries: [
    ['doke.dataProvider', 'mock'],
    ['doke.apiBaseUrl', 'https://untrusted.example'],
    ['doke.flag.enableNetworkRequests', 'true']
  ]
});
assert.strictEqual(unauthorizedPreview.environment, 'staging');
assert.strictEqual(unauthorizedPreview.dataProvider, 'blocked');
assert.strictEqual(unauthorizedPreview.flags.enableNetworkRequests, false);
assert.strictEqual(unauthorizedPreview.apiBaseUrl, '');

const local = runtimeFor({
  hostname: '127.0.0.1',
  search: '?dokeDataProvider=mock&dokeOrdersWriteCanary=1'
});
assert.strictEqual(local.environment, 'local');
assert.strictEqual(local.dataProvider, 'mock');
assert.strictEqual(local.ordersWriteCanary, true);

const production = runtimeFor({ hostname: 'doke-web.vercel.app' });
assert.strictEqual(production.environment, 'production');
assert.strictEqual(production.remoteAuthorityRequired, false);
assert.strictEqual(production.dataProvider, 'mock');

const attributes = new Map();
const boundaryWindow = {
  Doke: { runtimeConfig: unauthorizedPreview },
  document: { documentElement: { setAttribute(name, value) { attributes.set(name, value); } } },
  console: { warn() {} }
};
boundaryWindow.window = boundaryWindow;
vm.runInNewContext(boundarySource, { window: boundaryWindow, document: boundaryWindow.document, Object, String, Boolean, Error, Promise }, { filename: 'repository-boundary.js' });

const boundary = boundaryWindow.Doke.repositoryBoundary;
assert.strictEqual(boundary.getActiveProviderName(), 'blocked');
assert.strictEqual(boundary.getDataProviderStatus().activeProvider, 'blocked');
assert.strictEqual(attributes.get('data-doke-data-provider'), 'blocked');
assert.throws(() => boundary.getProvider(), (error) => error && error.code === 'DOKE_REMOTE_AUTHORITY_UNAVAILABLE');

console.log('Staging frontend authority policy passed.');

// Reproduce detail-page ordering: the boundary and mock provider load before
// runtime-config, then the authenticated API provider is registered.
async function validateLateOrdersAuthority(localMode = false) {
  const attrs = new Map();
  const calls = [];
  const events = [];
  const document = {
    documentElement: { setAttribute(name, value) { attrs.set(name, value); } },
    dispatchEvent(event) { events.push(event); }
  };
  const window = {
    location: localMode ? { hostname: '127.0.0.1', origin: 'http://127.0.0.1:5501', protocol: 'http:', search: '?dokeApiBaseUrl=https://attacker.example&dokeDataProvider=api' } : { hostname: 'doke-web-git-codex-kontrat-integration-001-experim-05cf6f-doke1.vercel.app', origin: 'https://doke-web-git-codex-kontrat-integration-001-experim-05cf6f-doke1.vercel.app', protocol: 'https:', search: '' },
    localStorage: { getItem() { return null; } },
    console: { warn() {} },
    Doke: { session: { getCurrentUser() { return { id: 'client-test', role: 'client', name: 'QA' }; } } },
    DOKE_SUPABASE_CLIENT: { auth: { getSession() { return Promise.resolve({ data: { session: { access_token: 'test.header.signature' } } }); } } },
    fetch(url, options) {
      calls.push({ url, options });
      return Promise.resolve({ ok: true, status: 201, json: () => Promise.resolve({ order: { id: 'order-test' } }) });
    }
  };
  window.window = window;
  const context = vm.createContext({ window, document, URL, URLSearchParams, CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } } });
  vm.runInContext(boundarySource, context);
  const boundary = window.Doke.repositoryBoundary;
  boundary.registerProvider('mock', { create() { throw new Error('Unexpected mock write'); }, getPageData() { return { catalog: 'unchanged' }; } });
  vm.runInContext(runtimeSource, context);
  assert.strictEqual(boundary.getResourceProviderName('orders'), 'blocked');
  vm.runInContext(fs.readFileSync('assets/js/services/api-repository-provider.js', 'utf8'), context);
  vm.runInContext(fs.readFileSync('assets/js/services/orders-service.js', 'utf8'), context);
  assert.strictEqual(boundary.getResourceProviderName('orders'), 'api');
  assert.strictEqual(boundary.getActiveProviderName(), 'mock');
  assert.strictEqual((await boundary.getPageData('detalhe-anuncio')).catalog, 'unchanged');
  const orders = window.Doke.services.orders;
  assert.strictEqual(orders.getOrdersProviderStatus().ordersApiActive, true);
  const order = await orders.create({ serviceId: 'service-test', professionalId: 'professional-test', idempotencyKey: 'key-test' });
  assert.strictEqual(order.id, 'order-test');
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, (localMode ? 'https://doke-web-git-codex-kontrat-integration-001-experim-05cf6f-doke1.vercel.app' : '') + '/api/staging-gateway?path=%2Forders');
  if (localMode) assert.strictEqual(calls[0].options.credentials, 'omit');
  assert.strictEqual(calls[0].options.method, 'POST');
  assert.strictEqual(calls[0].options.headers.Authorization, 'Bearer test.header.signature');
  assert.strictEqual(calls[0].options.headers['x-idempotency-key'], 'key-test');
  assert(events.some(event => event.type === 'doke:order-created'));
  window.Doke.runtimeConfig = unauthorizedPreview;
  assert.strictEqual(boundary.getResourceProviderName('orders'), 'blocked');
  assert.throws(() => orders.create({ serviceId: 'service-test', professionalId: 'professional-test' }), error => error.code === 'DOKE_ORDER_COMMAND_BOUNDARY_UNAVAILABLE');
  assert.strictEqual(calls.length, 1);
  console.log('Late-loaded staging orders authority passed.');
}
validateLateOrdersAuthority().then(() => validateLateOrdersAuthority(true)).catch(error => { console.error(error); process.exitCode = 1; });
