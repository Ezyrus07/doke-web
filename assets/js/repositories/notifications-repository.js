/* Doke Notifications Repository
   Responsibility: local/mock persistence boundary for notification entities.
   Backend migration rule: pages/services must call this repository instead of localStorage directly. */
(function () {
  'use strict';

  var root = window;
  var Doke = root.Doke || (root.Doke = {});
  var repositories = Doke.repositories || (Doke.repositories = {});

  var STORAGE_KEY = 'doke.notifications.local.v1';
  var LEGACY_STORAGE_KEY = 'doke.notifications';
  var FALLBACK_URL = 'assets/data/mock-notifications.json';
  var MOCK_CLEANUP_KEY = 'doke.notifications.mock-cleanup.v1';
  var MOCK_NOTIFICATION_IDS = Object.freeze(['not_001', 'not_002']);
  var cache = null;
  var PROVIDER_ATTRIBUTE = 'data-doke-notifications-provider';
  var REMOTE_TABLE = 'notifications';
  var REMOTE_CREATE_RPC = 'create_transaction_notification';
  var REMOTE_UPDATE_RPC = 'update_own_notification_state';
  var supabaseClient = null;
  var lastRemoteError = null;
  var realtimeChannel = null;
  var realtimeUserId = '';
  var remoteRefreshTimer = null;
  var remoteRefreshInFlight = null;
  var remoteListInFlight = null;
  var accountRevision = 0;
  var observedAccount = null;
  var pendingSyncInFlight = null;
  var REMOTE_REFRESH_INTERVAL_MS = 8000;
  // A pending item whose reference the database does not know is retried with a
  // cooldown and dropped after the third refusal. Both counters live on the
  // stored item, so reloading the page does not restart them.
  var PENDING_REFERENCE_RETRY_MS = 5 * 60 * 1000;
  var PENDING_REFERENCE_MAX_MISSES = 3;
  var REFERENCE_RESOLVED = Object.freeze({ referenceMisses: 0, referenceRetryAfter: 0 });

  function canRetryPending(item) {
    return !(Number(item.referenceRetryAfter || 0) > Date.now());
  }

  // Only the database refusal counts. A bare 404 (missing function, proxy)
  // must never discard pending data.
  function isUnknownReference(error) {
    var context = error && error.context;
    var status = Number(error && error.status || context && context.status);
    if (status !== 404 || !context || typeof context.json !== 'function') return Promise.resolve(false);
    var body = typeof context.clone === 'function' ? context.clone() : context;
    return Promise.resolve(body.json()).then(function (payload) {
      return /^DOKE_NOTIFICATION(_[A-Z]+)?_NOT_FOUND$/.test(String(payload && payload.error || ''));
    }).catch(function () { return false; });
  }

  // Resolves true when the pending item was given up and removed.
  function recordUnknownReference(item, error) {
    return isUnknownReference(error).then(function (unknown) {
      if (!unknown) return false;
      var id = String(item.id);
      var local = readLocal();
      var stored = local.find(function (entry) { return String(entry.id) === id; });
      if (!stored) return false;
      var misses = Number(stored.referenceMisses || 0) + 1;
      if (misses >= PENDING_REFERENCE_MAX_MISSES) {
        writeLocal(local.filter(function (entry) { return String(entry.id) !== id; }));
        dispatchPresentationSnapshot(listLocal({ dismissed: false }));
        return true;
      }
      writeLocal(local.map(function (entry) {
        return String(entry.id) !== id ? entry : Object.assign({}, entry, {
          referenceMisses: misses,
          referenceRetryAfter: Date.now() + PENDING_REFERENCE_RETRY_MS
        });
      }));
      return false;
    });
  }

  function clone(value) {
    if (value == null) return value;
    try { return JSON.parse(JSON.stringify(value)); } catch (error) { return value; }
  }

  function normalizeText(value) {
    return String(value || '').trim();
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function normalizeBoolean(value) {
    return value === true || value === 'true' || value === '1' || value === 'on';
  }

  function isStaticDemoEnabled() {
    var config = root.DOKE_RUNTIME_CONFIG && typeof root.DOKE_RUNTIME_CONFIG === 'object'
      ? root.DOKE_RUNTIME_CONFIG
      : {};
    var configured = config.notificationsDemoData;
    if (configured === undefined && config.flags) configured = config.flags.notificationsDemoData;

    try {
      var params = new URLSearchParams(root.location.search || '');
      if (params.has('dokeNotificationsDemo')) configured = params.get('dokeNotificationsDemo');
    } catch (error) {
      // Ignore malformed URLs and keep the secure default: demo data disabled.
    }

    if (configured === undefined) {
      try { configured = root.localStorage.getItem('doke.notifications.demoData'); }
      catch (error) { configured = false; }
    }

    return normalizeBoolean(configured);
  }

  function isLegacyStaticMock(item) {
    if (!item || typeof item !== 'object') return false;
    var id = normalizeText(item.id);
    if (MOCK_NOTIFICATION_IDS.indexOf(id) !== -1) return true;

    var title = normalizeText(item.title);
    var body = normalizeText(item.body || item.message || item.description);
    return (title === 'Novo orçamento recebido' && body === 'Marcos enviou um orçamento para sua pintura residencial.')
      || (title === 'Nova mensagem' && body === 'Ana respondeu sobre o serviço elétrico.');
  }

  function removeLegacyStaticMocks(items) {
    return (Array.isArray(items) ? items : []).filter(function (item) {
      return !isLegacyStaticMock(item);
    });
  }

  function cleanupLegacyStaticMocks() {
    var alreadyCleaned = false;
    try { alreadyCleaned = root.localStorage.getItem(MOCK_CLEANUP_KEY) === 'done'; }
    catch (error) { alreadyCleaned = false; }
    if (alreadyCleaned) return;

    var localItems = removeLegacyStaticMocks(safeRead(STORAGE_KEY));
    var legacyItems = removeLegacyStaticMocks(safeRead(LEGACY_STORAGE_KEY));
    safeWrite(STORAGE_KEY, localItems);
    safeWrite(LEGACY_STORAGE_KEY, legacyItems);
    try { root.localStorage.setItem(MOCK_CLEANUP_KEY, 'done'); }
    catch (error) { /* localStorage may be unavailable. */ }
  }

  function createNotificationId() {
    return 'notif_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function safeRead(key) {
    try {
      var raw = root.localStorage.getItem(key);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }

  function safeWrite(key, items) {
    try {
      root.localStorage.setItem(key, JSON.stringify(Array.isArray(items) ? items : []));
    } catch (error) {
      // localStorage may be unavailable in restricted contexts.
    }
  }

  function getSessionUser() {
    if (Doke.session && typeof Doke.session.getCurrentUser === 'function') {
      var user = Doke.session.getCurrentUser();
      if (user) return user;
    }

    try {
      var raw = root.localStorage.getItem('doke.auth.session.v1');
      var session = raw ? JSON.parse(raw) : null;
      return session && session.user ? session.user : null;
    } catch (error) {
      return null;
    }
  }

  function getIdentityKeysFromUser(user) {
    var profile = user && user.profile || {};
    var profiles = user && Array.isArray(user.profiles) ? user.profiles : [];
    var values = [
      user && user.id,
      user && user.userId,
      user && user.accountId,
      user && user.email,
      profile && profile.id,
      profile && profile.userId,
      profile && profile.accountId,
      profile && profile.email
    ];
    profiles.forEach(function (item) {
      values.push(item && item.id, item && item.userId, item && item.accountId, item && item.email);
    });
    return Array.from(new Set(values.map(function (value) {
      return normalizeText(value).toLowerCase();
    }).filter(Boolean)));
  }

  var EVENT_CONTRACT = 'notification-event-v1';
var LEGACY_CATEGORY_BY_EVENT_CATEGORY = Object.freeze({
  MESSAGES: 'messages',
  ORDERS: 'orders',
  PROPOSALS: 'proposals',
  PAYMENTS: 'payments',
  DISPUTES: 'disputes',
  ACCOUNT: 'account',
  SECURITY: 'security',
  COMMUNITIES: 'communities',
  SOCIAL: 'social',
  PRODUCT: 'product',
  UNKNOWN_OPERATIONAL: 'unknown_operational'
});

function getEventContract() {
  var contract = Doke.notificationEvent;
  return contract
    && contract.contract === EVENT_CONTRACT
    && typeof contract.normalize === 'function'
    ? contract
    : null;
}

function inferSourceAuthority(raw, options) {
  raw = raw || {};
  options = options || {};
  var explicit = normalizeText(options.sourceAuthority || raw.sourceAuthority || raw.source_authority || '').toUpperCase();
  if (explicit) return explicit;
  if (raw.remoteId || raw.syncStatus === 'synced') return 'CANONICAL_REMOTE';
  if (raw.demo === true || raw.isDemo === true) return 'DEMO';
  return 'CANONICAL_LOCAL';
}

function fallbackEventEnvelope(raw, sourceAuthority) {
  raw = raw || {};
  var eventId = normalizeText(raw.eventId || raw.event_id || '');
  var explicitDedupe = normalizeText(raw.dedupeKey || raw.eventKey || raw.event_key || '');
  var dedupeKey = eventId || explicitDedupe;
  return Object.freeze({
    contract: EVENT_CONTRACT,
    eventId: eventId,
    eventType: normalizeText(raw.eventType || raw.type || '').toLowerCase(),
    eventVersion: Math.max(1, Number(raw.eventVersion || raw.event_version || 1) || 1),
    sourceDomain: 'UNKNOWN_OPERATIONAL',
    sourceAuthority: sourceAuthority,
    dedupeKey: dedupeKey,
    aggregationKey: normalizeText(raw.aggregationKey || raw.aggregation_key || ''),
    category: 'UNKNOWN_OPERATIONAL',
    priority: 'NORMAL',
    attentionState: raw.actionRequired === true ? 'ACTION_REQUIRED' : 'INFORMATIONAL',
    actionRequired: raw.actionRequired === true,
    privacyLevel: 'PRIVATE_AUTHENTICATED',
    channelPolicy: Object.freeze({
      inbox: 'required',
      toast: 'silent',
      browser: 'generic_only',
      sound: 'forbidden',
      digest: 'forbidden'
    }),
    accepted: false,
    rejectionReason: 'notification-event-authority-unavailable',
    identitySource: eventId ? 'eventId' : explicitDedupe ? 'explicit-dedupe' : 'missing',
    criticalOperational: false
  });
}

function normalizeEventEnvelope(raw, options) {
  raw = raw || {};
  var sourceAuthority = inferSourceAuthority(raw, options);
  var contract = getEventContract();
  if (!contract) return fallbackEventEnvelope(raw, sourceAuthority);
  return contract.normalize(Object.assign({}, raw, {
    eventType: raw.eventType || raw.type || '',
    category: raw.eventCategory || raw.canonicalCategory || '',
    sourceAuthority: sourceAuthority
  }));
}

function getLegacyCategory(raw, event) {
  var explicit = normalizeText(raw && raw.category || '').toLowerCase();
  if (explicit) return explicit;
  return LEGACY_CATEGORY_BY_EVENT_CATEGORY[event && event.category] || 'unknown_operational';
}

function getActionLabel(type) {
  var contract = getEventContract();
  var category = contract && typeof contract.inferCategory === 'function'
    ? contract.inferCategory(type)
    : '';
  return category === 'MESSAGES' ? 'Abrir conversa' : 'Abrir';
}

function getTargetUrl(raw) {
  if (raw.targetUrl) return raw.targetUrl;
  if (raw.conversationId) return 'mensagens.html?conversation=' + encodeURIComponent(raw.conversationId);
  if (raw.orderId) return 'pedidos.html?orderId=' + encodeURIComponent(raw.orderId);
  return 'notificacoes.html';
}

function normalizeNotification(raw, options) {
  raw = raw || {};
  var type = normalizeText(raw.type || raw.eventType || 'system');
  var event = normalizeEventEnvelope(raw, options);
  var createdAt = raw.createdAt || raw.creatédAt || nowIso();
  var title = normalizeText(raw.title || 'Nova notificação');
  var body = normalizeText(raw.body || raw.message || raw.description || '');
  var read = raw.read === true;
  var dismissed = raw.dismissed === true;

  return Object.assign({}, raw, {
    id: normalizeText(raw.id) || createNotificationId(),
    type: type,
    category: getLegacyCategory(raw, event),
    userId: normalizeText(raw.userId || raw.recipientId || ''),
    recipientAccountKey: normalizeText(raw.recipientAccountKey || raw.accountKey || raw.userAccountKey || ''),
    eventId: event.eventId,
    eventType: event.eventType,
    eventVersion: event.eventVersion,
    sourceDomain: event.sourceDomain,
    sourceAuthority: event.sourceAuthority,
    dedupeKey: event.dedupeKey,
    eventKey: event.dedupeKey,
    aggregationKey: event.aggregationKey,
    eventCategory: event.category,
    priority: event.priority,
    attentionState: event.attentionState,
    actionRequired: event.actionRequired,
    privacyLevel: event.privacyLevel,
    channelPolicy: clone(event.channelPolicy),
    eventAccepted: event.accepted,
    eventRejectionReason: event.rejectionReason,
    eventIdentitySource: event.identitySource,
    criticalOperational: event.criticalOperational,
    messageId: normalizeText(raw.messageId || ''),
    actorId: normalizeText(raw.actorId || ''),
    actorName: normalizeText(raw.actorName || ''),
    orderId: normalizeText(raw.orderId || ''),
    conversationId: normalizeText(raw.conversationId || ''),
    serviceId: normalizeText(raw.serviceId || ''),
    title: title,
    body: body,
    targetUrl: getTargetUrl(raw),
    actionLabel: normalizeText(raw.actionLabel || raw.action || getActionLabel(type)),
    read: read,
    dismissed: dismissed,
    createdAt: createdAt,
    creatédAt: raw.creatédAt || createdAt,
    updatedAt: raw.updatedAt || createdAt,
    stateSyncStatus: normalizeText(raw.stateSyncStatus || 'synced').toLowerCase(),
    pendingStatePatch: raw.pendingStatePatch && typeof raw.pendingStatePatch === 'object' ? clone(raw.pendingStatePatch) : null,
    stateSyncError: normalizeText(raw.stateSyncError || '')
  });
}

function normalizeDemoItems(items) {
  return (Array.isArray(items) ? items : []).map(function (item) {
    return normalizeNotification(item, { sourceAuthority: 'DEMO' });
  });
}

  function repositoryIdentityKey(item) {
    if (!item) return '';
    return normalizeText(item.eventId)
      || normalizeText(item.dedupeKey)
      || normalizeText(item.eventKey)
      || normalizeText(item.id);
  }

  function pendingStateSatisfied(existing, incoming) {
    var patch = existing && existing.pendingStatePatch;
    if (!patch || typeof patch !== 'object') return true;
    if (Object.prototype.hasOwnProperty.call(patch, 'read') && incoming.read !== (patch.read === true)) return false;
    if (Object.prototype.hasOwnProperty.call(patch, 'dismissed') && incoming.dismissed !== (patch.dismissed === true)) return false;
    return true;
  }

  function mergeNotificationState(existing, incoming) {
    if (!existing) return incoming;
    var merged = Object.assign({}, existing, incoming, { id: existing.id || incoming.id });
    if (existing.stateSyncStatus !== 'pending' || incoming.stateSyncStatus !== 'synced') return merged;

    if (pendingStateSatisfied(existing, incoming)) {
      merged.stateSyncStatus = 'synced';
      merged.pendingStatePatch = null;
      merged.stateSyncError = '';
      return merged;
    }

    var patch = existing.pendingStatePatch || {};
    if (Object.prototype.hasOwnProperty.call(patch, 'read')) merged.read = patch.read === true;
    if (Object.prototype.hasOwnProperty.call(patch, 'dismissed')) merged.dismissed = patch.dismissed === true;
    merged.stateSyncStatus = 'pending';
    merged.pendingStatePatch = clone(patch);
    merged.stateSyncError = existing.stateSyncError;
    return merged;
  }

  function mergeById() {
    var map = Object.create(null);
    var identityMap = Object.create(null);
    Array.prototype.slice.call(arguments).forEach(function (items) {
      (items || []).forEach(function (item) {
        var normalized = normalizeNotification(item);
        if (!normalized.id) return;
        var identity = repositoryIdentityKey(normalized);
        var existingId = identity && identityMap[identity];
        if (!existingId && map[normalized.id]) existingId = normalized.id;
        var key = existingId || normalized.id;
        map[key] = normalizeNotification(mergeNotificationState(map[key], Object.assign({}, normalized, { id: key })));
        if (identity) identityMap[identity] = key;
      });
    });
    return Object.keys(map)
      .map(function (id) { return map[id]; })
      .sort(function (a, b) { return new Date(b.createdAt || 0) - new Date(a.createdAt || 0); });
  }

  function readLocal() {
    cleanupLegacyStaticMocks();
    return mergeById(
      removeLegacyStaticMocks(safeRead(STORAGE_KEY)),
      removeLegacyStaticMocks(safeRead(LEGACY_STORAGE_KEY))
    );
  }

  function writeLocal(items) {
    var normalized = mergeById(Array.isArray(items) ? items : []);
    safeWrite(STORAGE_KEY, normalized);
    safeWrite(LEGACY_STORAGE_KEY, normalized);
    cache = null;
    return clone(normalized);
  }


  function isUuid(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(normalizeText(value));
  }

  function setProviderState(provider) {
    try { document.documentElement.setAttribute(PROVIDER_ATTRIBUTE, provider); }
    catch (error) { /* Non-browser contract tests may not expose documentElement. */ }
  }

  function warnRemote(error, context) {
    lastRemoteError = error || new Error('Falha desconhecida nas notificações remotas.');
    setProviderState('local-fallback');
    if (root.console && typeof root.console.warn === 'function') {
      root.console.warn('[Doke notifications repository] Supabase indisponível em ' + context + '. Usando fallback local.', error);
    }
  }

  function getSupabaseClient() {
    if (supabaseClient) return supabaseClient;

    var config = root.DOKE_SUPABASE_CONFIG || {};
    var sdk = root.supabase;
    if (!config.enabled || config.notificationsEnabled === false || !config.url || !config.anonKey || !sdk || typeof sdk.createClient !== 'function') {
      setProviderState('local');
      return null;
    }

    try {
      supabaseClient = root.DokeSupabase && typeof root.DokeSupabase.getClient === 'function'
        ? root.DokeSupabase.getClient()
        : sdk.createClient(config.url, config.anonKey);
      setProviderState(supabaseClient ? 'supabase' : 'local');
    } catch (error) {
      warnRemote(error, 'bootstrap');
      supabaseClient = null;
    }
    return supabaseClient;
  }

  function getCurrentSupabaseUser(client) {
    if (!client || !client.auth || typeof client.auth.getSession !== 'function') return Promise.resolve(null);
    return Promise.resolve(client.auth.getSession()).then(function (result) {
      return result && result.data && result.data.session && result.data.session.user || null;
    });
  }

  function sanitizeRemoteData(notification) {
    var metadata = clone(normalizeNotification(notification));
    delete metadata.remoteId;
    delete metadata.syncError;
    delete metadata.syncStatus;
    delete metadata.stateSyncStatus;
    delete metadata.pendingStatePatch;
    delete metadata.stateSyncError;
    return metadata;
  }

  function mapRemoteRow(row) {
    row = row || {};
    var metadata = row.data && typeof row.data === 'object' ? clone(row.data) : {};
    return normalizeNotification(Object.assign({}, metadata, {
      id: row.external_id || metadata.id || row.id,
      remoteId: row.id,
      userId: row.user_id || metadata.userId || '',
      actorId: row.actor_id || metadata.actorId || '',
      type: row.type || metadata.type || 'system',
      category: row.category || metadata.category || '',
      eventKey: row.event_key || metadata.eventKey || '',
      title: row.title || metadata.title || 'Nova notificação',
      body: row.body || metadata.body || '',
      targetUrl: row.target_url || metadata.targetUrl || 'notificacoes.html',
      actionLabel: row.action_label || metadata.actionLabel || getActionLabel(row.type),
      orderId: metadata.orderId || '',
      conversationId: metadata.conversationId || '',
      serviceId: metadata.serviceId || '',
      read: Boolean(row.read_at),
      dismissed: Boolean(row.dismissed_at),
      createdAt: row.created_at || metadata.createdAt || nowIso(),
      updatedAt: row.updated_at || row.created_at || metadata.updatedAt || nowIso(),
      syncStatus: 'synced',
      syncError: '',
      stateSyncStatus: 'synced',
      pendingStatePatch: null,
      stateSyncError: ''
    }), { sourceAuthority: 'CANONICAL_REMOTE' });
  }

  function saveLocal(notification, syncStatus) {
    var normalized = normalizeNotification(Object.assign({}, notification, {
      syncStatus: syncStatus || notification && notification.syncStatus || 'local'
    }));
    var identity = repositoryIdentityKey(normalized);
    var local = mergeById(readLocal(), [normalized]);
    writeLocal(local);
    var saved = local.find(function (item) {
      return repositoryIdentityKey(item) === identity || String(item.id) === String(normalized.id);
    }) || normalized;
    return clone(saved);
  }

  function dispatchPresentationSnapshot(items, source, metadata) {
    var user = getSessionUser();
    var scoped = (Array.isArray(items) ? items : []).filter(function (item) {
      return item && item.dismissed !== true && matchesCurrentUser(item, user);
    });
    dispatchSynced(scoped, source || 'repository', metadata || {});
  }

  function dispatchCreated(notification, source) {
    try {
      document.dispatchEvent(new CustomEvent('doke:notification-created', {
        detail: { notification: clone(notification), source: source || 'local' }
      }));
    } catch (error) { /* Event delivery is best-effort outside the browser. */ }

    if (source === 'realtime' && root.DokeInAppNotifications && typeof root.DokeInAppNotifications.publish === 'function') {
      root.DokeInAppNotifications.publish(clone(notification));
    }
  }

  function dispatchUpdated(notification, source) {
    try {
      document.dispatchEvent(new CustomEvent('doke:notification-updated', {
        detail: { notification: clone(notification), source: source || 'local' }
      }));
    } catch (error) { /* Event delivery is best-effort outside the browser. */ }
  }

  function dispatchSynced(items, source, metadata) {
    metadata = metadata && typeof metadata === 'object' ? metadata : {};
    var user = getSessionUser() || {};
    try {
      document.dispatchEvent(new CustomEvent('doke:notifications-synced', {
        detail: {
          items: clone(items || []),
          source: source || 'remote',
          accountId: normalizeText(user.id || user.userId || user.uid || ''),
          freshness: normalizeText(metadata.freshness || 'UNKNOWN').toUpperCase(),
          sourceAuthority: normalizeText(metadata.sourceAuthority || 'DERIVED_PRESENTATION').toUpperCase(),
          completeSnapshot: metadata.completeSnapshot !== false
        }
      }));
    } catch (error) { /* Event delivery is best-effort outside the browser. */ }
  }

  function stopRealtime() {
    var client = supabaseClient;
    if (realtimeChannel && client && typeof client.removeChannel === 'function') {
      try { client.removeChannel(realtimeChannel); } catch (error) { /* Ignore teardown failures. */ }
    }
    realtimeChannel = null;
    realtimeUserId = '';
  }

  function handleRealtimePayload(payload) {
    var row = payload && (payload.new || payload.record);
    if (!row) return;
    var notification = mapRemoteRow(row);
    saveLocal(notification, 'synced');
    cache = null;
    var eventType = normalizeText(payload && payload.eventType || '').toUpperCase();
    if (eventType === 'INSERT') dispatchCreated(notification, 'realtime');
    else dispatchUpdated(notification, 'realtime');
    dispatchPresentationSnapshot(listLocal({ dismissed: false }), 'realtime', {
      freshness: 'FRESH', sourceAuthority: 'DERIVED_PRESENTATION', completeSnapshot: true
    });
  }

  function startRealtime(userId) {
    var client = getSupabaseClient();
    var normalizedUserId = normalizeText(userId);
    if (!client || !isUuid(normalizedUserId) || typeof client.channel !== 'function') return null;
    if (realtimeChannel && realtimeUserId === normalizedUserId) return realtimeChannel;

    stopRealtime();
    try {
      realtimeChannel = client
        .channel('doke-notifications-' + normalizedUserId)
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: REMOTE_TABLE,
          filter: 'user_id=eq.' + normalizedUserId
        }, handleRealtimePayload)
        .subscribe(function (status) {
          if (status === 'SUBSCRIBED') setProviderState('supabase');
        });
      realtimeUserId = normalizedUserId;
    } catch (error) {
      warnRemote(error, 'realtime');
      realtimeChannel = null;
      realtimeUserId = '';
    }
    return realtimeChannel;
  }

  function fetchRemoteNotifications(requireConfirmedList) {
    var client = getSupabaseClient();
    if (!client) return Promise.reject(new Error('Não foi possível concluir agora. Recarregue a página e tente de novo.'));

    return getCurrentSupabaseUser(client).then(function (user) {
      if (!user || !isUuid(user.id)) {
        if (requireConfirmedList) throw new Error('Usuário remoto de notificações indisponível.');
        return [];
      }
      startRealtime(user.id);
      return client.from(REMOTE_TABLE).select('*').order('created_at', { ascending: false }).then(function (result) {
        if (result.error) throw result.error;
        setProviderState('supabase');
        return (result.data || []).map(mapRemoteRow);
      });
    });
  }

  function saveRemote(notification) {
    var client = getSupabaseClient();
    if (!client) return Promise.reject(new Error('Não foi possível concluir agora. Recarregue a página e tente de novo.'));

    return getCurrentSupabaseUser(client).then(function (user) {
      if (!user || !isUuid(user.id)) throw new Error('Sua sessão não foi confirmada. Entre na conta novamente.');
      var normalized = normalizeNotification(notification);
      if (!isUuid(normalized.userId)) throw new Error('Não foi possível concluir agora. Recarregue a página e tente de novo.');

      var params = {
        p_external_id: normalized.id,
        p_recipient_id: normalized.userId,
        p_type: normalized.type || 'system',
        p_category: normalized.category || 'unknown_operational',
        p_title: normalized.title || 'Nova notificação',
        p_body: normalized.body || '',
        p_event_key: normalized.eventKey || null,
        p_target_url: normalized.targetUrl || 'notificacoes.html',
        p_action_label: normalized.actionLabel || getActionLabel(normalized.type),
        p_order_external_id: normalized.orderId || null,
        p_conversation_external_id: normalized.conversationId || null,
        p_service_external_id: normalized.serviceId || null,
        p_data: sanitizeRemoteData(normalized)
      };

      return root.DokeSupabase.invokeSelfService(REMOTE_CREATE_RPC, params).then(function (data) {
        var row = Array.isArray(data) ? data[0] : data;
        if (!row) throw new Error('Não foi possível concluir agora. Recarregue a página e tente de novo.');
        setProviderState('supabase');
        return mapRemoteRow(row);
      });
    });
  }

  function updateRemote(id, patch) {
    var client = getSupabaseClient();
    if (!client) return Promise.resolve(null);
    var notificationId = normalizeText(id);
    if (!notificationId) return Promise.resolve(null);

    return getCurrentSupabaseUser(client).then(function (user) {
      if (!user || !isUuid(user.id)) return null;
      var payload = { updated_at: nowIso() };
      if (patch && patch.read === true) payload.read_at = nowIso();
      if (patch && patch.read === false) payload.read_at = null;
      if (patch && patch.dismissed === true) {
        payload.dismissed_at = nowIso();
        payload.read_at = payload.read_at || nowIso();
      }
      if (patch && patch.dismissed === false) payload.dismissed_at = null;

      return root.DokeSupabase.invokeSelfService(REMOTE_UPDATE_RPC, {
        p_notification_ref: notificationId,
        p_mark_read: patch && patch.read === true ? true : (patch && patch.read === false ? false : null),
        p_dismiss: patch && patch.dismissed === true ? true : (patch && patch.dismissed === false ? false : null)
      }).then(function (data) {
        var row = Array.isArray(data) ? data[0] : data;
        return row ? mapRemoteRow(row) : null;
      });
    });
  }

  function synchronizePending(items) {
    var client = getSupabaseClient();
    if (!client) return Promise.resolve(items || []);
    var account = normalizeText((getSessionUser() || {}).id);
    var revision = accountRevision;
    function stillCurrent() { return revision === accountRevision && account === normalizeText((getSessionUser() || {}).id); }

    return getCurrentSupabaseUser(client).then(function (user) {
      if (!stillCurrent() || !user || !isUuid(user.id) || (account && account !== String(user.id))) return items || [];
      var pendingCreates = (items || []).filter(function (item) {
        if (!item || !item.id || item.syncStatus === 'synced' || !isUuid(item.userId)) return false;
        return (!item.actorId || String(item.actorId) === String(user.id)) && canRetryPending(item);
      });

      return pendingCreates.reduce(function (chain, item) {
        return chain.then(function () {
          if (!stillCurrent()) return;
          return saveRemote(item).then(function (synced) {
            if (!stillCurrent()) return;
            saveLocal(Object.assign({}, synced, REFERENCE_RESOLVED, {
              stateSyncStatus: 'synced', pendingStatePatch: null, stateSyncError: ''
            }), 'synced');
          }).catch(function (error) {
            if (!stillCurrent()) return;
            warnRemote(error, 'sincronização pendente');
            saveLocal(Object.assign({}, item, { syncStatus: 'pending', syncError: normalizeText(error && error.message) }), 'pending');
            return recordUnknownReference(item, error);
          });
        });
      }, Promise.resolve()).then(function () {
        if (!stillCurrent()) return;
        var refreshed = readLocal();
        var pendingState = refreshed.filter(function (item) {
          return item && item.id && item.stateSyncStatus === 'pending'
            && String(item.userId) === String(user.id)
            && item.pendingStatePatch && typeof item.pendingStatePatch === 'object'
            && canRetryPending(item);
        });
        return pendingState.reduce(function (chain, item) {
          return chain.then(function () {
            if (!stillCurrent()) return;
            return updateRemote(item.id, item.pendingStatePatch).then(function (remoteChanged) {
              if (!stillCurrent()) return;
              if (!remoteChanged) throw new Error('Estado remoto da notificação não confirmado.');
              saveLocal(Object.assign({}, remoteChanged, REFERENCE_RESOLVED, {
                stateSyncStatus: 'synced', pendingStatePatch: null, stateSyncError: ''
              }), 'synced');
            }).catch(function (error) {
              if (!stillCurrent()) return;
              warnRemote(error, 'sincronização de estado pendente');
              saveLocal(Object.assign({}, item, {
                stateSyncStatus: 'pending',
                stateSyncError: normalizeText(error && error.message)
              }), item.syncStatus || 'synced');
              return recordUnknownReference(item, error);
            });
          });
        }, Promise.resolve());
      }).then(function () { return stillCurrent() ? readLocal() : []; });
    });
  }

  function schedulePendingSync(items, account, revision) {
    if (!account || pendingSyncInFlight) return;
    if (!(items || []).some(function (item) { return item && (item.syncStatus === "pending" || item.stateSyncStatus === "pending"); })) return;
    var entry = { account: account, revision: revision };
    pendingSyncInFlight = entry;
    entry.promise = synchronizePending(items).then(function (result) {
      if (revision !== accountRevision || account !== normalizeText((getSessionUser() || {}).id)) return;
      cache = null;
      return result;
    }).catch(function (error) {
      if (revision === accountRevision && account === normalizeText((getSessionUser() || {}).id)) warnRemote(error, "sincronizacao em segundo plano");
    }).finally(function () { if (pendingSyncInFlight === entry) pendingSyncInFlight = null; });
  }

  function loadBase(options) {
    options = options || {};
    if (!isStaticDemoEnabled()) return Promise.resolve([]);

    if (Doke.mockData && typeof Doke.mockData.load === 'function') {
      return Doke.mockData.load('notifications', options).then(normalizeDemoItems);
    }

    return fetch(FALLBACK_URL, { cache: 'no-cache', credentials: 'same-origin' })
      .then(function (response) {
        if (!response.ok) throw new Error('Não foi possível carregar agora. Recarregue a página e tente de novo.');
        return response.json().then(normalizeDemoItems);
      });
  }

  function load(options) {
    options = options || {};
    if (cache && !options.fresh && !options.requireConfirmedList) return Promise.resolve(clone(cache));

    var client = getSupabaseClient();
    var config = root.DOKE_SUPABASE_CONFIG || {};
    if (options.requireConfirmedList && config.enabled && config.notificationsEnabled !== false && !client) {
      return Promise.reject(new Error('Provedor de notificações indisponível.'));
    }
    var local = readLocal();
    var baseTask = loadBase(options).catch(function (error) {
      if (options.requireConfirmedList && !getSupabaseClient()) throw error;
      return [];
    });
    if (!getSupabaseClient()) {
      return baseTask.then(function (base) {
        cache = mergeById(Array.isArray(base) ? base : [], local);
        dispatchPresentationSnapshot(cache, 'local-list', {
          freshness: 'FRESH', sourceAuthority: 'CANONICAL_LOCAL', completeSnapshot: true
        });
        return clone(cache);
      });
    }

    // Share the confirmed remote read across inbox, badge and bootstrap.
    // Demo and unknown-account reads retain their independent semantics.
    var account = normalizeText((getSessionUser() || {}).id);
    if (observedAccount === null) observedAccount = account;
    var revision = accountRevision;
    var share = Boolean(account) && !isStaticDemoEnabled();
    function assertCurrentAccount() {
      if (revision !== accountRevision || account !== normalizeText((getSessionUser() || {}).id)) {
        var error = new Error('Notification account changed during refresh.');
        error.code = 'NOTIFICATION_ACCOUNT_CHANGED';
        throw error;
      }
    }
    var task = share && remoteListInFlight && remoteListInFlight.account === account && remoteListInFlight.revision === revision
      ? remoteListInFlight.promise : null;
    if (!task) {
      task = Promise.all([baseTask, fetchRemoteNotifications(share || options.requireConfirmedList)]).then(function (results) {
        assertCurrentAccount();
        var base = Array.isArray(results[0]) ? results[0] : [];
        var remote = Array.isArray(results[1]) ? results[1] : [];
        // Persist the entire confirmed list once, preserving pending local state.
        if (remote.length) writeLocal(mergeById(readLocal(), remote));
        cache = mergeById(base, readLocal(), remote);
        dispatchPresentationSnapshot(cache, 'remote-list', {
          freshness: 'FRESH', sourceAuthority: 'DERIVED_PRESENTATION', completeSnapshot: true
        });
        var confirmed = clone(cache);
        schedulePendingSync(confirmed, account, revision);
        return confirmed;
      });
      if (share) {
        var entry = { account: account, revision: revision, promise: task };
        remoteListInFlight = entry;
        task.then(function () { if (remoteListInFlight === entry) remoteListInFlight = null; },
          function () { if (remoteListInFlight === entry) remoteListInFlight = null; });
      }
    }
    return task.then(clone).catch(function (error) {
      assertCurrentAccount();
      warnRemote(error, 'leitura');
      if (options.requireConfirmedList) throw error;
      return baseTask.then(function (base) {
        cache = mergeById(Array.isArray(base) ? base : [], readLocal());
        dispatchPresentationSnapshot(cache, 'local-fallback', {
          freshness: 'DEGRADED', sourceAuthority: 'DERIVED_PRESENTATION', completeSnapshot: true
        });
        return clone(cache);
      });
    });
  }

  function isDemoProfessional(user) {
    return Boolean(user && user.role === 'professional' && String(user.id) === 'user_profissional_demo');
  }

  function isDemoProfessionalFacingNotification(notification) {
    var category = String(notification.category || '').toLowerCase();
    var type = String(notification.type || '').toLowerCase();
    var title = String(notification.title || '').toLowerCase();
    var body = String(notification.body || '').toLowerCase();

    if (category !== 'orders') return false;
    if (type === 'order_created') return true;
    if (type === 'order_reviewed') return true;

    // Backward-compatible mock rule for older local notifications addressed to
    // provider/card IDs instead of the demo professional login. Keep this narrow:
    // accepted/refused/proposal events remain client-facing, while payment confirmation
    // starts the professional's operational work queue.
    return type === 'order_status_changed'
      && (title.indexOf('pagamento confirmado') !== -1
        || title.indexOf('atendimento em andamento') !== -1
        || title.indexOf('pedido concluído') !== -1
        || body.indexOf('atendimento foi liberado') !== -1
        || body.indexOf('pagou a proposta') !== -1
        || body.indexOf('confirmou a proposta') !== -1);
  }

  function matchesCurrentUser(notification, user) {
    if (!user || !user.id) return true;
    var userKeys = getIdentityKeysFromUser(user);
    var notificationKeys = [
      notification.userId,
      notification.recipientId,
      notification.recipientAccountKey
    ].map(function (value) { return normalizeText(value).toLowerCase(); }).filter(Boolean);
    if (!notificationKeys.length) return true;
    if (String(notification.userId) === String(user.id)) return true;
    if (notificationKeys.some(function (key) { return userKeys.indexOf(key) !== -1; })) return true;
    return isDemoProfessional(user) && isDemoProfessionalFacingNotification(notification);
  }

  function list(filters) {
    filters = filters || {};
    var user = filters.currentUser === false ? null : getSessionUser();
    return load(filters).then(function (items) {
      return clone((items || []).filter(function (item) {
        if (filters.currentUser !== false && !matchesCurrentUser(item, user)) return false;
        if (filters.read === true && item.read !== true) return false;
        if (filters.read === false && item.read === true) return false;
        if (filters.dismissed === false && item.dismissed === true) return false;
        if (filters.type && item.type !== filters.type) return false;
        if (filters.category && item.category !== filters.category) return false;
        return true;
      }));
    });
  }

  function listLocal(filters) {
    filters = filters || {};
    var user = filters.currentUser === false ? null : getSessionUser();
    return clone(readLocal().filter(function (item) {
      if (filters.currentUser !== false && !matchesCurrentUser(item, user)) return false;
      if (filters.read === true && item.read !== true) return false;
      if (filters.read === false && item.read === true) return false;
      if (filters.dismissed === false && item.dismissed === true) return false;
      if (filters.type && item.type !== filters.type) return false;
      if (filters.category && item.category !== filters.category) return false;
      return true;
    }));
  }

  function save(notification) {
    var normalized = normalizeNotification(Object.assign({}, notification, {
      syncStatus: notification && notification.syncStatus || 'pending'
    }));
    var localSaved = saveLocal(normalized, getSupabaseClient() ? 'pending' : 'local');
    dispatchCreated(localSaved, 'local');
    dispatchPresentationSnapshot(listLocal({ dismissed: false }));

    if (!getSupabaseClient()) return Promise.resolve(clone(localSaved));
    return saveRemote(localSaved).then(function (remoteSaved) {
      var synced = saveLocal(remoteSaved, 'synced');
      dispatchPresentationSnapshot(listLocal({ dismissed: false }));
      return clone(synced);
    }).catch(function (error) {
      warnRemote(error, 'gravação');
      var pending = saveLocal(Object.assign({}, localSaved, {
        syncStatus: 'pending',
        syncError: normalizeText(error && error.message)
      }), 'pending');
      return recordUnknownReference(pending, error).then(function () { return clone(pending); });
    });
  }

  function getById(id) {
    var notificationId = normalizeText(id);
    if (!notificationId) return Promise.resolve(null);
    return load({ fresh: true }).then(function (items) {
      return clone((items || []).find(function (item) { return String(item.id) === String(notificationId); }) || null);
    });
  }

  function create(payload) {
    payload = payload || {};
    var normalized = normalizeNotification(payload);
    if (normalized.eventKey) {
      var existing = readLocal().find(function (item) {
        return item.eventKey && String(item.eventKey) === String(normalized.eventKey);
      });
      if (existing && existing.syncStatus === 'synced') return Promise.resolve(clone(existing));
    }

    return save(Object.assign({}, payload, {
      id: payload.id || createNotificationId(),
      read: payload && payload.read === true,
      dismissed: false,
      createdAt: payload && payload.createdAt || nowIso()
    }));
  }

  function update(id, patch) {
    var notificationId = normalizeText(id);
    var changed = null;
    var client = getSupabaseClient();
    var statePatch = {};
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'read')) statePatch.read = patch.read === true;
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'dismissed')) statePatch.dismissed = patch.dismissed === true;
    var hasStatePatch = Object.keys(statePatch).length > 0;

    var local = readLocal().map(function (item) {
      if (String(item.id) !== notificationId) return item;
      var next = Object.assign({}, item, patch || {}, { updatedAt: nowIso() });
      if (hasStatePatch) {
        next.stateSyncStatus = client ? 'pending' : 'local';
        next.pendingStatePatch = client ? clone(statePatch) : null;
        next.stateSyncError = '';
      }
      changed = normalizeNotification(next);
      return changed;
    });
    if (changed) {
      writeLocal(local);
      dispatchUpdated(changed, 'local');
      dispatchPresentationSnapshot(listLocal({ dismissed: false }), 'local-mutation', {
        freshness: client ? 'STALE' : 'FRESH',
        sourceAuthority: client ? 'DERIVED_PRESENTATION' : 'CANONICAL_LOCAL',
        completeSnapshot: true
      });
    }
    if (!changed || !client) return Promise.resolve(clone(changed));

    return updateRemote(notificationId, patch || {}).then(function (remoteChanged) {
      if (!remoteChanged) throw new Error('Estado remoto da notificação não confirmado.');
      var synced = saveLocal(Object.assign({}, remoteChanged, REFERENCE_RESOLVED, {
        stateSyncStatus: 'synced', pendingStatePatch: null, stateSyncError: ''
      }), 'synced');
      dispatchPresentationSnapshot(listLocal({ dismissed: false }), 'remote-mutation', {
        freshness: 'FRESH', sourceAuthority: 'DERIVED_PRESENTATION', completeSnapshot: true
      });
      return clone(synced);
    }).catch(function (error) {
      warnRemote(error, 'atualização');
      var pending = saveLocal(Object.assign({}, changed, {
        stateSyncStatus: 'pending',
        pendingStatePatch: clone(statePatch),
        stateSyncError: normalizeText(error && error.message)
      }), changed.syncStatus || 'synced');
      dispatchPresentationSnapshot(listLocal({ dismissed: false }), 'offline-mutation', {
        freshness: 'DEGRADED', sourceAuthority: 'DERIVED_PRESENTATION', completeSnapshot: true
      });
      return recordUnknownReference(pending, error).then(function () { return clone(pending); });
    });
  }

  function markAsRead(id) {
    return update(id, { read: true });
  }

  function dismiss(id) {
    return update(id, { dismissed: true, read: true });
  }

  function markAllAsRead(filters) {
    filters = filters || {};
    var user = getSessionUser();
    var local = readLocal();
    var changed = false;
    local = local.map(function (item) {
      if (!matchesCurrentUser(item, user)) return item;
      if (filters.category && item.category !== filters.category) return item;
      if (filters.conversationId && item.conversationId !== filters.conversationId) return item;
      // Abrir o pedido não conta como ler as mensagens dele.
      if (filters.orderId && (item.orderId !== filters.orderId || item.category === 'messages')) return item;
      if (item.read === true) return item;
      changed = true;
      return normalizeNotification(Object.assign({}, item, { read: true, updatedAt: nowIso() }));
    });
    if (changed) {
      writeLocal(local);
      dispatchPresentationSnapshot(listLocal({ dismissed: false }));
    }

    var client = getSupabaseClient();
    // Um contexto que o banco não reconhece nunca pode virar "marcar tudo".
    var context = filters.conversationId || filters.orderId;
    if (!client || (context && !isUuid(context))) return Promise.resolve(changed);
    return getCurrentSupabaseUser(client).then(function (remoteUser) {
      if (!remoteUser || !isUuid(remoteUser.id)) return changed;
      var query = client.from(REMOTE_TABLE).update({ read_at: nowIso(), updated_at: nowIso() }).is('read_at', null);
      if (filters.category) query = query.eq('category', filters.category);
      if (filters.conversationId) query = query.eq('conversation_id', filters.conversationId);
      if (filters.orderId) query = query.eq('order_id', filters.orderId).neq('category', 'messages');
      return query.then(function (result) {
        if (result.error) throw result.error;
        return changed;
      });
    }).catch(function (error) {
      warnRemote(error, 'marcar todas como lidas');
      return changed;
    });
  }

  function unreadCount(userId) {
    return list({ read: false, dismissed: false, currentUser: userId ? false : true }).then(function (items) {
      return (items || []).filter(function (item) {
        return !userId || String(item.userId) === String(userId) || String(item.recipientAccountKey || '') === String(userId);
      }).length;
    });
  }

  repositories.notifications = Object.freeze({
    storageKey: STORAGE_KEY,
    legacyStorageKey: LEGACY_STORAGE_KEY,
    normalize: normalizeNotification,
    readLocal: readLocal,
    writeLocal: writeLocal,
    load: load,
    list: list,
    listLocal: listLocal,
    getById: getById,
    save: save,
    create: create,
    update: update,
    markAsRead: markAsRead,
    dismiss: dismiss,
    markAllAsRead: markAllAsRead,
    unreadCount: unreadCount,
    isStaticDemoEnabled: isStaticDemoEnabled,
    cleanupLegacyStaticMocks: cleanupLegacyStaticMocks,
    syncPending: function () {
      var account = normalizeText((getSessionUser() || {}).id);
      if (pendingSyncInFlight && pendingSyncInFlight.account === account && pendingSyncInFlight.revision === accountRevision) return pendingSyncInFlight.promise;
      return synchronizePending(readLocal());
    },
    subscribe: function () {
      var client = getSupabaseClient();
      if (!client) return Promise.resolve(null);
      return getCurrentSupabaseUser(client).then(function (user) { return user ? startRealtime(user.id) : null; });
    },
    getProviderStatus: function () {
      return Object.freeze({
        provider: getSupabaseClient() ? 'supabase' : 'local',
        fallbackActive: Boolean(lastRemoteError),
        lastError: lastRemoteError ? normalizeText(lastRemoteError.message) : '',
        realtimeActive: Boolean(realtimeChannel)
      });
    },
    clearCache: function () { cache = null; },
    clearLocal: function () { writeLocal([]); }
  });

  function refreshRemoteNotifications(reason) {
    if (!getSupabaseClient()) return Promise.resolve([]);
    var account = normalizeText((getSessionUser() || {}).id);
    var revision = accountRevision;
    if (remoteRefreshInFlight && remoteRefreshInFlight.account === account && remoteRefreshInFlight.revision === revision) return remoteRefreshInFlight.promise;
    var entry = { account: account, revision: revision };
    remoteRefreshInFlight = entry;
    cache = null;
    entry.promise = load({ fresh: true }).catch(function (error) {
      if (error && error.code === 'NOTIFICATION_ACCOUNT_CHANGED') return [];
      warnRemote(error, reason || 'sincronização de notificações');
      return [];
    }).finally(function () {
      if (remoteRefreshInFlight === entry) remoteRefreshInFlight = null;
    });
    return entry.promise;
  }

  function startRemoteRefreshLoop() {
    if (remoteRefreshTimer) root.clearInterval(remoteRefreshTimer);
    remoteRefreshTimer = root.setInterval(function () {
      if (document.visibilityState === 'visible') refreshRemoteNotifications('atualização periódica');
    }, REMOTE_REFRESH_INTERVAL_MS);
  }

  function bootstrapRemoteNotifications() {
    if (!(root.DOKE_SUPABASE_CONFIG || {}).enabled) return;
    // Em algumas páginas a biblioteca do banco chega depois; o ciclo alcança quando ela chegar.
    refreshRemoteNotifications('bootstrap de notificações');
    startRemoteRefreshLoop();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrapRemoteNotifications, { once: true });
  else root.setTimeout(bootstrapRemoteNotifications, 0);

  document.addEventListener('doke:auth-session-change', function () {
    var nextAccount = normalizeText((getSessionUser() || {}).id);
    if (observedAccount !== null && nextAccount === observedAccount) return;
    observedAccount = nextAccount;
    stopRealtime();
    accountRevision += 1;
    remoteListInFlight = null;
    pendingSyncInFlight = null;
    cache = null;
    root.setTimeout(bootstrapRemoteNotifications, 0);
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') refreshRemoteNotifications('retorno à aba');
  });
  if (typeof root.addEventListener === 'function') {
    root.addEventListener('focus', function () {
      refreshRemoteNotifications('retorno ao navegador');
    });
  }
})();
