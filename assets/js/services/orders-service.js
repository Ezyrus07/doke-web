/* Doke Orders Service
   Responsibility: business rules for creating and reading marketplace orders. */
(function () {
  'use strict';

  var root = window;
  var Doke = root.Doke || (root.Doke = {});
  var services = Doke.services || (Doke.services = {});

  var ORDERS_WRITE_CANARY_KEYS = Object.freeze({
    enabled: 'doke.canary.ordersWrite.enabled',
    backup: 'doke.canary.ordersWrite.backup.v1',
    ordersProvider: 'doke.ordersProvider',
    readProvider: 'doke.canary.ordersWrite.readProvider',
    orderWriteActivation: 'doke.orderWriteActivation',
    apiBaseUrl: 'doke.apiBaseUrl',
    ordersApiBaseUrl: 'doke.canary.ordersWrite.apiBaseUrl',
    dataProvider: 'doke.dataProvider',
    network: 'doke.flag.enableNetworkRequests',
    marker: 'doke.canary.ordersWrite.targetMarker'
  });
  var ORDERS_WRITE_CANARY_PROVIDER = 'api-write-canary-frontend-activation';
  var ORDERS_WRITE_ALLOWED_ACTIONS = Object.freeze({
    accept: '/orders/:id/accept',
    decline: '/orders/:id/decline',
    quote: '/orders/:id/quote',
    charge: '/orders/:id/charge',
    start: '/orders/:id/start',
    requestCompletion: '/orders/:id/completion-request',
    complete: '/orders/:id/complete',
    updateStatus: '/orders/:id/status',
    transition: '/orders/:id/status'
  });

  function readStorage(key) {
    try { return root.localStorage.getItem(key); }
    catch (error) { return null; }
  }

  function writeStorageValue(key, value) {
    try {
      if (value === null || value === undefined) root.localStorage.removeItem(key);
      else root.localStorage.setItem(key, String(value));
    } catch (error) {
      // Storage can be unavailable in constrained browser modes. Status calls will remain blocked.
    }
  }

  function readQueryParam(key) {
    try { return new URLSearchParams(root.location.search || '').get(key); }
    catch (error) { return null; }
  }

  function normalizeBoolean(value) {
    if (value === true || value === 'true' || value === '1' || value === 'on') return true;
    if (value === false || value === 'false' || value === '0' || value === 'off') return false;
    return undefined;
  }

  function normalizeBaseUrl(value) {
    return String(value || '').trim().replace(/\/$/, '');
  }

  function normalizeMarker(value) {
    var marker = String(value || '').trim().toLowerCase();
    return ['local', 'staging'].indexOf(marker) !== -1 ? marker : '';
  }

  function getRuntimeConfig() {
    return Doke.runtimeConfig && typeof Doke.runtimeConfig === 'object' ? Doke.runtimeConfig : {};
  }

  function getRuntimeFlags() {
    var config = getRuntimeConfig();
    return config.flags && typeof config.flags === 'object' ? config.flags : {};
  }

  function readOrdersWriteCanaryFlag(config) {
    var paramsValue = readQueryParam('dokeOrdersWriteCanary');
    if (paramsValue !== null) return normalizeBoolean(paramsValue) === true;
    if (config.ordersWriteCanary === true || (config.canary && config.canary.ordersWrite === true)) return true;
    return normalizeBoolean(readStorage(ORDERS_WRITE_CANARY_KEYS.enabled)) === true;
  }

  function readOrderWriteActivation(config) {
    var paramsValue = readQueryParam('dokeOrderWriteActivation');
    if (paramsValue !== null) return normalizeBoolean(paramsValue) === true;
    if (config.orderWriteActivation === true || (config.canary && config.canary.orderWriteActivation === true)) return true;
    return normalizeBoolean(readStorage(ORDERS_WRITE_CANARY_KEYS.orderWriteActivation)) === true;
  }

  function readOrdersProvider(config) {
    var paramsValue = readQueryParam('dokeOrdersProvider');
    if (paramsValue !== null) return String(paramsValue || '').trim().toLowerCase();
    return String(config.ordersProvider || (config.canary && config.canary.ordersProvider) || readStorage(ORDERS_WRITE_CANARY_KEYS.ordersProvider) || 'mock').trim().toLowerCase();
  }

  function resolveOrdersReadProvider(config) {
    config = config || {};
    var environment = String(config.environment || '').trim().toLowerCase();
    var nested = config.canary && config.canary.ordersReadProvider;
    var provider = String(
      config.ordersReadProvider
      || nested
      || readStorage(ORDERS_WRITE_CANARY_KEYS.readProvider)
      || config.defaultOrdersProvider
      || (environment === 'local' ? 'mock' : 'supabase-read')
    ).trim().toLowerCase();
    if (provider === ORDERS_WRITE_CANARY_PROVIDER) provider = environment === 'local' ? 'mock' : 'supabase-read';
    if (provider === 'mock' && environment !== 'local') return 'supabase-read';
    return provider === 'supabase-read' ? 'supabase-read' : 'mock';
  }

  function readOrdersApiBaseUrl(config) {
    return normalizeBaseUrl(
      readQueryParam('dokeOrdersWriteApiBaseUrl') ||
      readStorage(ORDERS_WRITE_CANARY_KEYS.ordersApiBaseUrl) ||
      config.apiBaseUrl ||
      readStorage(ORDERS_WRITE_CANARY_KEYS.apiBaseUrl) ||
      ''
    );
  }

  function readNetworkEnabled(config) {
    var paramsValue = readQueryParam('dokeEnableNetwork');
    if (paramsValue !== null) return normalizeBoolean(paramsValue) === true;
    var flags = config.flags && typeof config.flags === 'object' ? config.flags : {};
    if (flags.enableNetworkRequests === true) return true;
    return normalizeBoolean(readStorage(ORDERS_WRITE_CANARY_KEYS.network)) === true;
  }

  function getStoredOrdersWriteMarker() {
    return normalizeMarker(readQueryParam('dokeOrdersWriteCanaryMarker') || readStorage(ORDERS_WRITE_CANARY_KEYS.marker));
  }

  function describeOrdersCanaryTarget(value) {
    try {
      var url = new URL(value);
      return {
        protocol: url.protocol,
        host: url.host,
        pathname: url.pathname,
        label: url.protocol + ' ' + url.host + url.pathname
      };
    } catch (error) {
      return { protocol: '', host: '', pathname: '', label: '' };
    }
  }

  function isSafeOrdersCanaryTarget(value, marker) {
    var description = describeOrdersCanaryTarget(value);
    var host = String(description.host || '').toLowerCase();
    var path = String(description.pathname || '').toLowerCase();
    var explicitMarker = normalizeMarker(marker);
    var safeByHost = /localhost|127\.0\.0\.1|staging|stage|stg|preview|local/.test(host);
    var safeByPath = /staging|stage|stg|preview|local/.test(path);
    if (!description.host || description.protocol !== 'https:' && !/^localhost|127\.0\.0\.1/.test(host)) return false;
    if (safeByHost || safeByPath) return true;
    return explicitMarker === 'local' || explicitMarker === 'staging';
  }

  function createOrdersWriteCanaryBackup() {
    return {
      createdAt: new Date().toISOString(),
      values: {
        'doke.canary.ordersWrite.enabled': readStorage(ORDERS_WRITE_CANARY_KEYS.enabled),
        'doke.ordersProvider': readStorage(ORDERS_WRITE_CANARY_KEYS.ordersProvider),
        'doke.canary.ordersWrite.readProvider': readStorage(ORDERS_WRITE_CANARY_KEYS.readProvider),
        'doke.orderWriteActivation': readStorage(ORDERS_WRITE_CANARY_KEYS.orderWriteActivation),
        'doke.apiBaseUrl': readStorage(ORDERS_WRITE_CANARY_KEYS.apiBaseUrl),
        'doke.canary.ordersWrite.apiBaseUrl': readStorage(ORDERS_WRITE_CANARY_KEYS.ordersApiBaseUrl),
        'doke.dataProvider': readStorage(ORDERS_WRITE_CANARY_KEYS.dataProvider),
        'doke.flag.enableNetworkRequests': readStorage(ORDERS_WRITE_CANARY_KEYS.network),
        'doke.canary.ordersWrite.targetMarker': readStorage(ORDERS_WRITE_CANARY_KEYS.marker)
      }
    };
  }

  function readOrdersWriteCanaryBackup() {
    try {
      var raw = readStorage(ORDERS_WRITE_CANARY_KEYS.backup);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      return null;
    }
  }

  function restoreOrdersWriteCanaryBackup(backup) {
    var values = backup && backup.values || {};
    Object.keys(values).forEach(function (key) { writeStorageValue(key, values[key]); });
    writeStorageValue(ORDERS_WRITE_CANARY_KEYS.backup, null);
    refreshRuntimeOrdersWriteCanaryConfig(false);
  }

  function refreshRuntimeOrdersWriteCanaryConfig(enabled) {
    var config = getRuntimeConfig();
    var flags = Object.assign({}, getRuntimeFlags(), {
      enableNetworkRequests: readNetworkEnabled(config)
    });
    var ordersReadProvider = resolveOrdersReadProvider(config);
    var restoredProvider = readOrdersProvider(config);
    if (!enabled && restoredProvider === ORDERS_WRITE_CANARY_PROVIDER) restoredProvider = ordersReadProvider;
    var ordersProvider = enabled ? ORDERS_WRITE_CANARY_PROVIDER : restoredProvider;
    var ordersReadActivation = ordersReadProvider === 'supabase-read';
    var ordersMockDevelopment = String(config.environment || '').toLowerCase() === 'local' && ordersReadProvider === 'mock';
    Doke.runtimeConfig = Object.freeze(Object.assign({}, config, {
      flags: flags,
      dataProvider: enabled ? 'mock' : (config.dataProvider || 'mock'),
      ordersProvider: ordersProvider,
      ordersReadProvider: ordersReadProvider,
      ordersReadActivation: ordersReadActivation,
      ordersMockDevelopment: ordersMockDevelopment,
      orderWriteActivation: enabled && readOrderWriteActivation(config),
      ordersWriteCanary: enabled,
      apiBaseUrl: readOrdersApiBaseUrl(config) || config.apiBaseUrl || '',
      canary: Object.freeze(Object.assign({}, config.canary || {}, {
        ordersWrite: enabled,
        ordersProvider: ordersProvider,
        ordersReadProvider: ordersReadProvider,
        ordersRead: ordersReadActivation,
        forcedDataProvider: enabled ? 'mock' : (config.canary && config.canary.forcedDataProvider || ''),
        orderWriteActivation: enabled && readOrderWriteActivation(config)
      }))
    }));
  }

  function getOrdersWriteCanaryStatus() {
    var config = getRuntimeConfig();
    var canaryRequested = readOrdersWriteCanaryFlag(config);
    var orderWriteActivation = readOrderWriteActivation(config);
    var ordersProvider = readOrdersProvider(config);
    var ordersReadProvider = resolveOrdersReadProvider(config);
    var apiBaseUrl = readOrdersApiBaseUrl(config);
    var networkEnabled = readNetworkEnabled(config);
    var dataProvider = String(config.dataProvider || readStorage(ORDERS_WRITE_CANARY_KEYS.dataProvider) || 'mock').trim().toLowerCase();
    var targetSafe = Boolean(apiBaseUrl) && isSafeOrdersCanaryTarget(apiBaseUrl, getStoredOrdersWriteMarker());
    var blockers = [];

    if (!canaryRequested) blockers.push('ordersWriteCanary is not enabled.');
    if (ordersProvider !== ORDERS_WRITE_CANARY_PROVIDER) blockers.push('ordersProvider is not api-write-canary-frontend-activation.');
    if (dataProvider !== 'mock') blockers.push('dataProvider must remain mock during orders write canary.');
    if (!orderWriteActivation) blockers.push('orderWriteActivation is not enabled.');
    if (!apiBaseUrl) blockers.push('orders write apiBaseUrl is not configured.');
    if (!networkEnabled) blockers.push('enableNetworkRequests flag is disabled.');
    if (apiBaseUrl && !targetSafe) blockers.push('orders write target is not marked as local/staging.');
    if (typeof root.fetch !== 'function') blockers.push('window.fetch is not available.');

    return Object.freeze({
      domain: 'orders',
      active: blockers.length === 0,
      canaryRequested: canaryRequested,
      ordersProvider: ordersProvider,
      ordersReadProvider: ordersReadProvider,
      dataProvider: dataProvider,
      orderWriteActivation: orderWriteActivation,
      apiBaseUrlConfigured: Boolean(apiBaseUrl),
      networkEnabled: networkEnabled,
      targetSafe: targetSafe,
      blockers: blockers
    });
  }

  function configureOrdersWriteCanary(options) {
    options = options || {};
    var apiBaseUrl = normalizeBaseUrl(options.apiBaseUrl || options.baseUrl || readOrdersApiBaseUrl(getRuntimeConfig()));
    var marker = normalizeMarker(options.targetMarker || options.marker || getStoredOrdersWriteMarker());

    if (!apiBaseUrl) throw new Error('Orders write canary requires apiBaseUrl.');
    if (!isSafeOrdersCanaryTarget(apiBaseUrl, marker)) throw new Error('Orders write canary target is production-like or not marked as local/staging.');

    if (!readOrdersWriteCanaryBackup()) {
      writeStorageValue(ORDERS_WRITE_CANARY_KEYS.backup, JSON.stringify(createOrdersWriteCanaryBackup()));
    }

    writeStorageValue(ORDERS_WRITE_CANARY_KEYS.enabled, 'true');
    writeStorageValue(ORDERS_WRITE_CANARY_KEYS.readProvider, resolveOrdersReadProvider(getRuntimeConfig()));
    writeStorageValue(ORDERS_WRITE_CANARY_KEYS.ordersProvider, ORDERS_WRITE_CANARY_PROVIDER);
    writeStorageValue(ORDERS_WRITE_CANARY_KEYS.orderWriteActivation, 'true');
    writeStorageValue(ORDERS_WRITE_CANARY_KEYS.dataProvider, 'mock');
    writeStorageValue(ORDERS_WRITE_CANARY_KEYS.apiBaseUrl, apiBaseUrl);
    writeStorageValue(ORDERS_WRITE_CANARY_KEYS.ordersApiBaseUrl, apiBaseUrl);
    writeStorageValue(ORDERS_WRITE_CANARY_KEYS.network, 'true');
    if (marker) writeStorageValue(ORDERS_WRITE_CANARY_KEYS.marker, marker);

    refreshRuntimeOrdersWriteCanaryConfig(true);
    var status = getOrdersWriteCanaryStatus();
    if (!status.active) throw new Error('Orders write canary activation blocked: ' + status.blockers.join(' '));
    return status;
  }

  function rollbackOrdersWriteCanary() {
    var backup = readOrdersWriteCanaryBackup();
    if (backup) restoreOrdersWriteCanaryBackup(backup);
    else {
      writeStorageValue(ORDERS_WRITE_CANARY_KEYS.enabled, null);
      writeStorageValue(ORDERS_WRITE_CANARY_KEYS.ordersProvider, null);
      writeStorageValue(ORDERS_WRITE_CANARY_KEYS.readProvider, null);
      writeStorageValue(ORDERS_WRITE_CANARY_KEYS.orderWriteActivation, null);
      writeStorageValue(ORDERS_WRITE_CANARY_KEYS.ordersApiBaseUrl, null);
      writeStorageValue(ORDERS_WRITE_CANARY_KEYS.marker, null);
      refreshRuntimeOrdersWriteCanaryConfig(false);
    }
    return getOrdersWriteCanaryStatus();
  }

  function shouldUseOrdersWriteCanary() {
    return getOrdersWriteCanaryStatus().active === true;
  }

  function normalizeSessionAccessToken(value) {
  var session = value && value.data && value.data.session
    ? value.data.session
    : value && value.session
      ? value.session
      : value || {};
  return normalizeText(session.access_token || session.accessToken || session.token || '');
}

function getSessionToken() {
  var canonicalSession = Doke.session && typeof Doke.session.getSession === 'function'
    ? Doke.session
    : null;
  var canonicalToken = Promise.resolve('');
  if (canonicalSession) {
    try {
      canonicalToken = Promise.resolve(canonicalSession.getSession())
        .then(normalizeSessionAccessToken)
        .catch(function () { return ''; });
    } catch (error) {
      canonicalToken = Promise.resolve('');
    }
  }

  return canonicalToken.then(function (token) {
    if (token) return token;
    if (root.DokeAuth && typeof root.DokeAuth.getAccessToken === 'function') {
      return Promise.resolve(root.DokeAuth.getAccessToken())
        .then(function (value) { return normalizeText(value); })
        .catch(function () { return ''; });
    }
    return '';
  }).then(function (token) {
    if (token) return token;
    var client = root.DokeSupabase && typeof root.DokeSupabase.getClient === 'function'
      ? root.DokeSupabase.getClient()
      : null;
    if (client && client.auth && typeof client.auth.getSession === 'function') {
      return Promise.resolve(client.auth.getSession())
        .then(normalizeSessionAccessToken)
        .catch(function () { return ''; });
    }
    return '';
  });
}

function extractIdempotencyKey(payload, options) {
    payload = payload || {};
    options = options || {};
    return normalizeText(options.idempotencyKey || options.idempotency_key || payload.idempotencyKey || payload.idempotency_key || '');
  }

  // O servidor recusa comando sem chave de repetição.
  function createCommandKey(prefix) {
    return prefix + ':' + (window.crypto && window.crypto.randomUUID
      ? window.crypto.randomUUID()
      : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
  }

  function stripCanaryPayloadMetadata(payload) {
    var body = Object.assign({}, payload || {});
    delete body.idempotencyKey;
    delete body.idempotency_key;
    return body;
  }

  function assertOrdersWriteIdempotencyKey(idempotencyKey) {
    if (!idempotencyKey) throw new Error('Orders write API canary requires idempotencyKey for every mutation.');
  }

  function getOrdersWriteCanaryActionPath(actionName, orderId) {
    var action = String(actionName || '').trim();
    var template = ORDERS_WRITE_ALLOWED_ACTIONS[action];
    if (!template) throw new Error('Orders write API canary action is not allowed: ' + action);
    var id = encodeURIComponent(String(orderId || '').trim());
    if (!id) throw new Error('Orders write API canary action requires orderId.');
    return template.replace(':id', id);
  }



  function createOrdersWriteRequestNonce() {
    var cryptoApi = root.crypto || root.msCrypto;
    if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return 'ord-' + cryptoApi.randomUUID();
    if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
      var bytes = new Uint8Array(16);
      cryptoApi.getRandomValues(bytes);
      return 'ord-' + Array.prototype.map.call(bytes, function (value) {
        return value.toString(16).padStart(2, '0');
      }).join('');
    }
    return 'ord-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  }

  function createOrdersWriteFreshnessHeaders() {
    return {
      issuedAt: new Date().toISOString(),
      nonce: createOrdersWriteRequestNonce()
    };
  }

  function ordersWriteCanaryRequest(path, payload, idempotencyKey) {
    assertOrdersWriteIdempotencyKey(idempotencyKey);
    if (!/^\/orders(\/|$)/.test(path)) return Promise.reject(new Error('Orders write API canary blocked non-orders endpoint: ' + path));

    var status = getOrdersWriteCanaryStatus();
    if (!status.active) return Promise.reject(new Error('Orders write API canary is not active: ' + status.blockers.join(' ')));

    var baseUrl = readOrdersApiBaseUrl(getRuntimeConfig());
    return getSessionToken().then(function (token) {
      if (!token) {
        var authError = new Error('A sessão autenticada é obrigatória para o canário de pedidos.');
        authError.code = 'DOKE_ORDER_CANARY_AUTH_REQUIRED';
        document.dispatchEvent(new CustomEvent('doke:order-command-failed', {
          detail: {
            command: path,
            code: authError.code,
            message: authError.message,
            provider: ORDERS_WRITE_CANARY_PROVIDER
          }
        }));
        throw authError;
      }
      var freshness = createOrdersWriteFreshnessHeaders();
      var headers = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'x-idempotency-key': idempotencyKey,
        'x-doke-request-issued-at': freshness.issuedAt,
        'x-doke-request-nonce': freshness.nonce
      };
      headers.Authorization = 'Bearer ' + token;

      return root.fetch(baseUrl + path, {
        method: 'POST',
        credentials: 'same-origin',
        headers: headers,
        body: JSON.stringify(stripCanaryPayloadMetadata(payload || {}))
      });
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (body) {
        if (!response.ok) {
          var message = body && (body.error || body.message || body.code) || 'Orders write API canary request failed: ' + response.status;
          var error = new Error(message);
          error.code = body && body.code;
          error.status = response.status;
          throw error;
        }
        return normalizeOrderFromProvider(body && (body.order || body.item) || body);
      });
    });
  }

  function ordersWriteCanaryCreate(payload, user) {
    var apiPayload = getApiCreatePayload(payload, user);
    return ordersWriteCanaryRequest('/orders', apiPayload, extractIdempotencyKey(payload));
  }

  function ordersWriteCanaryAction(actionName, orderId, payload, options) {
    payload = payload || {};
    options = options || {};
    var path = getOrdersWriteCanaryActionPath(actionName, orderId);
    var body = Object.assign({}, payload, {
      id: orderId,
      orderId: orderId
    });
    return ordersWriteCanaryRequest(path, body, extractIdempotencyKey(body, options));
  }

  function getRepository() {
    return Doke.repositories && Doke.repositories.orders;
  }

  function assertRepository() {
    var repository = getRepository();
    if (!repository) throw new Error('Orders Repository não foi carregado.');
    return repository;
  }

  function clone(value) {
    if (value == null) return value;
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (error) {
      return value;
    }
  }

  function getRepositoryBoundary() {
    return Doke.repositoryBoundary && typeof Doke.repositoryBoundary === 'object'
      ? Doke.repositoryBoundary
      : null;
  }

  function getOrdersProviderStatus() {
    var boundary = getRepositoryBoundary();
    var boundaryStatus = boundary && typeof boundary.getDataProviderStatus === 'function'
      ? boundary.getDataProviderStatus()
      : null;
    var config = getRuntimeConfig();
    var environment = String(config.environment || '').toLowerCase();
    var configuredProvider = String(config.ordersProvider || 'mock').trim().toLowerCase();
    var ordersReadProvider = resolveOrdersReadProvider(config);
    var activeBoundaryProvider = boundary && typeof boundary.getResourceProviderName === 'function'
      ? boundary.getResourceProviderName('orders')
      : boundaryStatus && boundaryStatus.activeProvider || 'mock';
    var apiReady = boundaryStatus ? boundaryStatus.apiReady === true : false;
    var ordersApiActive = activeBoundaryProvider === 'api' && apiReady;
    var repository = getRepository();
    var readStatus = repository && typeof repository.getProviderStatus === 'function' ? repository.getProviderStatus() : null;
    var ordersRemoteReadActive = readStatus ? readStatus.remoteReadActive : ordersReadProvider === 'supabase-read';
    var mockDevelopmentActive = readStatus ? readStatus.mockDevelopmentActive : false;
    if (ordersRemoteReadActive) ordersReadProvider = 'supabase-read';
    var writeCanaryStatus = getOrdersWriteCanaryStatus();
    var activeProvider = writeCanaryStatus.active
      ? writeCanaryStatus.ordersProvider
      : ordersApiActive
        ? 'api'
        : ordersRemoteReadActive
          ? 'supabase-read'
          : mockDevelopmentActive
            ? 'mock-development'
            : 'blocked';

    return Object.freeze({
      domain: 'orders',
      activeProvider: activeProvider,
      requestedProvider: String(config.requestedOrdersProvider || configuredProvider),
      readProvider: ordersReadProvider,
      apiReady: apiReady || writeCanaryStatus.active,
      ordersApiActive: ordersApiActive,
      ordersRemoteReadActive: ordersRemoteReadActive,
      mockDevelopmentActive: mockDevelopmentActive,
      ordersWriteCanaryActive: writeCanaryStatus.active,
      ordersWriteCanary: writeCanaryStatus,
      fallbackProvider: mockDevelopmentActive ? 'mock-development' : 'none'
    });
  }

  function shouldUseOrdersApi() {
    return getOrdersProviderStatus().ordersApiActive === true;
  }

  function shouldUseOrdersRemoteRead() {
    return getOrdersProviderStatus().ordersRemoteReadActive === true;
  }

  function shouldUseOrdersMockDevelopment() {
    return getOrdersProviderStatus().mockDevelopmentActive === true;
  }


  function assertOrderCommandProviderAvailable(command) {
    var status = getOrdersProviderStatus();
    if (status.ordersApiActive || (!getRuntimeConfig().localOrderGateway && (status.ordersWriteCanaryActive || status.mockDevelopmentActive))) return status;
    var error = new Error('O servidor de pedidos está indisponível para alterações. Nenhuma mudança foi salva localmente.');
    error.code = 'DOKE_ORDER_COMMAND_BOUNDARY_UNAVAILABLE';
    error.command = command || 'order-command';
    document.dispatchEvent(new CustomEvent('doke:order-command-failed', {
      detail: { command: error.command, code: error.code, message: error.message }
    }));
    throw error;
  }

  function normalizeOrderFromProvider(order) {
    if (!order) return order;
    var repository = getRepository();
    if (repository && typeof repository.normalize === 'function') return repository.normalize(order);
    return clone(order);
  }

  // Do perfil público vêm o @usuário (no lugar do nome completo) e a foto; sem eles, ficam o nome e a inicial.
  var partyHandleCache = {};
  function readPartyProfile(userId) {
    var id = normalizeText(userId);
    var profileService = services && services.profile;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || !profileService || typeof profileService.getById !== 'function') return Promise.resolve({});
    var cached = partyHandleCache[id];
    if (cached && Date.now() - cached.at < 300000) return cached.task;
    var task = Promise.resolve(profileService.getById(id)).then(function (profile) {
      var handle = normalizeText(profile && (profile.handle || profile.username)).replace(/^@+/, '');
      return { handle: handle ? '@' + handle : '', avatarUrl: normalizeText(profile && profile.avatarUrl) };
    }).catch(function () { return {}; });
    partyHandleCache[id] = { at: Date.now(), task: task };
    return task;
  }

  function withPartyHandles(payload) {
    var many = Array.isArray(payload);
    if (!payload) return Promise.resolve(payload);
    var orders = many ? payload : (payload ? [payload] : []);
    return Promise.all(orders.map(function (order) {
      if (!order || typeof order !== 'object') return order;
      return Promise.all([
        readPartyProfile(order.professionalId || order.providerId),
        readPartyProfile(order.clientId)
      ]).then(function (parties) {
        var next = Object.assign({}, order);
        var pro = parties[0], client = parties[1];
        if (pro.handle) { next.providerName = pro.handle; next.provider = pro.handle; next.professionalName = pro.handle; }
        if (client.handle) { next.clientName = client.handle; }
        if (pro.avatarUrl) next.providerAvatarUrl = pro.avatarUrl;
        if (client.avatarUrl) next.clientAvatarUrl = client.avatarUrl;
        return next;
      });
    })).then(function (result) { return many ? result : result[0]; });
  }

  function normalizeOrdersFromProvider(payload) {
    var items = Array.isArray(payload)
      ? payload
      : payload && Array.isArray(payload.orders)
        ? payload.orders
        : payload && Array.isArray(payload.items)
          ? payload.items
          : [];
    return items.map(normalizeOrderFromProvider);
  }

  function ordersBoundaryList(filters) {
    var boundary = getRepositoryBoundary();
    if (!boundary || typeof boundary.list !== 'function') return Promise.reject(new Error('Orders API boundary indisponível.'));
    return boundary.list('orders', scopeApiFilters(filters || {})).then(normalizeOrdersFromProvider).then(withPartyHandles);
  }

  function ordersBoundaryGetById(orderId, options) {
    var boundary = getRepositoryBoundary();
    if (!boundary || typeof boundary.getById !== 'function') return Promise.reject(new Error('Orders API boundary indisponível.'));
    var query = { includeProposalDecision: canApproveProposalVersion() };
    if (options && options.includeProposalHistory) query.includeProposalHistory = true;
    return boundary.getById('orders', orderId, query).then(function (response) {
      return normalizeOrderFromProvider(response && response.order || response);
    }).then(withPartyHandles);
  }

  function getApiCommandPayload(payload) {
    var command = stripCanaryPayloadMetadata(payload || {});
    command.__requestMeta = Object.assign({}, payload && payload.__requestMeta || {});
    var idempotencyKey = extractIdempotencyKey(payload || {});
    if (idempotencyKey) command.__requestMeta.idempotencyKey = idempotencyKey;
    return command;
  }

  function ordersBoundaryCreate(payload) {
    var boundary = getRepositoryBoundary();
    if (!boundary || typeof boundary.create !== 'function') return Promise.reject(new Error('Orders API boundary indisponível.'));
    return boundary.create('orders', getApiCommandPayload(payload)).then(function (response) {
      return normalizeOrderFromProvider(response && response.order || response);
    });
  }

  function ordersBoundaryAction(actionName, payload) {
    var boundary = getRepositoryBoundary();
    if (!boundary || typeof boundary.action !== 'function') return Promise.reject(new Error('Orders API boundary indisponível.'));
    return boundary.action('orders', actionName, getApiCommandPayload(payload)).then(function (response) {
      return normalizeOrderFromProvider(response && response.order || response);
    });
  }

  function getCurrentUser() {
    if (Doke.session && typeof Doke.session.getCurrentUser === 'function') return Doke.session.getCurrentUser();
    if (root.DokeAuth && root.DokeAuth.service && typeof root.DokeAuth.service.getCurrentUser === 'function') return root.DokeAuth.service.getCurrentUser();
    return null;
  }

  function getSecurity() {
    return Doke.permissions && typeof Doke.permissions === 'object' ? Doke.permissions : null;
  }

  function auditSecurity(action, result, metadata) {
    var security = getSecurity();
    if (security && typeof security.auditSecurityEvent === 'function') {
      security.auditSecurityEvent(Object.assign({
        type: 'orders_security',
        action: action,
        result: result,
        resource: 'order'
      }, metadata || {}));
    }
  }

  function resolveOrderCapability(actor, order) {
    if (!actor || !actor.id || !order) return '';
    var role = normalizeText(actor.role || '').toLowerCase();
    if (role === 'admin' || role === 'support') return role;
    if (String(order.clientId || order.client_id || '') === String(actor.id)) return 'client';
    if (String(order.professionalId || order.providerId || order.professional_id || '') === String(actor.id)) return 'professional';
    return '';
  }

  function canActorReadOrder(actor, order) {
    return Boolean(resolveOrderCapability(actor, order));
  }

  function assertOrderAccess(order, action, actor) {
    var currentActor = actor || getCurrentUser() || {};
    var security = getSecurity();
    if (security && typeof security.assertResourceAccess === 'function') {
      return security.assertResourceAccess('order', order, action || 'read_order', currentActor);
    }
    if (!canActorReadOrder(currentActor, order)) throw new Error('Você não tem permissão para acessar este pedido.');
    return true;
  }

  function assertOrderTransitionAccess(actor, order, nextStatus) {
    var currentActor = actor || getCurrentUser() || {};
    var capability = resolveOrderCapability(currentActor, order || {});
    var scopedActor = Object.assign({}, currentActor, { role: capability || currentActor.role || 'guest' });
    var security = getSecurity();
    if (security && typeof security.assertOrderTransition === 'function') {
      return security.assertOrderTransition(scopedActor, order || {}, nextStatus || 'pending');
    }
    return canActorTransition(scopedActor, order, nextStatus);
  }

  function scopeApiFilters(filters) {
    filters = filters || {};
    var actor = getCurrentUser() || {};
    var security = getSecurity();
    if (filters.currentUser === false && !(security && typeof security.canAccessAdmin === 'function' && security.canAccessAdmin(actor))) {
      auditSecurity('list_all_denied', 'denied', { actor: actor, reason: 'currentUser_false_requires_admin' });
      return Object.assign({}, filters, { currentUser: true, actorId: actor.id || '', actorRole: actor.role || 'guest' });
    }
    var query = Object.assign({}, filters, { actorId: actor.id || '', actorRole: actor.role || 'guest' });
    // Client-only hints. The API ignores them, and sending them made the same
    // read look different to each consumer, so it was fetched twice.
    delete query.fresh;
    delete query.currentUser;
    return query;
  }

  function normalizeText(value) {
    return String(value || '').trim();
  }

  function parseCurrencyValue(value) {
    var normalized = normalizeText(value).replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
    var amount = Number(normalized);
    return Number.isFinite(amount) ? amount : 0;
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function getInitials(value) {
    return String(value || 'Kontrat')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(function (part) { return part.charAt(0).toUpperCase(); })
      .join('') || 'K';
  }

  function createOrderId() {
    return 'order_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  var STATUS_META = {
    pending: {
      label: 'Aguardando resposta',
      nextAction: 'Acompanhar pedido',
      flow: 'Pedido criado pelo fluxo de orçamento. Aguarde o retorno do profissional.'
    },
    accepted: {
      label: 'Pedido aceito',
      nextAction: 'Abrir conversa',
      flow: 'Pedido aceito pelo profissional. A conversa foi liberada para alinhar proposta e próximos passos.'
    },
    conversation: {
      label: 'Pedido aceito',
      nextAction: 'Abrir conversa',
      flow: 'Pedido aceito pelo profissional. A conversa foi liberada para alinhar proposta e próximos passos.'
    },
    quoted: {
      label: 'Proposta enviada',
      nextAction: 'Aprovar proposta',
      flow: 'O profissional enviou uma proposta. Revise os valores e confirme para liberar o atendimento.'
    },
    scheduled: {
      label: 'Agendado',
      nextAction: 'Acompanhar agendamento',
      flow: 'O horário foi confirmado.'
    },
    in_progress: {
      label: 'Em andamento',
      nextAction: 'Acompanhar atendimento',
      flow: 'A proposta foi aprovada e o atendimento está em andamento.'
    },
    completed: {
      label: 'Concluído',
      nextAction: 'Avaliar atendimento',
      flow: 'Pedido concluído. O cliente pode avaliar o atendimento.'
    },
    cancelled: {
      label: 'Pedido recusado',
      nextAction: 'Pedido encerrado',
      flow: 'Pedido recusado pelo profissional. A justificativa fica registrada no histórico do pedido.'
    }
  };

  function getStatusMeta(status) {
    return STATUS_META[status] || STATUS_META.pending;
  }

  var ORDER_TRANSITIONS = Object.freeze({
    pending: Object.freeze({
      accepted: Object.freeze(['professional']),
      cancelled: Object.freeze(['professional', 'client'])
    }),
    accepted: Object.freeze({
      quoted: Object.freeze(['professional']),
      cancelled: Object.freeze(['professional', 'client'])
    }),
    quoted: Object.freeze({
      in_progress: Object.freeze(['client']),
      cancelled: Object.freeze(['client', 'professional'])
    }),
    in_progress: Object.freeze({
      completed: Object.freeze(['client']),
      cancelled: Object.freeze(['client', 'professional'])
    }),
    completed: Object.freeze({}),
    cancelled: Object.freeze({})
  });

  var ORDER_STATUS_ALIASES = Object.freeze({
    conversation: 'accepted',
    responded: 'quoted'
  });

  function normalizeStatusToken(status) {
    var normalized = normalizeText(status || '').toLowerCase();
    return ORDER_STATUS_ALIASES[normalized] || normalized;
  }

  function getAllowedTransitions(status, role) {
    var currentStatus = normalizeStatusToken(status || 'pending');
    var transitions = ORDER_TRANSITIONS[currentStatus] || {};
    return Object.keys(transitions).filter(function (nextStatus) {
      return !role || transitions[nextStatus].indexOf(role) !== -1;
    });
  }

  function canTransition(order, nextStatus, actor) {
    var currentStatus = normalizeStatusToken(order && order.status || 'pending');
    var targetStatus = normalizeStatusToken(nextStatus);
    var role = resolveOrderCapability(actor || {}, order || {});
    if (!targetStatus || currentStatus === targetStatus) return false;
    var transitions = ORDER_TRANSITIONS[currentStatus] || {};
    if (!Array.isArray(transitions[targetStatus]) || transitions[targetStatus].indexOf(role) === -1) return false;
    return canActorTransition(actor, order, targetStatus);
  }

  function assertCanonicalTransition(order, nextStatus, actor) {
    if (canTransition(order, nextStatus, actor)) return true;
    var currentStatus = normalizeStatusToken(order && order.status || 'pending');
    var allowed = getAllowedTransitions(currentStatus, resolveOrderCapability(actor || {}, order || {}));
    var detail = allowed.length ? ' Próximos estados permitidos: ' + allowed.join(', ') + '.' : '';
    throw new Error('Transição inválida de ' + currentStatus + ' para ' + normalizeStatusToken(nextStatus) + '.' + detail);
  }

  function getApiActionForStatus(status) {
    var normalizedStatus = normalizeText(status || '');
    var actions = {
      accepted: 'accept',
      conversation: 'accept',
      quoted: 'quote',
      in_progress: 'start',
      completed: 'complete',
      cancelled: 'decline'
    };
    return actions[normalizedStatus] || 'updateStatus';
  }

  function getApiCreatePayload(payload, user) {
    payload = payload || {};
    var createdAt = nowIso();
    return Object.assign({}, payload, {
      clientId: user.id,
      clientName: user.name || 'Cliente Kontrat',
      clientInitials: user.initials || user.avatarInitials || getInitials(user.name || 'Cliente Kontrat'),
      status: payload.status || 'pending',
      statusLabel: payload.statusLabel || 'Aguardando resposta',
      nextAction: payload.nextAction || 'Acompanhar pedido',
      title: payload.title || buildTitle(payload),
      source: payload.source || 'budget',
      createdAt: payload.createdAt || createdAt,
      updatedAt: payload.updatedAt || createdAt
    });
  }

  function buildTitle(payload) {
    var service = normalizeText(payload.serviceTitle || payload.service || payload.title || 'Serviço solicitado');
    var address = normalizeText(payload.locationTitle || payload.location || '');
    return address ? service + ' · ' + address : service;
  }

  function validateCreatePayload(payload, user) {
    if (!user || !user.id) throw new Error('Entre na sua conta para solicitar orçamento.');
    if (user.role && ['client', 'professional'].indexOf(user.role) === -1) {
      throw new Error('Esta conta não possui capacidade de cliente para solicitar serviços.');
    }
    if (!normalizeText(payload.serviceId)) throw new Error('Serviço inválido. Abra o anúncio novamente.');
    if (!normalizeText(payload.professionalId || payload.providerId)) throw new Error('Profissional inválido. Abra o anúncio novamente.');
    if (String(payload.professionalId || payload.providerId) === String(user.id)) {
      throw new Error('Você não pode solicitar orçamento para o próprio serviço.');
    }
  }

  function create(payload) {
    payload = payload || {};
    var user = getCurrentUser();
    validateCreatePayload(payload, user);

    if (shouldUseOrdersWriteCanary()) {
      return ordersWriteCanaryCreate(payload, user).then(function (saved) {
        document.dispatchEvent(new CustomEvent('doke:order-created', {
          detail: {
            order: saved,
            user: user,
            provider: ORDERS_WRITE_CANARY_PROVIDER
          }
        }));
        return saved;
      });
    }

    if (shouldUseOrdersApi()) {
      return ordersBoundaryCreate(getApiCreatePayload(payload, user)).then(function (saved) {
        document.dispatchEvent(new CustomEvent('doke:order-created', {
          detail: {
            order: saved,
            user: user,
            provider: 'api'
          }
        }));
        return saved;
      });
    }

    assertOrderCommandProviderAvailable('create');
    var repository = assertRepository();
    var createdAt = nowIso();
    var order = repository.normalize(Object.assign({}, payload, {
      id: payload.id || createOrderId(),
      clientId: user.id,
      clientName: user.name || 'Cliente Kontrat',
      clientInitials: user.initials || user.avatarInitials || getInitials(user.name || 'Cliente Kontrat'),
      status: 'pending',
      statusLabel: 'Aguardando resposta',
      nextAction: 'Acompanhar pedido',
      title: payload.title || buildTitle(payload),
      source: 'budget',
      createdAt: createdAt,
      creatédAt: createdAt,
      updatedAt: createdAt
    }));

    return repository.saveMock(order).then(function (saved) {
      var messagesService = services.messages;
      var conversationTask = messagesService && typeof messagesService.createConversationForOrder === 'function'
        ? messagesService.createConversationForOrder(saved).catch(function (error) {
            console.warn('[DokeOrders:createConversationForOrder]', error);
            return null;
          })
        : Promise.resolve(null);

      return conversationTask.then(function (conversation) {
        var notificationsService = services.notifications;
        var notificationTask = notificationsService && typeof notificationsService.createOrderCreated === 'function'
          ? notificationsService.createOrderCreated(saved, {
              actor: user,
              conversation: conversation,
              conversationId: conversation && conversation.id
            }).catch(function (error) {
              console.warn('[DokeOrders:createOrderNotification]', error);
              return null;
            })
          : Promise.resolve(null);

        return notificationTask.then(function (notification) {
          document.dispatchEvent(new CustomEvent('doke:order-created', {
            detail: {
              order: saved,
              user: user,
              conversation: conversation,
              notification: notification
            }
          }));
          return saved;
        });
      });
    });
  }

  function list(filters) {
    filters = filters || {};
    var actor = getCurrentUser() || {};
    var security = getSecurity();
    var providerStatus = getOrdersProviderStatus();
    if (providerStatus.ordersApiActive) return ordersBoundaryList(filters);
    if (!providerStatus.ordersRemoteReadActive && !providerStatus.mockDevelopmentActive) {
      var unavailable = new Error('Não foi possível carregar agora. Recarregue a página e tente de novo.');
      unavailable.code = 'DOKE_ORDER_READ_AUTHORITY_UNAVAILABLE';
      return Promise.reject(unavailable);
    }
    if (filters.currentUser === false && !(security && typeof security.canAccessAdmin === 'function' && security.canAccessAdmin(actor))) {
      auditSecurity('list_all_denied', 'denied', { actor: actor, reason: 'currentUser_false_requires_admin' });
      return Promise.resolve([]);
    }
    return assertRepository().list(filters).then(function (orders) {
      if (filters.currentUser === false) return orders;
      if (!security || typeof security.canAccessOrder !== 'function') return orders;
      return (orders || []).filter(function (order) { return security.canAccessOrder(actor, order, 'read_order'); });
    }).then(withPartyHandles);
  }

  function listLocal(filters) {
    filters = filters || {};
    var actor = getCurrentUser() || {};
    var security = getSecurity();
    if (filters.currentUser === false && !(security && typeof security.canAccessAdmin === 'function' && security.canAccessAdmin(actor))) {
      auditSecurity('list_local_all_denied', 'denied', { actor: actor, reason: 'currentUser_false_requires_admin' });
      return [];
    }
    return assertRepository().listLocal(filters || {});
  }

  function listForCurrentUser(filters) {
    return list(Object.assign({}, filters || {}, { currentUser: true }));
  }

  function summary(filters) {
    return list(filters || {}).then(function (orders) {
      return (orders || []).reduce(function (result, order) {
        var status = normalizeStatusToken(order && order.status || 'pending');
        result.total += 1;
        result.byStatus[status] = (result.byStatus[status] || 0) + 1;
        return result;
      }, { total: 0, byStatus: {} });
    });
  }

  function getById(orderId, options) {
    var actor = getCurrentUser() || {};
    var providerStatus = getOrdersProviderStatus();
    if (providerStatus.ordersApiActive) {
      return ordersBoundaryGetById(orderId, options).then(function (order) {
        if (order) assertOrderAccess(order, 'read_order', actor);
        return order;
      });
    }
    if (!providerStatus.ordersRemoteReadActive && !providerStatus.mockDevelopmentActive) {
      var unavailable = new Error('Não foi possível carregar agora. Recarregue a página e tente de novo.');
      unavailable.code = 'DOKE_ORDER_READ_AUTHORITY_UNAVAILABLE';
      return Promise.reject(unavailable);
    }
    return assertRepository().getById(orderId).then(function (order) {
      if (order) assertOrderAccess(order, 'read_order', actor);
      return order;
    }).then(withPartyHandles);
  }

  function updateLinkedConversation(order, status, options) {
    var messagesService = services.messages;
    if (!messagesService || typeof messagesService.updateConversationOrder !== 'function') return Promise.resolve(null);
    return messagesService.updateConversationOrder(order, {
      status: status,
      reason: options && options.reason
    }).catch(function (error) {
      console.warn('[DokeOrders:updateConversationOrder]', error);
      return null;
    });
  }

  function ensureAcceptedConversation(order, options) {
    var messagesService = services.messages;
    if (!messagesService || typeof messagesService.createConversationForOrder !== 'function') {
      var unavailable = new Error('Seu pedido foi enviado, mas a conversa não abriu. Tente novamente.');
      unavailable.code = 'DOKE_ACCEPTED_CONVERSATION_AUTHORITY_UNAVAILABLE';
      return Promise.reject(unavailable);
    }
    var idempotencyKey = extractIdempotencyKey(options || {});
    return messagesService.createConversationForOrder(order, {
      commandId: idempotencyKey ? idempotencyKey + ':conversation' : ''
    });
  }

  function isDemoProfessionalActor(actor) {
    return Boolean(actor && actor.role === 'professional' && String(actor.id) === 'user_profissional_demo');
  }

  function canProfessionalActOnOrder(actor, order) {
    if (!actor || actor.role !== 'professional') return true;
    if (String(order.professionalId || order.providerId) === String(actor.id)) return true;
    // Static mock compatibility: older orders may still keep the service-card provider ID.
    // The demo professional account owns all local/mock service orders in Sprint flow tests.
    return isDemoProfessionalActor(actor) && Boolean(order && order.id && (order.clientId || order.serviceId));
  }

  function isOrderClient(actor, order) {
    return Boolean(actor && actor.id && String(order.clientId) === String(actor.id));
  }

  function canActorTransition(actor, order, nextStatus) {
    var capability = resolveOrderCapability(actor, order);
    if (capability === 'professional') {
      return ['accepted', 'quoted', 'in_progress', 'cancelled'].indexOf(normalizeStatusToken(nextStatus)) !== -1;
    }
    if (capability === 'client') {
      return ['in_progress', 'completed', 'cancelled'].indexOf(normalizeStatusToken(nextStatus)) !== -1;
    }
    return false;
  }

  function notifyStatus(order, status, options) {
    var notificationsService = services.notifications;
    if (!notificationsService || typeof notificationsService.createOrderStatusChanged !== 'function') return Promise.resolve(null);
    return notificationsService.createOrderStatusChanged(order, status, options || {}).catch(function (error) {
      console.warn('[DokeOrders:createStatusNotification]', error);
      return null;
    });
  }

  function saveStatus(orderId, nextStatus, statusLabel, options) {
    options = options || {};
    var actor = getCurrentUser() || {};

    if (shouldUseOrdersWriteCanary()) {
      var canaryStatus = nextStatus || 'pending';
      var canaryMeta = getStatusMeta(canaryStatus);
      var canaryPayload = Object.assign({}, options, {
        status: canaryStatus,
        statusLabel: statusLabel || options.statusLabel || canaryMeta.label,
        actorId: actor.id || '',
        actorRole: actor.role || 'guest'
      });
      return ordersWriteCanaryAction(getApiActionForStatus(canaryStatus), orderId, canaryPayload, options).then(function (saved) {
        var conversationTask = canaryStatus === 'accepted'
          ? ensureAcceptedConversation(saved, options)
          : Promise.resolve(null);
        return conversationTask.then(function (conversation) {
          document.dispatchEvent(new CustomEvent('doke:order-status-changed', {
            detail: {
              order: saved,
              status: canaryStatus,
              conversation: conversation,
              provider: ORDERS_WRITE_CANARY_PROVIDER
            }
          }));
          return saved;
        });
      });
    }

    if (shouldUseOrdersApi()) {
      var normalizedStatus = nextStatus || 'pending';
      var meta = getStatusMeta(normalizedStatus);
      var apiPayload = Object.assign({}, options, {
        id: orderId,
        orderId: orderId,
        status: normalizedStatus,
        statusLabel: statusLabel || options.statusLabel || meta.label,
        actorId: actor.id || '',
        actorRole: actor.role || 'guest'
      });
      apiPayload.idempotencyKey = extractIdempotencyKey(apiPayload) || createCommandKey('order-' + getApiActionForStatus(normalizedStatus));

      // The server derives client/professional capability from the order relationship.
      // The browser must not deny a valid command based only on the account's primary role.

      return ordersBoundaryAction(getApiActionForStatus(normalizedStatus), apiPayload).then(function (saved) {
        // The order is already saved here. A conversation failure must not be
        // reported as a failed acceptance.
        var conversationPending = null;
        var conversationTask = normalizedStatus === 'accepted'
          ? ensureAcceptedConversation(saved, options).catch(function (cause) {
              conversationPending = new Error('Pedido aceito. A conversa com o cliente ainda não está disponível.');
              conversationPending.code = 'DOKE_ORDER_ACCEPTED_CONVERSATION_PENDING';
              conversationPending.cause = cause;
              return null;
            })
          : Promise.resolve(null);
        return conversationTask.then(function (conversation) {
          document.dispatchEvent(new CustomEvent('doke:order-status-changed', {
            detail: {
              order: saved,
              status: normalizedStatus,
              conversation: conversation,
              provider: 'api'
            }
          }));
          if (conversationPending) throw conversationPending;
          return saved;
        });
      });
    }

    assertOrderCommandProviderAvailable('transition:' + normalizeStatusToken(nextStatus || 'pending'));
    var repository = assertRepository();
    return repository.getById(orderId).then(function (order) {
      if (!order) throw new Error('Pedido não encontrado.');
      var normalizedStatus = normalizeStatusToken(nextStatus || order.status || 'pending');
      if (!assertOrderTransitionAccess(actor, order, normalizedStatus)) {
        throw new Error('Você não tem permissão para alterar este pedido.');
      }
      assertCanonicalTransition(order, normalizedStatus, actor);
      if (normalizedStatus === 'cancelled' && options.disputeResolutionConfirmed !== true) {
        var financialStatus = normalizeText(order.paymentStatus || order.escrowStatus || '').toLowerCase();
        if (normalizeText(order.paymentId || '') || ['held', 'paid', 'confirmed', 'released', 'refunded'].indexOf(financialStatus) !== -1) {
          throw new Error('Pedidos com pagamento iniciado exigem cancelamento financeiro ou resolução de disputa.');
        }
      }

      var meta = getStatusMeta(normalizedStatus);
      var updatedAt = nowIso();
      var updated = Object.assign({}, order, {
        status: normalizedStatus,
        statusLabel: statusLabel || options.statusLabel || meta.label || order.statusLabel,
        refusalReason: normalizeText(options.reason || order.refusalReason || ''),
        budget: options.budget || order.budget,
        detailBudget: options.budget || order.detailBudget || order.budget,
        payment: options.payment || order.payment,
        proposalAmount: options.amount || order.proposalAmount || '',
        proposalInstallments: options.installments || order.proposalInstallments || '',
        proposalMessageId: options.proposalMessageId || order.proposalMessageId || '',
        proposalCreatedAt: options.proposalCreatedAt || order.proposalCreatedAt || '',
        proposalApprovedAt: options.proposalApprovedAt || order.proposalApprovedAt || '',
        proposalApprovedBy: options.proposalApprovedBy || order.proposalApprovedBy || '',
        approvalSource: options.approvalSource || order.approvalSource || '',
        proposalRejectedAt: options.proposalRejectedAt || order.proposalRejectedAt || '',
        proposalRejectedBy: options.proposalRejectedBy || order.proposalRejectedBy || '',
        proposalRejectionSource: options.rejectionSource || order.proposalRejectionSource || '',
        cancellationType: options.cancellationType || order.cancellationType || '',
        cancellationSource: options.cancellationSource || order.cancellationSource || '',
        cancelledAt: options.cancelledAt || order.cancelledAt || '',
        cancelledBy: options.cancelledBy || order.cancelledBy || '',
        paymentStatus: options.paymentStatus || order.paymentStatus || '',
        escrowStatus: options.escrowStatus || order.escrowStatus || '',
        completionStatus: options.completionStatus || order.completionStatus || '',
        completionRequestedAt: options.completionRequestedAt || order.completionRequestedAt || '',
        completionRequestedBy: options.completionRequestedBy || order.completionRequestedBy || '',
        completionNote: options.completionNote !== undefined ? normalizeText(options.completionNote) : order.completionNote || '',
        completionConfirmedAt: options.completionConfirmedAt || order.completionConfirmedAt || '',
        completionConfirmedBy: options.completionConfirmedBy || order.completionConfirmedBy || '',
        paymentReleasedAt: options.paymentReleasedAt || order.paymentReleasedAt || '',
        paymentReleasedBy: options.paymentReleasedBy || order.paymentReleasedBy || '',
        walletTransactionId: options.walletTransactionId || order.walletTransactionId || '',
        acceptedAt: normalizedStatus === 'accepted' || normalizedStatus === 'conversation' ? order.acceptedAt || updatedAt : order.acceptedAt || '',
        quotedAt: normalizedStatus === 'quoted' ? order.quotedAt || updatedAt : order.quotedAt || '',
        startedAt: normalizedStatus === 'in_progress' ? order.startedAt || updatedAt : order.startedAt || '',
        completedAt: normalizedStatus === 'completed' ? order.completedAt || updatedAt : order.completedAt || '',
        declinedAt: normalizedStatus === 'cancelled' ? order.declinedAt || updatedAt : order.declinedAt || '',
        detailFlow: options.detailFlow || meta.flow || order.detailFlow,
        nextAction: options.nextAction || meta.nextAction || order.nextAction,
        updatedAt: updatedAt
      });

      return repository.saveMock(updated).then(function (saved) {
        return updateLinkedConversation(saved, nextStatus, options).then(function (conversation) {
          return notifyStatus(saved, nextStatus, Object.assign({}, options, {
            actor: actor,
            conversationId: conversation && conversation.id
          })).then(function (notification) {
            document.dispatchEvent(new CustomEvent('doke:order-status-changed', {
              detail: {
                order: saved,
                status: nextStatus,
                conversation: conversation,
                notification: notification
              }
            }));
            return saved;
          });
        });
      });
    });
  }

  function accept(orderId, options) {
    return saveStatus(orderId, 'accepted', 'Pedido aceito', options || {});
  }

  function decline(orderId, reason) {
    var normalizedReason = normalizeText(reason);
    var actor = getCurrentUser() || {};
    if (!normalizedReason) return Promise.reject(new Error('Informe uma justificativa para recusar o pedido.'));
    // Only a client declining needs the current status first. For everyone else
    // the server validates the transition, so the read would only add a round trip.
    var current = actor.role === 'client' ? getById(orderId) : Promise.resolve(null);
    return current.then(function (order) {
      var currentStatus = normalizeStatusToken(order && order.status || '');
      if (actor.role === 'client') {
        if (currentStatus === 'quoted') {
          return rejectProposal(orderId, normalizedReason, { rejectionSource: 'decline-alias' });
        }
        return Promise.reject(new Error('Use o cancelamento do pedido para encerrar uma solicitação própria.'));
      }
      // The server rejects order commands without an idempotency key.
      var idempotencyKey = 'order-decline:' + (window.crypto && window.crypto.randomUUID
        ? window.crypto.randomUUID()
        : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
      return saveStatus(orderId, 'cancelled', 'Pedido recusado', { reason: normalizedReason, idempotencyKey: idempotencyKey });
    });
  }

  // Só esconde da própria lista; o servidor confere participante e status cancelado.
  function removeFromList(orderId) {
    var key = createCommandKey('order-remove');
    var id = normalizeText(orderId);
    if (shouldUseOrdersApi()) return ordersBoundaryAction('removeFromList', { id: id, orderId: id, idempotencyKey: key });
    return ordersWriteCanaryRequest('/orders/' + encodeURIComponent(id) + '/remove-from-list', {}, key);
  }

  var cancellationTasks = Object.create(null);

  function canCancelBeforePayment(order, actor) {
    actor = actor || getCurrentUser() || {};
    if (!order || !actor.id || ['client', 'professional'].indexOf(actor.role) === -1) return false;
    var actorLinked = actor.role === 'client' ? isOrderClient(actor, order) : canProfessionalActOnOrder(actor, order);
    if (!actorLinked) return false;
    var status = normalizeStatusToken(order.status || 'pending');
    if (['pending', 'accepted', 'quoted'].indexOf(status) === -1) return false;
    var paymentStatus = normalizeText(order.paymentStatus || order.escrowStatus || 'pending').toLowerCase();
    if (normalizeText(order.paymentId || '') || ['held', 'paid', 'confirmed', 'released', 'refunded'].indexOf(paymentStatus) !== -1) return false;
    return !hasActiveDispute(order);
  }

  function cancelBeforePayment(orderId, reason, options) {
    options = options || {};
    var normalizedOrderId = normalizeText(orderId);
    var normalizedReason = normalizeText(reason);
    var actor = getCurrentUser() || {};
    if (!normalizedOrderId) return Promise.reject(new Error('Pedido inválido para cancelamento.'));
    if (!normalizedReason) return Promise.reject(new Error('Informe uma justificativa para cancelar o pedido.'));
    if (!actor.id || ['client', 'professional'].indexOf(actor.role) === -1) {
      return Promise.reject(new Error('Entre como cliente ou profissional para cancelar este pedido.'));
    }
    if (cancellationTasks[normalizedOrderId]) return cancellationTasks[normalizedOrderId];

    var task = getById(normalizedOrderId).then(function (order) {
      if (!order) throw new Error('Pedido não encontrado.');
      var actorLinked = actor.role === 'client' ? isOrderClient(actor, order) : canProfessionalActOnOrder(actor, order);
      if (!actorLinked) throw new Error('Você não tem permissão para cancelar este pedido.');
      var status = normalizeStatusToken(order.status || 'pending');
      var cancellationType = actor.role === 'client' ? 'client_cancelled_before_payment' : 'professional_cancelled_before_payment';
      if (status === 'cancelled' && order.cancellationType === cancellationType) return order;
      if (['pending', 'accepted', 'quoted', 'in_progress'].indexOf(status) === -1) {
        throw new Error('Este pedido não pode mais ser cancelado antes do pagamento.');
      }
      var paymentStatus = normalizeText(order.paymentStatus || order.escrowStatus || 'pending').toLowerCase();
      if (normalizeText(order.paymentId || '') || ['held', 'paid', 'confirmed', 'released', 'refunded'].indexOf(paymentStatus) !== -1) {
        throw new Error('O pagamento já foi iniciado. Abra uma contestação para manter o valor protegido.');
      }
      if (hasActiveDispute(order)) throw new Error('O pedido está em contestação e não pode ser cancelado por este fluxo.');

      return saveStatus(normalizedOrderId, 'cancelled', 'Pedido cancelado', {
        reason: normalizedReason,
        cancellationType: cancellationType,
        cancellationSource: options.cancellationSource || 'before-payment',
        cancelledAt: order.cancelledAt || nowIso(),
        cancelledBy: actor.id,
        detailFlow: options.detailFlow || 'O pedido foi cancelado antes da confirmação do pagamento. Nenhum valor foi movimentado.',
        nextAction: options.nextAction || 'Pedido encerrado'
      });
    });

    cancellationTasks[normalizedOrderId] = task.then(function (order) {
      delete cancellationTasks[normalizedOrderId];
      return order;
    }, function (error) {
      delete cancellationTasks[normalizedOrderId];
      throw error;
    });
    return cancellationTasks[normalizedOrderId];
  }

  function findConversationForOrder(orderId) {
    var messagesService = services.messages;
    if (!messagesService) return Promise.resolve(null);

    if (typeof messagesService.listLocalConversations === 'function') {
      var local = messagesService.listLocalConversations({ currentUser: true, orderId: orderId }) || [];
      var localMatch = local.find(function (conversation) {
        return String(conversation && (conversation.orderId || conversation.order && conversation.order.id) || '') === String(orderId || '');
      });
      if (localMatch) return Promise.resolve(localMatch);
    }

    if (typeof messagesService.listConversations === 'function') {
      return messagesService.listConversations({ currentUser: true, orderId: orderId }).then(function (items) {
        return (items || []).find(function (conversation) {
          return String(conversation && (conversation.orderId || conversation.order && conversation.order.id) || '') === String(orderId || '');
        }) || null;
      });
    }

    return Promise.resolve(null);
  }

  function rollbackFinancialMessage(conversationId, messageId, originalError, messageLabel) {
    var messagesService = services.messages;
    var label = normalizeText(messageLabel || 'mensagem');
    if (!messagesService || typeof messagesService.removeMessage !== 'function' || !conversationId || !messageId) {
      throw originalError;
    }

    return messagesService.removeMessage(conversationId, messageId).then(function (removed) {
      if (!removed) {
        originalError.rollbackMessageFailed = true;
        originalError.rollbackError = 'A mensagem de ' + label + ' não pôde ser removida.';
      }
      throw originalError;
    }).catch(function (rollbackError) {
      if (rollbackError === originalError) throw originalError;
      console.warn('[DokeOrders:rollbackFinancialMessage]', rollbackError);
      originalError.rollbackMessageFailed = true;
      originalError.rollbackError = rollbackError && rollbackError.message || String(rollbackError || '');
      throw originalError;
    });
  }

  // O runtime atual expõe as versões do orçamento diretamente à conversa.
  function submitProposalThroughApi(orderId, amount, installments, details) {
    var actor = getCurrentUser() || {};
    var amountCents = Math.round(parseCurrencyValue(amount) * 100);
    var summary = 'Proposta enviada: ' + amount + ' (' + installments + ').';
    var idempotencyKey = 'order-quote:' + (window.crypto && window.crypto.randomUUID
      ? window.crypto.randomUUID()
      : Date.now() + ':' + Math.random().toString(36).slice(2));
    return saveStatus(orderId, 'quoted', 'Proposta enviada', {
      idempotencyKey: idempotencyKey,
      amountCents: amountCents,
      // O banco reconhece o começo {"v":1, confere os itens e reescreve a descrição em linhas.
      description: details ? JSON.stringify({
        v: 1, resumo: summary, inclui: details.included, material: details.material,
        prazo: details.days, nao_inclui: details.excluded
      }) : summary
    }).then(function (order) {
      if (order && order.proposalTimelineAvailable && canApproveProposalVersion()) return { order: order };
      // A proposta já está gravada: uma falha no aviso da conversa não pode parecer falha no envio.
      return findConversationForOrder(orderId).then(function (conversation) {
        if (!conversation || !conversation.id) return { order: order };
        return services.messages.sendMessage(conversation.id, {
          // The canonical quoted event already notifies the client.
          type: 'text', body: summary, text: summary, orderId: orderId, senderId: actor.id || '', mine: true, author: 'Você',
          deferSideEffects: true
        }).then(function (message) {
          return { order: order, message: message, conversationId: conversation.id };
        });
      }).catch(function (error) {
        console.warn('[DokeOrders:proposalNotice]', error);
        return { order: order };
      });
    });
  }

  function submitProposal(orderId, payload) {
    payload = payload || {};
    var actor = getCurrentUser() || {};
    var amount = normalizeText(payload.amount || payload.budget || '');
    var installments = normalizeText(payload.installments || '') || 'À vista';
    var messagesService = services.messages;

    if (!amount) return Promise.reject(new Error('Informe o valor da proposta.'));
    if (parseCurrencyValue(amount) <= 0) return Promise.reject(new Error('Informe um valor de proposta válido e maior que zero.'));
    if (!messagesService || typeof messagesService.sendMessage !== 'function') {
      return Promise.reject(new Error('Serviço de mensagens indisponível para enviar a proposta.'));
    }
    if (shouldUseOrdersApi()) return submitProposalThroughApi(orderId, amount, installments, payload.details);

    return getById(orderId).then(function (order) {
      if (!order) throw new Error('Pedido não encontrado.');
      if (!assertOrderTransitionAccess(actor, order, 'quoted')) {
        throw new Error('Você não tem permissão para enviar proposta neste pedido.');
      }
      assertCanonicalTransition(order, 'quoted', actor);
      return findConversationForOrder(orderId).then(function (conversation) {
        if (!conversation || !conversation.id) throw new Error('Conversa vinculada ao pedido não encontrada.');
        return { order: order, conversation: conversation };
      });
    }).then(function (context) {
      var proposalCreatedAt = nowIso();
      var messagePayload = {
        type: 'proposal',
        financialKind: 'proposal',
        proposalStatus: 'pending',
        proposalCreatedAt: proposalCreatedAt,
        body: normalizeText(payload.messageText || '') || 'Proposta pronta para aprovação. Revise os valores e confirme para liberar o atendimento.',
        text: normalizeText(payload.messageText || '') || 'Proposta pronta para aprovação. Revise os valores e confirme para liberar o atendimento.',
        amount: amount,
        installments: installments,
        orderId: orderId,
        senderId: actor.id || '',
        mine: true,
        author: 'Você',
        deferSideEffects: true
      };

      return messagesService.sendMessage(context.conversation.id, messagePayload).then(function (message) {
        if (!message || !(message.id || message.messageId)) {
          throw new Error('A mensagem da proposta não pôde ser persistida.');
        }
        var messageId = message.id || message.messageId;
        return quote(orderId, {
          amount: amount,
          budget: amount,
          installments: installments,
          proposalMessageId: messageId,
          proposalCreatedAt: proposalCreatedAt
        }).then(function (order) {
          var result = {
            order: order,
            message: message,
            conversationId: context.conversation.id
          };
          if (typeof messagesService.commitMessageEffects !== 'function') return result;
          return messagesService.commitMessageEffects(context.conversation.id, message, { actor: actor }).catch(function (sideEffectError) {
            console.warn('[DokeOrders:commitProposalMessageEffects]', sideEffectError);
            result.sideEffectsPending = true;
            result.sideEffectsError = sideEffectError && sideEffectError.message || String(sideEffectError || '');
            return null;
          }).then(function () {
            return result;
          });
        }, function (error) {
          return rollbackFinancialMessage(context.conversation.id, messageId, error, 'proposta');
        });
      });
    });
  }

  function getMessageIdentifier(message) {
    return normalizeText(message && (message.id || message.messageId) || '');
  }

  function isActualChargeMessage(message, order) {
    if (!message || normalizeText(message.type).toLowerCase() !== 'charge') return false;
    var messageId = getMessageIdentifier(message);
    var chargeMessageId = normalizeText(order && order.chargeMessageId || '');
    var financialKind = normalizeText(message.financialKind || message.kind || '').toLowerCase();
    if (financialKind === 'proposal') return false;
    if (financialKind === 'charge') return true;
    if (message.chargeCreatedAt || message.chargeStatus) return true;
    if (chargeMessageId) return messageId === chargeMessageId;
    return false;
  }

  function findExistingCharge(conversation, order) {
    var messages = Array.isArray(conversation && conversation.messages) ? conversation.messages : [];
    for (var index = messages.length - 1; index >= 0; index -= 1) {
      if (isActualChargeMessage(messages[index], order)) return messages[index];
    }
    return null;
  }

  function isPaymentConfirmed(order) {
    var paymentStatus = normalizeText(order && order.paymentStatus || '').toLowerCase();
    return ['paid', 'confirmed', 'held', 'released'].indexOf(paymentStatus) !== -1;
  }

  function canCreateCharge(order, actor) {
    if (!order || !actor || actor.role !== 'professional') return false;
    if (!canProfessionalActOnOrder(actor, order)) return false;
    if (normalizeStatusToken(order.status || 'pending') !== 'in_progress') return false;
    if (!order.proposalApprovedAt || parseCurrencyValue(order.proposalAmount || order.budget || '') <= 0) return false;
    if (isPaymentConfirmed(order)) return false;
    return !normalizeText(order.chargeMessageId || order.chargeCreatedAt || '');
  }

  function saveChargeMetadata(order, conversation, message, payload, actor) {
    var createdAt = normalizeText(message && message.chargeCreatedAt || '') || nowIso();
    var messageId = getMessageIdentifier(message);
    var metadata = {
      id: order.id,
      orderId: order.id,
      status: normalizeStatusToken(order.status || 'in_progress'),
      statusLabel: order.statusLabel || 'Em andamento',
      chargeCreatedAt: order.chargeCreatedAt || createdAt,
      chargeCreatedBy: actor.id || '',
      chargeMessageId: messageId,
      chargeAmount: payload.amount,
      chargeInstallments: payload.installments,
      paymentStatus: 'pending',
      detailFlow: 'O atendimento está em andamento e a cobrança foi enviada ao cliente. O pagamento ainda está pendente.',
      nextAction: 'Acompanhar pagamento',
      updatedAt: nowIso(),
      actorId: actor.id || '',
      actorRole: actor.role || 'guest'
    };

    var persistence;
    if (shouldUseOrdersWriteCanary()) {
      persistence = ordersWriteCanaryAction('charge', order.id, metadata, payload);
    } else if (shouldUseOrdersApi()) {
      persistence = ordersBoundaryAction('charge', metadata);
    } else {
      var updated = Object.assign({}, order, metadata);
      persistence = assertRepository().saveMock(updated);
    }

    return persistence.then(function (saved) {
      if (!saved) throw new Error('A cobrança não pôde ser vinculada ao pedido.');
      return updateLinkedConversation(saved, saved.status || 'in_progress', metadata).then(function (updatedConversation) {
        document.dispatchEvent(new CustomEvent('doke:order-charge-created', {
          detail: {
            order: saved,
            conversation: updatedConversation || conversation || null,
            message: message
          }
        }));
        return saved;
      });
    });
  }

  var chargeCreationTasks = Object.create(null);

  function runChargeCreation(orderId, executor) {
    if (chargeCreationTasks[orderId]) return chargeCreationTasks[orderId];
    var task = Promise.resolve().then(executor);
    chargeCreationTasks[orderId] = task.then(function (result) {
      delete chargeCreationTasks[orderId];
      return result;
    }, function (error) {
      delete chargeCreationTasks[orderId];
      throw error;
    });
    return chargeCreationTasks[orderId];
  }

  function createCharge(orderId, payload) {
    payload = payload || {};
    var normalizedOrderId = normalizeText(orderId);
    var actor = getCurrentUser() || {};
    var messagesService = services.messages;

    if (!normalizedOrderId) return Promise.reject(new Error('Pedido inválido para cobrança.'));
    if (!messagesService || typeof messagesService.sendMessage !== 'function') {
      return Promise.reject(new Error('Serviço de mensagens indisponível para criar a cobrança.'));
    }

    return runChargeCreation(normalizedOrderId, function () {
      return getById(normalizedOrderId).then(function (order) {
        if (!order) throw new Error('Pedido não encontrado.');
        if (actor.role !== 'professional' || !canProfessionalActOnOrder(actor, order)) {
          throw new Error('Somente o profissional vinculado pode enviar a cobrança.');
        }
        if (normalizeStatusToken(order.status || 'pending') !== 'in_progress') {
          throw new Error('A cobrança só pode ser enviada depois que a proposta for aprovada.');
        }
        if (!order.proposalApprovedAt) {
          throw new Error('A cobrança exige uma proposta previamente aprovada pelo cliente.');
        }
        if (isPaymentConfirmed(order)) {
          throw new Error('Este pedido já possui pagamento confirmado.');
        }

        return findConversationForOrder(normalizedOrderId).then(function (conversation) {
          if (!conversation || !conversation.id) throw new Error('Conversa vinculada ao pedido não encontrada.');
          var existingCharge = findExistingCharge(conversation, order);
          if (existingCharge) {
            return {
              order: order,
              conversation: conversation,
              message: existingCharge,
              conversationId: conversation.id,
              idempotent: true
            };
          }
          if (order.chargeMessageId || order.chargeCreatedAt) {
            throw new Error('Já existe uma cobrança registrada para este pedido.');
          }
          if (!canCreateCharge(order, actor)) {
            throw new Error('A cobrança não está disponível no estado atual deste pedido.');
          }
          return { order: order, conversation: conversation };
        });
      }).then(function (context) {
        if (context.idempotent) return context;
        var approvedAmount = normalizeText(context.order.proposalAmount || context.order.budget || '');
        var requestedAmount = normalizeText(payload.amount || payload.budget || approvedAmount);
        var approvedValue = parseCurrencyValue(approvedAmount);
        var requestedValue = parseCurrencyValue(requestedAmount);
        if (approvedValue <= 0 || requestedValue <= 0) {
          throw new Error('A cobrança precisa ter um valor válido e maior que zero.');
        }
        if (Math.abs(approvedValue - requestedValue) > 0.005) {
          throw new Error('A cobrança deve usar o mesmo valor aprovado na proposta.');
        }

        var installments = normalizeText(payload.installments || context.order.proposalInstallments || '') || 'À vista';
        var chargeCreatedAt = nowIso();
        var messagePayload = {
          type: 'charge',
          financialKind: 'charge',
          chargeStatus: 'pending',
          chargeCreatedAt: chargeCreatedAt,
          paymentStatus: 'pending',
          body: normalizeText(payload.messageText || '') || 'Cobrança enviada. Realize o pagamento pela Kontrat para registrar a transação com segurança.',
          text: normalizeText(payload.messageText || '') || 'Cobrança enviada. Realize o pagamento pela Kontrat para registrar a transação com segurança.',
          amount: approvedAmount,
          installments: installments,
          paid: false,
          orderId: normalizedOrderId,
          senderId: actor.id || '',
          mine: true,
          author: 'Você',
          deferSideEffects: true
        };

        return messagesService.sendMessage(context.conversation.id, messagePayload).then(function (message) {
          var messageId = getMessageIdentifier(message);
          if (!message || !messageId) {
            throw new Error('A mensagem da cobrança não pôde ser persistida.');
          }

          return Promise.all([
            getById(normalizedOrderId),
            findConversationForOrder(normalizedOrderId)
          ]).then(function (latestState) {
            var latestOrder = latestState[0];
            var latestConversation = latestState[1];
            if (!latestOrder || !latestConversation || !latestConversation.id) {
              throw new Error('O pedido ou a conversa deixou de estar disponível durante a cobrança.');
            }
            if (actor.role !== 'professional' || !canProfessionalActOnOrder(actor, latestOrder)) {
              throw new Error('O vínculo profissional mudou antes da cobrança ser confirmada.');
            }
            if (normalizeStatusToken(latestOrder.status || 'pending') !== 'in_progress' || !latestOrder.proposalApprovedAt) {
              throw new Error('O estado do pedido mudou antes da cobrança ser confirmada.');
            }
            if (isPaymentConfirmed(latestOrder)) {
              throw new Error('O pagamento foi confirmado antes da cobrança ser concluída.');
            }

            var persistedChargeId = normalizeText(latestOrder.chargeMessageId || '');
            if (persistedChargeId && persistedChargeId !== messageId) {
              throw new Error('Outra cobrança já foi registrada para este pedido.');
            }

            var chargeMessages = (Array.isArray(latestConversation.messages) ? latestConversation.messages : [])
              .filter(function (candidate) { return isActualChargeMessage(candidate, latestOrder); })
              .slice()
              .sort(function (left, right) {
                var leftTime = normalizeText(left && (left.chargeCreatedAt || left.createdAt || left.timestamp) || '');
                var rightTime = normalizeText(right && (right.chargeCreatedAt || right.createdAt || right.timestamp) || '');
                if (leftTime !== rightTime) return leftTime < rightTime ? -1 : 1;
                var leftId = getMessageIdentifier(left);
                var rightId = getMessageIdentifier(right);
                return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
              });
            if (chargeMessages.length && getMessageIdentifier(chargeMessages[0]) !== messageId) {
              throw new Error('Outra cobrança concorrente foi registrada primeiro para este pedido.');
            }

            return saveChargeMetadata(latestOrder, latestConversation, message, {
              amount: approvedAmount,
              installments: installments
            }, actor);
          }).then(function (order) {
            var result = {
              order: order,
              message: message,
              conversationId: context.conversation.id
            };
            if (typeof messagesService.commitMessageEffects !== 'function') return result;
            return messagesService.commitMessageEffects(context.conversation.id, message, { actor: actor }).catch(function (sideEffectError) {
              console.warn('[DokeOrders:commitChargeMessageEffects]', sideEffectError);
              result.sideEffectsPending = true;
              result.sideEffectsError = sideEffectError && sideEffectError.message || String(sideEffectError || '');
              return null;
            }).then(function () {
              return result;
            });
          }, function (error) {
            return rollbackFinancialMessage(context.conversation.id, messageId, error, 'cobrança');
          });
        });
      });
    });
  }

  function quote(orderId, payload) {
    payload = payload || {};
    return saveStatus(orderId, 'quoted', 'Proposta enviada', {
      idempotencyKey: extractIdempotencyKey(payload),
      amount: normalizeText(payload.amount || payload.budget || ''),
      budget: normalizeText(payload.amount || payload.budget || ''),
      payment: payload.installments || 'Pagamento seguro pela Kontrat',
      installments: payload.installments || '',
      proposalMessageId: normalizeText(payload.proposalMessageId || ''),
      proposalCreatedAt: normalizeText(payload.proposalCreatedAt || ''),
      detailFlow: 'O profissional enviou uma proposta. Revise os valores e confirme para liberar o atendimento.',
      nextAction: 'Aprovar proposta'
    });
  }

  var proposalDecisionTasks = Object.create(null);

  function runProposalDecision(orderId, executor) {
    if (proposalDecisionTasks[orderId]) return proposalDecisionTasks[orderId];
    var task = Promise.resolve().then(executor);
    proposalDecisionTasks[orderId] = task.then(function (order) {
      delete proposalDecisionTasks[orderId];
      return order;
    }, function (error) {
      delete proposalDecisionTasks[orderId];
      throw error;
    });
    return proposalDecisionTasks[orderId];
  }

  function approveProposal(orderId, options) {
    options = options || {};
    var normalizedOrderId = normalizeText(orderId);
    var actor = getCurrentUser() || {};

    if (!normalizedOrderId) return Promise.reject(new Error('Pedido inválido para aprovação da proposta.'));

    if (shouldUseOrdersApi() || shouldUseOrdersWriteCanary()) {
      if (!canApproveProposalVersion()) return Promise.reject(new Error('Aprovação por versão indisponível neste ambiente.'));
      var budgetId = normalizeText(options.budgetId).toLowerCase();
      if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(budgetId)) {
        return Promise.reject(new Error('Recarregue e confira a versão da proposta antes de aprovar.'));
      }
      var boundary = getRepositoryBoundary();
      return Promise.resolve(window.KontratCpf ? window.KontratCpf.ensure() : true).then(function (ready) {
        if (!ready) throw Object.assign(new Error('Para continuar, informe seu CPF.'), { code: 'DOKE_CPF_REQUIRED' });
        return boundary.action('orders', 'approveProposal', getApiCommandPayload({
          id: normalizedOrderId,
          budgetId: budgetId,
          idempotencyKey: 'proposal-approval:' + normalizedOrderId + ':' + budgetId
        }));
      });
    }

    return runProposalDecision(normalizedOrderId, function () {
      return getById(normalizedOrderId).then(function (order) {
        if (!order) throw new Error('Pedido não encontrado.');
        var currentStatus = normalizeStatusToken(order.status || 'pending');

        if (currentStatus === 'in_progress') {
          if (!isOrderClient(actor, order)) throw new Error('Você não tem permissão para aprovar esta proposta.');
          return order;
        }

        if (currentStatus !== 'quoted') {
          throw new Error('A proposta só pode ser aprovada quando o pedido estiver aguardando aprovação.');
        }
        if (!isOrderClient(actor, order)) {
          throw new Error('Somente o cliente vinculado pode aprovar esta proposta.');
        }
        if (parseCurrencyValue(order.proposalAmount || order.budget || '') <= 0) {
          throw new Error('A proposta não possui um valor válido para aprovação.');
        }

        return saveStatus(normalizedOrderId, 'in_progress', 'Em andamento', Object.assign({}, options, {
          proposalApprovedAt: order.proposalApprovedAt || nowIso(),
          proposalApprovedBy: actor.id,
          approvalSource: options.approvalSource || 'client-confirmation',
          paymentStatus: order.paymentStatus || 'pending',
          detailFlow: options.detailFlow || 'A proposta foi aprovada pelo cliente e o atendimento está em andamento.',
          nextAction: options.nextAction || 'Acompanhar atendimento'
        }));
      });
    });
  }

  function canApproveProposalVersion() {
    var config = getRuntimeConfig();
    if (!shouldUseOrdersApi()) return false;
    if (config.environment === 'staging') return true;
    if (config.environment !== 'local') return false;
    try {
      var loopback = ['localhost', '127.0.0.1', '[::1]'];
      var url = new URL(config.apiBaseUrl, root.location.href);
      return Boolean(config.apiBaseUrl) && loopback.indexOf(root.location.hostname) !== -1
        && loopback.indexOf(url.hostname) !== -1 && /^https?:$/.test(url.protocol);
    } catch (_) {
      return false;
    }
  }

  function rejectProposal(orderId, reason, options) {
    options = options || {};
    var normalizedOrderId = normalizeText(orderId);
    var normalizedReason = normalizeText(reason);
    var actor = getCurrentUser() || {};

    if (!normalizedOrderId) return Promise.reject(new Error('Pedido inválido para recusa da proposta.'));
    if (!normalizedReason) return Promise.reject(new Error('Informe uma justificativa para recusar a proposta.'));

    if (shouldUseOrdersApi()) {
      var budgetId = normalizeText(options.budgetId);
      if (!budgetId) return Promise.reject(new Error('Recarregue e confira a versão da proposta antes de recusar.'));
      return runProposalDecision(normalizedOrderId, function () {
        return ordersBoundaryAction('decline', {
          id: normalizedOrderId,
          budgetId: budgetId,
          reason: normalizedReason,
          cancellationType: 'proposal_rejected',
          idempotencyKey: 'proposal-rejection:' + normalizedOrderId + ':' + budgetId
        }).then(function (saved) {
          document.dispatchEvent(new CustomEvent('doke:order-status-changed', {
            detail: { order: saved, status: saved.status, provider: 'api' }
          }));
          return saved;
        });
      });
    }

    return runProposalDecision(normalizedOrderId, function () {
      return getById(normalizedOrderId).then(function (order) {
        if (!order) throw new Error('Pedido não encontrado.');
        var currentStatus = normalizeStatusToken(order.status || 'pending');

        if (currentStatus === 'cancelled' && order.cancellationType === 'proposal_rejected') {
          if (!isOrderClient(actor, order)) throw new Error('Você não tem permissão para recusar esta proposta.');
          return order;
        }
        if (currentStatus !== 'quoted') {
          throw new Error('A proposta só pode ser recusada enquanto aguarda a decisão do cliente.');
        }
        if (!isOrderClient(actor, order)) {
          throw new Error('Somente o cliente vinculado pode recusar esta proposta.');
        }

        if (order.proposalApprovedAt || order.proposalDecision?.approvedAt) {
          var error = new Error('O cliente já aprovou uma versão deste pedido.');
          error.code = 'DOKE_PROPOSAL_ALREADY_APPROVED';
          throw error;
        }

        return saveStatus(normalizedOrderId, 'cancelled', 'Proposta recusada', Object.assign({}, options, {
          reason: normalizedReason,
          proposalRejectedAt: order.proposalRejectedAt || nowIso(),
          proposalRejectedBy: actor.id,
          cancellationType: 'proposal_rejected',
          detailFlow: options.detailFlow || 'O cliente recusou a proposta. O pedido foi encerrado sem iniciar o atendimento.',
          nextAction: options.nextAction || 'Pedido encerrado'
        }));
      });
    });
  }

  function start(orderId, options) {
    return approveProposal(orderId, options || {});
  }

  var paymentHoldTasks = Object.create(null);

  function recordPaymentHold(orderId, payload) {
    payload = payload || {};
    var normalizedOrderId = normalizeText(orderId);
    var actor = getCurrentUser() || {};

    if (!normalizedOrderId) return Promise.reject(new Error('Pedido inválido para confirmação do pagamento.'));
    if (!normalizeText(payload.paymentId || '')) return Promise.reject(new Error('Pagamento não identificado.'));
    if (!normalizeText(payload.chargeMessageId || payload.messageId || '')) return Promise.reject(new Error('Cobrança não identificada.'));
    if (shouldUseOrdersApi() || shouldUseOrdersWriteCanary()) {
      return Promise.reject(new Error('Use o comando de pagamento da API para confirmar este pagamento.'));
    }
    if (paymentHoldTasks[normalizedOrderId]) return paymentHoldTasks[normalizedOrderId];

    var task = assertRepository().getById(normalizedOrderId).then(function (order) {
      if (!order) throw new Error('Pedido não encontrado.');
      if (!isOrderClient(actor, order)) throw new Error('Somente o cliente vinculado pode confirmar este pagamento.');
      if (normalizeStatusToken(order.status || '') !== 'in_progress') {
        throw new Error('O pagamento só pode ser confirmado enquanto o atendimento está em andamento.');
      }
      if (!order.proposalApprovedAt) throw new Error('A proposta precisa estar aprovada antes do pagamento.');

      var paymentId = normalizeText(payload.paymentId || '');
      var chargeMessageId = normalizeText(payload.chargeMessageId || payload.messageId || '');
      var persistedChargeMessageId = normalizeText(order.chargeMessageId || '');
      if (!persistedChargeMessageId || persistedChargeMessageId !== chargeMessageId) {
        throw new Error('A cobrança não corresponde ao pedido informado.');
      }

      var expectedAmount = parseCurrencyValue(order.chargeAmount || order.proposalAmount || order.budget || '');
      var grossAmount = parseCurrencyValue(payload.amount || order.chargeAmount || order.proposalAmount || '');
      var chargedAmount = parseCurrencyValue(payload.chargedAmount || grossAmount);
      var discountAmount = parseCurrencyValue(payload.discountAmount || 0);
      if (!expectedAmount || !grossAmount || Math.abs(expectedAmount - grossAmount) > 0.009) {
        throw new Error('O valor bruto do pagamento não corresponde à cobrança aprovada.');
      }
      if (!chargedAmount || discountAmount < 0 || Math.abs(chargedAmount + discountAmount - grossAmount) > 0.009) {
        throw new Error('O valor cobrado e o desconto não correspondem ao total da cobrança.');
      }

      var currentPaymentStatus = normalizeText(order.paymentStatus || 'pending').toLowerCase();
      if (['held', 'paid', 'confirmed', 'released'].indexOf(currentPaymentStatus) !== -1) {
        if (normalizeText(order.paymentId || '') !== paymentId) {
          throw new Error('Este pedido já possui outro pagamento confirmado.');
        }
        return order;
      }
      if (['pending', 'processing', ''].indexOf(currentPaymentStatus) === -1) {
        throw new Error('O pedido não aceita confirmação de pagamento no estado financeiro atual.');
      }

      var confirmedAt = normalizeText(payload.confirmedAt || payload.paidAt || '') || nowIso();
      var updated = Object.assign({}, order, {
        paymentStatus: 'held',
        escrowStatus: 'held',
        paymentId: paymentId,
        paymentMessageId: chargeMessageId,
        paymentAmount: chargedAmount,
        paymentChargedAmount: chargedAmount,
        paymentGrossAmount: grossAmount,
        paymentDiscountAmount: discountAmount,
        paymentMethod: normalizeText(payload.method || payload.paymentMethod || ''),
        paymentConfirmedAt: order.paymentConfirmedAt || confirmedAt,
        paymentConfirmedBy: actor.id,
        walletTransactionId: normalizeText(payload.walletTransactionId || order.walletTransactionId || ''),
        detailFlow: payload.detailFlow || 'Pagamento confirmado e mantido em garantia pela Kontrat enquanto o serviço está em andamento.',
        nextAction: payload.nextAction || 'Acompanhar atendimento',
        updatedAt: confirmedAt
      });

      return assertRepository().saveMock(updated).then(function (saved) {
        return updateLinkedConversation(saved, 'in_progress', {
          paymentStatus: 'held',
          paymentConfirmed: true,
          paymentMessageId: chargeMessageId
        }).then(function (conversation) {
          document.dispatchEvent(new CustomEvent('doke:order-payment-held', {
            detail: { order: saved, conversation: conversation, paymentId: paymentId }
          }));
          return saved;
        });
      });
    });

    paymentHoldTasks[normalizedOrderId] = task.then(function (order) {
      delete paymentHoldTasks[normalizedOrderId];
      return order;
    }, function (error) {
      delete paymentHoldTasks[normalizedOrderId];
      throw error;
    });
    return paymentHoldTasks[normalizedOrderId];
  }

  function hasActiveDispute(order) {
    var status = normalizeText(order && order.disputeStatus || '').toLowerCase();
    return ['contestacao', 'contestacao_aberta', 'em_analise', 'analise', 'disputed', 'open'].indexOf(status) !== -1;
  }

  function hasHeldPayment(order) {
    var status = normalizeText(order && order.paymentStatus || '').toLowerCase();
    return ['held', 'released'].indexOf(status) !== -1;
  }

  var completionRequestTasks = Object.create(null);

  function recordCompletionRequest(orderId, options) {
    options = options || {};
    var normalizedOrderId = normalizeText(orderId);
    var actor = getCurrentUser() || {};
    if (!normalizedOrderId) return Promise.reject(new Error('Pedido inválido para solicitação de conclusão.'));
    if (!actor.id || actor.role !== 'professional') {
      return Promise.reject(new Error('Use a conta profissional para solicitar a conclusão.'));
    }
    if (completionRequestTasks[normalizedOrderId]) return completionRequestTasks[normalizedOrderId];

    var task = getById(normalizedOrderId).then(function (order) {
      if (!order) throw new Error('Pedido não encontrado.');
      if (!canProfessionalActOnOrder(actor, order)) throw new Error('Somente o profissional vinculado pode solicitar a conclusão.');
      var status = normalizeStatusToken(order.status || 'pending');
      var completionStatus = normalizeText(order.completionStatus || '').toLowerCase();

      if (status === 'completed' || completionStatus === 'confirmed') return order;
      if (status !== 'in_progress') throw new Error('A conclusão só pode ser solicitada durante a execução do pedido.');
      if (!hasHeldPayment(order) || !normalizeText(order.paymentId || '')) {
        throw new Error('O pagamento precisa estar confirmado em garantia antes da conclusão.');
      }
      if (hasActiveDispute(order)) throw new Error('O pedido está em contestação e não pode ser concluído agora.');
      if (completionStatus === 'requested') return order;

      var requestedAt = normalizeText(options.completionRequestedAt || '') || nowIso();
      var metadata = {
        completionStatus: 'requested',
        completionRequestedAt: requestedAt,
        completionRequestedBy: actor.id,
        completionNote: normalizeText(options.completionNote || options.note || ''),
        detailFlow: options.detailFlow || 'O profissional informou que o serviço foi concluído. O cliente deve confirmar ou relatar um problema.',
        nextAction: options.nextAction || 'Confirmar conclusão',
        updatedAt: requestedAt
      };

      if (shouldUseOrdersWriteCanary()) {
        return ordersWriteCanaryAction('requestCompletion', normalizedOrderId, Object.assign({}, metadata, {
          actorId: actor.id,
          actorRole: actor.role
        }), options);
      }
      if (shouldUseOrdersApi()) {
        return ordersBoundaryAction('requestCompletion', Object.assign({}, metadata, {
          id: normalizedOrderId,
          orderId: normalizedOrderId,
          actorId: actor.id,
          actorRole: actor.role
        }));
      }

      return assertRepository().saveMock(Object.assign({}, order, metadata));
    }).then(function (saved) {
      if (!saved) throw new Error('A solicitação de conclusão não pôde ser registrada.');
      return updateLinkedConversation(saved, saved.status || 'in_progress', {
        completionStatus: saved.completionStatus,
        completionRequestedAt: saved.completionRequestedAt,
        completionRequestedBy: saved.completionRequestedBy,
        completionNote: saved.completionNote
      }).then(function (conversation) {
        document.dispatchEvent(new CustomEvent('doke:order-completion-requested', {
          detail: { order: saved, conversation: conversation }
        }));
        return saved;
      });
    });

    completionRequestTasks[normalizedOrderId] = task.then(function (order) {
      delete completionRequestTasks[normalizedOrderId];
      return order;
    }, function (error) {
      delete completionRequestTasks[normalizedOrderId];
      throw error;
    });
    return completionRequestTasks[normalizedOrderId];
  }

  function complete(orderId, options) {
    options = options || {};
    var actor = getCurrentUser() || {};
    return getById(orderId).then(function (order) {
      if (!order) throw new Error('Pedido não encontrado.');
      if (!isOrderClient(actor, order)) throw new Error('Somente o cliente vinculado pode confirmar a conclusão.');
      if (normalizeStatusToken(order.status || '') === 'completed') return order;
      if (normalizeStatusToken(order.status || '') !== 'in_progress') {
        throw new Error('O pedido não está em execução para ser concluído.');
      }
      if (normalizeText(order.completionStatus || '').toLowerCase() !== 'requested') {
        throw new Error('O profissional ainda não solicitou a conclusão deste pedido.');
      }
      if (hasActiveDispute(order)) throw new Error('O pedido está em contestação e não pode ser concluído.');
      if (!options.releaseConfirmed || normalizeText(options.paymentStatus || '').toLowerCase() !== 'released') {
        throw new Error('Não foi possível concluir agora. Recarregue a página e tente de novo.');
      }
      if (!normalizeText(options.paymentId || '') || String(options.paymentId) !== String(order.paymentId || '')) {
        throw new Error('O pagamento liberado não corresponde ao pedido.');
      }

      var confirmedAt = normalizeText(options.completionConfirmedAt || options.paymentReleasedAt || '') || nowIso();
      return saveStatus(orderId, 'completed', 'Concluído', Object.assign({}, options, {
        paymentStatus: 'released',
        escrowStatus: 'released',
        completionStatus: 'confirmed',
        completionConfirmedAt: confirmedAt,
        completionConfirmedBy: actor.id,
        paymentReleasedAt: options.paymentReleasedAt || confirmedAt,
        paymentReleasedBy: actor.id,
        detailFlow: options.detailFlow || 'Pedido concluído pelo cliente. O pagamento foi liberado ao profissional e a avaliação está disponível.',
        nextAction: options.nextAction || 'Avaliar atendimento'
      }));
    });
  }

  function recordReview(orderId, payload) {
    payload = payload || {};
    var normalizedOrderId = normalizeText(orderId || '');
    var actor = getCurrentUser() || {};
    if (!normalizedOrderId) return Promise.reject(new Error('Pedido inválido para registrar avaliação.'));
    if (!payload.reviewConfirmed || !normalizeText(payload.reviewId || '')) {
      return Promise.reject(new Error('Não foi possível concluir agora. Recarregue a página e tente de novo.'));
    }

    return getById(normalizedOrderId).then(function (order) {
      if (!order) throw new Error('Pedido não encontrado para registrar avaliação.');
      if (!isOrderClient(actor, order)) throw new Error('Somente o cliente vinculado pode avaliar este pedido.');
      if (normalizeStatusToken(order.status || '') !== 'completed') {
        throw new Error('Somente pedidos concluídos podem ser avaliados.');
      }
      if (normalizeText(order.paymentStatus || '').toLowerCase() !== 'released') {
        throw new Error('A avaliação exige pagamento liberado ao profissional.');
      }
      if (hasActiveDispute(order)) throw new Error('Pedidos em contestação não podem ser avaliados.');
      if (order.reviewId) {
        if (String(order.reviewId) !== String(payload.reviewId)) {
          throw new Error('Este pedido já possui outra avaliação registrada.');
        }
        return order;
      }

      var reviewedAt = normalizeText(payload.reviewedAt || '') || nowIso();
      return assertRepository().saveMock(Object.assign({}, order, {
        reviewedAt: reviewedAt,
        reviewedBy: actor.id,
        reviewId: payload.reviewId,
        reviewRating: Number(payload.rating || 0),
        reviewTags: Array.isArray(payload.tags) ? payload.tags.slice() : [],
        nextAction: 'Avaliação enviada',
        detailFlow: payload.detailFlow || 'Pedido concluído e avaliado pelo cliente.',
        updatedAt: reviewedAt
      }));
    });
  }

  function updateAttachments(orderId, attachments) {
    var normalizedOrderId = normalizeText(orderId || '');
    var actor = getCurrentUser() || {};
    if (!normalizedOrderId) return Promise.reject(new Error('Pedido inválido para atualizar anexos.'));
    var attachmentRepository = Doke.repositories && Doke.repositories.attachments;
    var normalizedAttachments = attachmentRepository && typeof attachmentRepository.normalizeAll === 'function'
      ? attachmentRepository.normalizeAll(attachments || [])
      : (Array.isArray(attachments) ? attachments.slice(0, 8) : []);

    return getById(normalizedOrderId).then(function (order) {
      if (!order) throw new Error('Pedido não encontrado para atualizar anexos.');
      assertOrderAccess(order, 'update_order_attachments', actor);
      var updatedAt = nowIso();
      return assertRepository().saveMock(Object.assign({}, order, {
        attachments: normalizedAttachments,
        updatedAt: updatedAt
      }));
    }).then(function (saved) {
      return updateLinkedConversation(saved, saved.status || 'pending', {}).then(function () {
        document.dispatchEvent(new CustomEvent('doke:order-attachments-updated', {
          detail: { order: saved, attachments: normalizedAttachments }
        }));
        return saved;
      });
    });
  }

  function updateStatus(orderId, status, options) {
    return saveStatus(orderId, status || 'pending', null, options || {});
  }

  services.orders = Object.freeze({
    provider: 'canonical-orders-service',
    isCanonicalOrderService: true,
    getOrdersProviderStatus: getOrdersProviderStatus,
    getOrdersWriteCanaryStatus: getOrdersWriteCanaryStatus,
    configureOrdersWriteCanary: configureOrdersWriteCanary,
    rollbackOrdersWriteCanary: rollbackOrdersWriteCanary,
    create: create,
    list: list,
    listLocal: listLocal,
    listForCurrentUser: listForCurrentUser,
    summary: summary,
    getById: getById,
    accept: accept,
    decline: decline,
    removeFromList: removeFromList,
    canCancelBeforePayment: canCancelBeforePayment,
    cancelBeforePayment: cancelBeforePayment,
    quote: quote,
    submitProposal: submitProposal,
    createCharge: createCharge,
    canCreateCharge: canCreateCharge,
    approveProposal: approveProposal,
    canApproveProposalVersion: canApproveProposalVersion,
    rejectProposal: rejectProposal,
    start: start,
    recordPaymentHold: recordPaymentHold,
    recordCompletionRequest: recordCompletionRequest,
    complete: complete,
    recordReview: recordReview,
    updateAttachments: updateAttachments,
    updateStatus: updateStatus,
    stateMachine: Object.freeze({
      statuses: Object.freeze(['pending', 'accepted', 'quoted', 'in_progress', 'completed', 'cancelled']),
      aliases: ORDER_STATUS_ALIASES,
      transitions: ORDER_TRANSITIONS,
      normalizeStatus: normalizeStatusToken,
      getStatusMeta: getStatusMeta,
      canTransition: canTransition,
      getAllowedTransitions: getAllowedTransitions
    })
  });

  document.dispatchEvent(new CustomEvent('doke:orders-service-ready', {
    detail: { provider: getOrdersProviderStatus() }
  }));
})();
