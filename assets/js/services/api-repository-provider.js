(function () {
  'use strict';

  var Doke = window.Doke || (window.Doke = {});

  var RESOURCE_ENDPOINTS = Object.freeze({
    users: '/users',
    currentUser: '/users/me',
    profiles: '/profiles',
    currentProfile: '/profiles/me',
    professionals: '/professionals',
    services: '/services',
    orders: '/orders',
    conversations: '/conversations',
    messages: '/messages',
    payments: '/payments',
    walletSummary: '/wallet',
    walletTransactions: '/wallet/transactions',
    walletMonthlyDashboard: '/wallet/dashboard',
    walletMonthlyHistory: '/wallet/monthly-history',
    walletReceivablesSchedule: '/wallet/receivables/schedule',
    walletBankAccount: '/wallet/bank-account',
    receivables: '/wallet/receivables',
    withdrawals: '/withdrawals',
    disputes: '/disputes',
    notifications: '/notifications',
    receipts: '/receipts',
    auditEvents: '/admin/audit-events'
  });

  var RESOURCE_ALIASES = Object.freeze({
    user: 'users',
    users: 'users',
    currentUser: 'currentUser',
    me: 'currentUser',
    profile: 'profiles',
    profiles: 'profiles',
    currentProfile: 'currentProfile',
    myProfile: 'currentProfile',
    professional: 'professionals',
    professionals: 'professionals',
    service: 'services',
    services: 'services',
    order: 'orders',
    orders: 'orders',
    conversation: 'conversations',
    conversations: 'conversations',
    message: 'messages',
    messages: 'messages',
    payment: 'payments',
    payments: 'payments',
    wallet: 'walletSummary',
    walletSummary: 'walletSummary',
    walletDashboard: 'walletMonthlyDashboard',
    walletMonthlyDashboard: 'walletMonthlyDashboard',
    walletMonthlyHistory: 'walletMonthlyHistory',
    walletReceivablesSchedule: 'walletReceivablesSchedule',
    walletBankAccount: 'walletBankAccount',
    bankAccount: 'walletBankAccount',
    bankAccounts: 'walletBankAccount',
    walletTransaction: 'walletTransactions',
    walletTransactions: 'walletTransactions',
    transaction: 'walletTransactions',
    transactions: 'walletTransactions',
    receivable: 'receivables',
    receivables: 'receivables',
    withdrawal: 'withdrawals',
    withdrawals: 'withdrawals',
    dispute: 'disputes',
    disputes: 'disputes',
    notification: 'notifications',
    notifications: 'notifications',
    receipt: 'receipts',
    receipts: 'receipts',
    auditEvent: 'auditEvents',
    auditEvents: 'auditEvents'
  });

  var ACTION_ENDPOINTS = Object.freeze({
    conversations: Object.freeze({
      createForOrder: '/orders/:id/conversation',
      updateOrder: '/conversations/:id/order',
      sendMessage: '/conversations/:id/messages',
      removeMessage: '/conversations/:id/messages/remove',
      markRead: '/conversations/:id/read'
    }),
    messages: Object.freeze({
      send: '/conversations/:id/messages',
      markRead: '/messages/:id/read'
    }),
    orders: Object.freeze({
      accept: '/orders/:id/accept',
      decline: '/orders/:id/decline',
      removeFromList: '/orders/:id/remove-from-list',
      quote: '/orders/:id/quote',
      approveProposal: '/orders/:id/proposal/approve',
      charge: '/orders/:id/charge',
      start: '/orders/:id/start',
      requestCompletion: '/orders/:id/completion-request',
      complete: '/orders/:id/complete',
      updateStatus: '/orders/:id/status',
      transition: '/orders/:id/status'
    }),
    payments: Object.freeze({
      confirm: '/payments/:id/confirm',
      requestCompletion: '/payments/:id/completion-request',
      release: '/payments/:id/release'
    }),
    receivables: Object.freeze({
      release: '/wallet/receivables/:id/release'
    }),
    walletSummary: Object.freeze({
      saveBankAccount: '/wallet/bank-account'
    }),
    disputes: Object.freeze({
      respond: '/disputes/:id/respond',
      release: '/admin/disputes/:id/release',
      refund: '/admin/disputes/:id/refund'
    }),
    withdrawals: Object.freeze({
      approve: '/withdrawals/:id/approve',
      decline: '/withdrawals/:id/decline'
    }),
    notifications: Object.freeze({
      read: '/notifications/:id/read',
      dismiss: '/notifications/:id/dismiss',
      readAll: '/notifications/read-all'
    }),
    users: Object.freeze({
      updateMe: '/users/me'
    }),
    profiles: Object.freeze({
      updateMe: '/profiles/me',
      publish: '/profiles/:id/publish'
    })
  });

  function clone(value) {
    if (value == null) return value;
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (error) {
      return value;
    }
  }

  function normalizeResourceName(resourceName) {
    var name = String(resourceName || '').trim();
    return RESOURCE_ALIASES[name] || RESOURCE_ALIASES[name.charAt(0).toLowerCase() + name.slice(1)] || name;
  }

  function getEndpoint(resourceName) {
    var resource = normalizeResourceName(resourceName);
    var endpoint = RESOURCE_ENDPOINTS[resource];
    if (!endpoint) throw new Error('API resource endpoint is not mapped: ' + resourceName);
    return { resource: resource, endpoint: endpoint };
  }

  function getId(payload) {
    return encodeURIComponent(String(payload && (payload.id || payload.orderId || payload.transactionId) || '').trim());
  }

  function appendQuery(path, query) {
    var keys = Object.keys(query || {}).filter(function (key) {
      return query[key] !== undefined && query[key] !== null && query[key] !== '';
    });

    if (!keys.length) return path;

    var params = keys.map(function (key) {
      return encodeURIComponent(key) + '=' + encodeURIComponent(String(query[key]));
    }).join('&');

    return path + (path.indexOf('?') >= 0 ? '&' : '?') + params;
  }


  function normalizeBaseUrl(value) {
    return String(value || '').trim().replace(/\/$/, '');
  }

  function getRuntimeConfig() {
    return Doke.runtimeConfig && typeof Doke.runtimeConfig === 'object'
      ? Doke.runtimeConfig
      : {};
  }

  function isNetworkEnabled() {
    var config = getRuntimeConfig();
    var flags = config.flags && typeof config.flags === 'object' ? config.flags : {};
    return flags.enableNetworkRequests === true;
  }

  function getApiBaseUrl() {
    var config = getRuntimeConfig();
    return normalizeBaseUrl(config.apiBaseUrl || '');
  }

  function getSessionAccessToken() {
    var client = window.DokeSupabase && typeof window.DokeSupabase.getClient === 'function'
      ? window.DokeSupabase.getClient()
      : window.DOKE_SUPABASE_CLIENT;
    if (!client || !client.auth || typeof client.auth.getSession !== 'function') return Promise.resolve('');
    return Promise.resolve(client.auth.getSession()).then(function (result) {
      var token = String(result && result.data && result.data.session && result.data.session.access_token || '').trim();
      return token.split('.').length === 3 ? token : '';
    }).catch(function () { return ''; });
  }

  function createRequestNonce() {
    var cryptoApi = window.crypto || window.msCrypto;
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

  function isMutationMethod(method) {
    return ['POST', 'PUT', 'PATCH', 'DELETE'].indexOf(String(method || '').toUpperCase()) !== -1;
  }

  // Shown to the customer. Status and server code stay on the error object.
  function describeHttpFailure(status) {
    if (status === 401) return 'Sua sessão expirou. Entre novamente para continuar.';
    if (status === 403) return 'Sua conta não tem permissão para esta ação.';
    if (status === 409) return 'Não foi possível concluir agora. Aguarde um instante e tente novamente.';
    if (status === 429) return 'Muitas tentativas em pouco tempo. Aguarde um minuto e tente novamente.';
    if (status >= 500) return 'O serviço está temporariamente indisponível. Tente novamente em instantes.';
    return 'Não foi possível concluir a solicitação. Revise os dados e tente novamente.';
  }

  function createRuntimeApiClient() {
    // The browser serves identical GETs one at a time, so several consumers asking
    // for the same read would queue behind each other. They share one request while
    // it is in flight; any write drops the shared reads so none can return stale data.
    var inFlightReads = new Map();

    function shareRead(key, run) {
      var shared = inFlightReads.get(key);
      if (!shared) {
        shared = run();
        inFlightReads.set(key, shared);
        var release = function () { if (inFlightReads.get(key) === shared) inFlightReads.delete(key); };
        shared.then(release, release);
      }
      return shared.then(function (payload) { return clone(payload); });
    }

    function request(method, path, body) {
      var baseUrl = getApiBaseUrl();
      if (!baseUrl) return Promise.reject(new Error('API provider blocked: apiBaseUrl is not configured.'));
      if (!isNetworkEnabled()) return Promise.reject(new Error('API provider blocked: enableNetworkRequests is disabled.'));
      if (typeof window.fetch !== 'function') return Promise.reject(new Error('API provider requires window.fetch.'));

      var useStagingGateway = getRuntimeConfig().environment === 'staging' && baseUrl === '/api/staging-gateway';
      var useLocalOrderGateway = getRuntimeConfig().localOrderGateway === true && baseUrl === 'http://127.0.0.1:8788/api/staging-gateway';
      var requestUrl = (useStagingGateway || useLocalOrderGateway) ? baseUrl + '?path=' + encodeURIComponent(path) : baseUrl + path;
      var options = {
        method: method,
        credentials: useStagingGateway ? 'same-origin' : 'omit',
        headers: { Accept: 'application/json' }
      };
      var requestMeta = {};

      if (body !== undefined) {
        var requestBody = clone(body || {});
        requestMeta = requestBody && requestBody.__requestMeta && typeof requestBody.__requestMeta === 'object'
          ? requestBody.__requestMeta
          : {};
        if (requestBody && typeof requestBody === 'object') delete requestBody.__requestMeta;
        options.headers['Content-Type'] = 'application/json';
        if (requestMeta.idempotencyKey) options.headers['x-idempotency-key'] = String(requestMeta.idempotencyKey);
        if (requestMeta.requestId) options.headers['x-request-id'] = String(requestMeta.requestId);
        if (requestMeta.commandAttempt) options.headers['x-doke-command-attempt'] = String(requestMeta.commandAttempt);
        if (requestMeta.commandCreatedAt) options.headers['x-doke-command-created-at'] = String(requestMeta.commandCreatedAt);
        options.body = JSON.stringify(requestBody);
      }

      if (isMutationMethod(method)) {
        options.headers['x-doke-request-issued-at'] = new Date().toISOString();
        options.headers['x-doke-request-nonce'] = createRequestNonce();
      }

      var send = function (token) {
        if (token) options.headers.Authorization = 'Bearer ' + token;
        return Promise.resolve().then(function () { return window.fetch(requestUrl, options); }).catch(function (error) {
          if (error && (error.name === 'AbortError' || error.code && error.name !== 'TimeoutError')) throw error;
          var networkError = new Error('Não foi possível conectar. Verifique sua internet e tente novamente.');
          networkError.code = 'DOKE_API_NETWORK_ERROR';
          networkError.retryable = true;
          networkError.cause = error;
          throw networkError;
        }).then(function (response) {
          if (!response.ok) {
            return Promise.resolve().then(function () { return response.json(); }).catch(function () { return null; }).then(function (body) {
              var error = new Error(describeHttpFailure(response.status));
              error.code = 'DOKE_API_HTTP_ERROR';
              error.status = response.status;
              error.serverCode = body && body.error && typeof body.error.code === 'string' ? body.error.code : '';
              error.retryable = response.status === 409 && error.serverCode === 'DOKE_IDEMPOTENCY_IN_PROGRESS';
              throw error;
            });
          }
          return response.status === 204 ? null : response.json();
        });
      };

      return getSessionAccessToken().then(function (token) {
        if (method === 'GET') return shareRead(requestUrl + '\n' + (token || ''), function () { return send(token); });
        inFlightReads.clear();
        var settled = function () { inFlightReads.clear(); };
        var write = send(token);
        write.then(settled, settled);
        return write;
      });
    }

    return Object.freeze({
      get: function (path) { return request('GET', path); },
      post: function (path, body) { return request('POST', path, body); },
      put: function (path, body) { return request('PUT', path, body); },
      patch: function (path, body) { return request('PATCH', path, body); },
      remove: function (path) { return request('DELETE', path); }
    });
  }

  function assertClient(client) {
    if (!client || typeof client.get !== 'function' || typeof client.post !== 'function') {
      throw new Error('API repository provider requires an injected client with get() and post().');
    }
  }

  function createApiRepositoryProvider(options) {
    options = options || {};
    var client = options.client || Doke.apiClient || createRuntimeApiClient();

    function list(resourceName, query) {
      assertClient(client);
      return Promise.resolve(client.get(appendQuery(getEndpoint(resourceName).endpoint, query || {}))).then(clone);
    }

    function getById(resourceName, payload) {
      assertClient(client);
      var id = getId(payload);
      if (!id) return Promise.resolve(null);
      var path = getEndpoint(resourceName).endpoint + '/' + id;
      if (resourceName === 'orders' && payload?.includeProposalDecision === true) {
        path = appendQuery(path, { includeProposalDecision: 'true' });
      }
      if (resourceName === 'orders' && payload?.includeProposalHistory === true) {
        path = appendQuery(path, { includeProposalHistory: 'true' });
      }
      return Promise.resolve(client.get(path)).then(clone);
    }

    function create(resourceName, payload) {
      assertClient(client);
      return Promise.resolve(client.post(getEndpoint(resourceName).endpoint, clone(payload || {}))).then(clone);
    }

    function update(resourceName, payload) {
      assertClient(client);
      var id = getId(payload);
      if (!id) return Promise.reject(new Error('API update requires an id.'));
      var method = typeof client.patch === 'function' ? client.patch : client.put;
      if (typeof method !== 'function') throw new Error('API client must implement patch() or put().');
      return Promise.resolve(method.call(client, getEndpoint(resourceName).endpoint + '/' + id, clone(payload || {}))).then(clone);
    }

    function remove(resourceName, payload) {
      assertClient(client);
      var id = getId(payload);
      if (!id) return Promise.reject(new Error('API remove requires an id.'));
      var method = client.remove || client.delete;
      if (typeof method !== 'function') throw new Error('API client must implement remove() or delete().');
      return Promise.resolve(method.call(client, getEndpoint(resourceName).endpoint + '/' + id)).then(clone);
    }

    function action(resourceName, payload) {
      assertClient(client);
      var resourceInfo = getEndpoint(resourceName);
      var actionName = String(payload && payload.action || '').trim();
      var id = getId(payload);
      var actionMap = ACTION_ENDPOINTS[resourceInfo.resource] || {};
      var template = actionMap[actionName];

      if (!actionName) return Promise.reject(new Error('API action requires an action name.'));
      if (!template) return Promise.reject(new Error('API action is not mapped: ' + resourceInfo.resource + '.' + actionName));
      if (template.indexOf(':id') >= 0 && !id) return Promise.reject(new Error('API action requires an id.'));

      var path = template.replace(':id', id);
      var requestPayload = clone(payload || {});
      var command = requestPayload.command;
      var requestMeta = requestPayload.__requestMeta;
      if (resourceInfo.resource === 'conversations' && command && command.id && requestMeta &&
        command.id === requestMeta.idempotencyKey && command.action === actionName && requestMeta.commandAction === actionName) {
        // Attempt telemetry belongs in headers, not in the server's idempotent business payload.
        requestPayload = Object.assign({}, requestPayload);
        delete requestPayload.command;
      }
      return Promise.resolve(client.post(path, requestPayload)).then(clone);
    }

    function getPageData(pageName, context) {
      context = context || {};
      var page = String(pageName || '').replace(/\.html$/, '');

      if (page === 'detalhe-anuncio') {
        if (!context.serviceId) return Promise.resolve({ service: null });
        var services = Doke.services && Doke.services.services;
        if (!services || typeof services.getById !== 'function') {
          return Promise.reject(new Error('O serviço de anúncios está indisponível.'));
        }
        return Promise.resolve(services.getById(context.serviceId)).then(function (service) {
          return { service: service || null };
        });
      }

      if (page === 'pedidos') {
        return list('orders', context.filters || context).then(function (orders) { return { orders: orders }; });
      }

      if (page === 'carteira') {
        return Promise.all([
          list('walletSummary', context),
          list('walletTransactions', context),
          list('walletReceivablesSchedule', context),
          list('withdrawals', context)
        ]).then(function (values) {
          return { wallet: values[0], transactions: values[1], receivablesSchedule: values[2], withdrawals: values[3] };
        });
      }

      if (page === 'mensagens') {
        return list('conversations', context).then(function (conversations) { return { conversations: conversations }; });
      }

      if (page === 'notificacoes') {
        return list('notifications', context).then(function (notifications) { return { notifications: notifications }; });
      }

      return Promise.resolve({});
    }

    return Object.freeze({
      name: 'api',
      list: list,
      getById: getById,
      create: create,
      update: update,
      remove: remove,
      action: action,
      getPageData: getPageData
    });
  }

  Doke.createApiRepositoryProvider = createApiRepositoryProvider;
  Doke.apiRepositoryProviderContract = Object.freeze({
    resources: RESOURCE_ENDPOINTS,
    actions: ACTION_ENDPOINTS
  });

  if (Doke.repositoryBoundary && typeof Doke.repositoryBoundary.registerProvider === 'function') {
    Doke.repositoryBoundary.registerProvider('api', createApiRepositoryProvider());
  }
})();
