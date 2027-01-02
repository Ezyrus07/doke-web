/* Doke Operational Event Toast
   Responsibility: shared ephemeral feedback for new operational events.
   Owns toast queue, storage-event detection, dedupe, and target navigation.
   Does not own sidebar badges, header, shell, rail, page layout, or repositories. */
(function () {
  'use strict';

  var root = window;
  var documentRef = root.document;
  var Doke = root.Doke || (root.Doke = {});

  if (Doke.operationalEventToast) return;

  var deliveryScriptBase = documentRef.currentScript?.src || root.location.href;
  var deliveryTask = null;

  var NOTIFICATION_KEYS = ['doke.notifications.local.v1', 'doke.notifications'];
  var ORDER_KEYS = ['doke.orders.local.v1', 'doke.orders'];
  var MESSAGE_KEYS = ['doke.messages.local.v1', 'doke.messages'];
  var ALL_KEYS = NOTIFICATION_KEYS.concat(ORDER_KEYS, MESSAGE_KEYS);
  // No celular cabe um aviso por vez; os outros esperam a vez.
  var MAX_VISIBLE_TOASTS = 2;
  var MAX_VISIBLE_PHONE = 1;
  var MAX_QUEUED_TOASTS = 5;
  var DEFAULT_DISMISS_MS = 6200;
  var SESSION_DIGEST_KEY = 'doke.operational.session-digest.v1';
  var SESSION_DIGEST_DELAY_MS = 420;

  var runtimeSeen = new Set();
  // O mesmo fato chega por dois caminhos (tela e servidor) quase juntos; depois disso é novidade.
  var RECENT_MS = 8000;
  var SHOWN_KEY = 'doke.operational.shown.v1.';
  var MISSED_DAYS = 7;
  var recentOrders = new Map();
  var sessionDigestTimer = 0;

  function ensureDelivery() {
    if (Doke.accountStorage && Doke.notificationDelivery) return Promise.resolve(Doke.notificationDelivery);
    if (!deliveryTask) {
      deliveryTask = Promise.resolve(Doke.accountStorage || Doke.session?.ensureAccountStorage?.()).then(function (storage) {
        if (!storage) return null;
        if (Doke.notificationDelivery) return Doke.notificationDelivery;
        return new Promise(function (resolve) {
          var script = documentRef.createElement('script');
          script.src = new URL('../core/notification-delivery.js?v=20260809-ux-notif-007-v1', deliveryScriptBase).href;
          script.onload = function () { resolve(Doke.notificationDelivery || null); };
          script.onerror = function () { script.remove(); resolve(null); };
          documentRef.head.appendChild(script);
        });
      }).catch(function () { return null; }).finally(function () { deliveryTask = null; });
    }
    return deliveryTask;
  }

  function withDelivery(callback) {
    if (Doke.accountStorage && Doke.notificationDelivery) return callback(Doke.notificationDelivery);
    var account = getCurrentUserId();
    return ensureDelivery().then(function (delivery) {
      return delivery && getCurrentUserId() === account ? callback(delivery) : null;
    });
  }

  function flushScheduledDigest() {
    if (root.DokeInAppNotifications) return;
    return withDelivery(function (delivery) {
      var result = delivery.flushDigest();
      if (result.payload) renderToast({ ...result.payload, category: 'notifications', actionLabel: 'Ver avisos' });
    });
  }

  function clone(value) {
    if (value == null) return value;
    try { return JSON.parse(JSON.stringify(value)); } catch (error) { return value; }
  }

  function safeParse(raw, fallback) {
    if (!raw) return fallback;
    try {
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch (error) {
      return fallback;
    }
  }

  function safeRead(key) {
    try { return safeParse(root.localStorage.getItem(key), []); } catch (error) { return []; }
  }

  function normalizeText(value) {
    return String(value || '').trim();
  }

  function compactText(value, limit) {
    var text = normalizeText(value);
    if (!limit || text.length <= limit) return text;
    return text.slice(0, Math.max(0, limit - 1)).trim() + '…';
  }

  function getCurrentUser() {
    if (Doke.session && typeof Doke.session.getCurrentUser === 'function') {
      var sessionUser = Doke.session.getCurrentUser();
      if (sessionUser) return sessionUser;
    }

    try {
      var raw = root.localStorage.getItem('doke.auth.session.v1');
      var session = raw ? JSON.parse(raw) : null;
      return session && session.user ? session.user : null;
    } catch (error) {
      return null;
    }
  }

  function getCurrentUserId() {
    var user = getCurrentUser();
    return normalizeText(user && user.id);
  }

  function isDemoProfessional(user) {
    return Boolean(user && user.role === 'professional' && String(user.id) === 'user_profissional_demo');
  }

  function matchesNotificationUser(notification) {
    if (!notification || notification.read === true || notification.dismissed === true) return false;
    var user = getCurrentUser();
    var userId = normalizeText(user && user.id);
    var notificationUserId = normalizeText(notification.userId || notification.recipientId || '');
    if (!userId || !notificationUserId) return true;
    if (String(notificationUserId) === String(userId)) return true;
    if (isDemoProfessional(user) && String(notification.category || '').toLowerCase() === 'orders') return true;
    return false;
  }

  function matchesOrderUser(order) {
    if (!order) return false;
    var user = getCurrentUser();
    var userId = normalizeText(user && user.id);
    if (!userId) return true;
    if (String(order.clientId || '') === String(userId)) return true;
    if (String(order.professionalId || order.providerId || '') === String(userId)) return true;
    return isDemoProfessional(user) && Boolean(order.id);
  }

  function matchesConversationUser(conversation) {
    if (!conversation) return false;
    var user = getCurrentUser();
    var userId = normalizeText(user && user.id);
    if (!userId) return true;
    var participants = Array.isArray(conversation.participants) ? conversation.participants.map(String) : [];
    if (participants.indexOf(String(userId)) !== -1) return true;
    if (String(conversation.clientId || '') === String(userId)) return true;
    if (String(conversation.professionalId || conversation.providerId || '') === String(userId)) return true;
    return isDemoProfessional(user) && Boolean(conversation.orderId || conversation.order && conversation.order.id);
  }


  function isProfessionalSessionUser(user) {
    return Boolean(user && String(user.role || user.type || '').toLowerCase() === 'professional');
  }

  function isOpenOrder(order) {
    var status = String(order && order.status || 'pending').toLowerCase();
    return ['completed', 'cancelled', 'canceled', 'declined', 'rejected'].indexOf(status) === -1;
  }

  function isMessageNotification(notification) {
    var raw = String(notification && (notification.category || notification.type || '') || '').toLowerCase();
    return raw.indexOf('message') !== -1 || raw.indexOf('conversa') !== -1 || raw.indexOf('chat') !== -1;
  }

  function getSessionDigestCounts(delivery) {
    function allows(payload) { return delivery.decide(payload).outcome === delivery.outcomes.ALLOW_TOAST; }
    var orders = safeRead('doke.orders.local.v1').filter(function (order) {
      return isOpenOrder(order) && matchesOrderUser(order) && allows({ category: 'orders' });
    }).length;

    var notifications = safeRead('doke.notifications.local.v1').filter(function (notification) {
      return matchesNotificationUser(notification) && allows(notification);
    });

    // Os outros avisos pulam um a um quando chegam do banco (announceMissed).
    return {
      orders: orders,
      messages: notifications.filter(isMessageNotification).length
    };
  }

  function pluralizeCount(count, singular, plural) {
    var value = Math.max(0, Number(count) || 0);
    return value + ' ' + (value === 1 ? singular : plural);
  }

  function joinSegments(segments) {
    if (!segments.length) return '';
    if (segments.length === 1) return segments[0];
    if (segments.length === 2) return segments[0] + ' e ' + segments[1];
    return segments.slice(0, -1).join(', ') + ' e ' + segments[segments.length - 1];
  }

  function buildSessionDigestEvent(user, counts) {
    var segments = [];
    if (counts.orders > 0) segments.push(pluralizeCount(counts.orders, 'pedido', 'pedidos'));
    if (counts.messages > 0) segments.push(pluralizeCount(counts.messages, 'mensagem', 'mensagens'));
    if (!segments.length) return null;

    var targetUrl = counts.orders > 0 ? 'pedidos.html' : 'mensagens.html';
    var category = counts.orders > 0 ? 'orders' : 'messages';
    var summary = joinSegments(segments);

    return {
      id: 'session-digest-' + normalizeText(user && user.id || 'professional'),
      eventKey: ['session_digest', normalizeText(user && user.id || 'professional'), counts.orders, counts.messages].join(':'),
      type: 'session_digest',
      status: '',
      category: category,
      title: 'Você tem atualizações pendentes',
      body: summary.charAt(0).toUpperCase() + summary.slice(1) + (counts.orders + counts.messages === 1 ? ' aguarda sua atenção.' : ' aguardam sua atenção.'),
      orderId: '',
      conversationId: '',
      messageId: '',
      targetUrl: targetUrl,
      actionLabel: 'Ver agora',
      createdAt: '',
      raw: { user: clone(user), counts: clone(counts) }
    };
  }

  function getStoredSessionDigestSignature() {
    try { return root.sessionStorage.getItem(SESSION_DIGEST_KEY) || ''; } catch (error) { return ''; }
  }

  function setStoredSessionDigestSignature(signature) {
    try { root.sessionStorage.setItem(SESSION_DIGEST_KEY, signature); } catch (error) {}
  }

  function showSessionDigest() {
    var user = getCurrentUser();
    if (!isProfessionalSessionUser(user)) return null;
    // A própria lista já mostra o que aguarda a pessoa.
    if (documentRef.body && documentRef.body.dataset.page === 'pedidos') return null;

    // Só conta o que as preferências deixam avisar, então espera o serviço de entrega.
    return withDelivery(function (delivery) {
      var counts = getSessionDigestCounts(delivery);
      var event = buildSessionDigestEvent(user, counts);
      if (!event) return null;

      var signature = event.eventKey;
      if (getStoredSessionDigestSignature() === signature) return null;
      setStoredSessionDigestSignature(signature);

      return renderToast(event);
    });
  }

  function scheduleSessionDigest() {
    root.clearTimeout(sessionDigestTimer);
    sessionDigestTimer = root.setTimeout(showSessionDigest, SESSION_DIGEST_DELAY_MS);
  }

  function getNotificationCategory(notification) {
    var raw = String(notification && (notification.category || notification.type) || '').toLowerCase();
    if (raw.indexOf('message') !== -1) return 'messages';
    if (raw.indexOf('order') !== -1 || raw.indexOf('budget') !== -1 || raw.indexOf('proposal') !== -1 || raw.indexOf('status') !== -1) return 'orders';
    return 'notifications';
  }

  function getTargetUrl(event) {
    if (!event) return '';
    if (event.targetUrl) return event.targetUrl;
    if (event.conversationId) return 'mensagens.html?conversation=' + encodeURIComponent(event.conversationId);
    if (event.orderId) return 'pedidos.html?order=' + encodeURIComponent(event.orderId);
    if (event.category === 'messages') return 'mensagens.html';
    if (event.category === 'orders') return 'pedidos.html';
    return 'notificacoes.html';
  }

  function getActionLabel(event) {
    if (event && event.actionLabel) return event.actionLabel;
    if (event && event.category === 'messages') return 'Abrir conversa';
    if (event && event.category === 'orders') return 'Ver pedido';
    return 'Ver aviso';
  }

  function normalizeNotification(notification) {
    if (!notification || !matchesNotificationUser(notification)) return null;
    var category = getNotificationCategory(notification);
    return {
      id: normalizeText(notification.id || ''),
      eventKey: normalizeText(notification.eventKey || notification.dedupeKey || ''),
      type: normalizeText(notification.type || category),
      status: normalizeText(notification.status || ''),
      category: category,
      title: normalizeText(notification.title || (category === 'messages' ? 'Nova mensagem' : category === 'orders' ? 'Atualização de pedido' : 'Nova notificação')),
      body: normalizeText(notification.body || notification.description || 'Há uma nova atualização no Kontrat.'),
      orderId: normalizeText(notification.orderId || ''),
      conversationId: normalizeText(notification.conversationId || ''),
      messageId: normalizeText(notification.messageId || ''),
      targetUrl: getTargetUrl(notification),
      actionLabel: getActionLabel(notification),
      createdAt: normalizeText(notification.createdAt || notification.updatedAt || ''),
      raw: clone(notification)
    };
  }

  function normalizeOrderStatus(status) {
    var normalized = normalizeText(status || 'pending');
    var stateMachine = Doke.services && Doke.services.orders && Doke.services.orders.stateMachine;
    if (stateMachine && typeof stateMachine.normalizeStatus === 'function') return stateMachine.normalizeStatus(normalized);
    if (normalized === 'conversation') return 'accepted';
    if (normalized === 'responded') return 'quoted';
    return normalized;
  }

  function normalizeOrderEvent(order, status) {
    if (!order || !matchesOrderUser(order)) return null;
    var userId = getCurrentUserId();
    var normalizedStatus = normalizeOrderStatus(status || order.status || 'pending');
    // A pending order is an incoming alert for the provider, not the submitting client.
    if (normalizedStatus === 'pending' && userId && String(order.clientId || '') === String(userId)) return null;
    var title = normalizedStatus && normalizedStatus !== 'pending' ? 'Pedido atualizado' : 'Novo pedido recebido';
    var body = (order.clientName || 'Cliente') + ' solicitou orçamento para ' + (order.serviceTitle || order.title || 'um serviço') + '.';
    var targetUrl = 'pedidos.html?order=' + encodeURIComponent(order.id || '');
    var actionLabel = 'Ver pedido';

    if (normalizedStatus === 'accepted') {
      title = 'Pedido aceito';
      body = 'A conversa do pedido "' + (order.serviceTitle || order.title || 'Pedido') + '" foi liberada.';
      targetUrl = 'mensagens.html?order=' + encodeURIComponent(order.id || '');
      actionLabel = 'Abrir conversa';
    } else if (normalizedStatus === 'quoted') {
      var isClient = userId && String(order.clientId || '') === String(userId);
      title = isClient ? 'Você recebeu uma proposta' : 'Proposta enviada';
      body = isClient
        ? 'Veja o valor para "' + (order.serviceTitle || order.title || 'Pedido') + '".'
        : 'Agora é só esperar a resposta do cliente.';
      targetUrl = 'mensagens.html?order=' + encodeURIComponent(order.id || '');
      actionLabel = 'Abrir conversa';
    } else if (normalizedStatus === 'in_progress') {
      var paymentStatus = normalizeText(order.paymentStatus || '').toLowerCase();
      var paymentHeld = ['paid', 'confirmed', 'held', 'released'].indexOf(paymentStatus) !== -1;
      title = paymentHeld ? 'Pagamento em garantia' : 'Proposta aprovada';
      body = paymentHeld
        ? 'O pagamento de "' + (order.serviceTitle || order.title || 'Pedido') + '" foi confirmado e está protegido pela Kontrat.'
        : 'A proposta de "' + (order.serviceTitle || order.title || 'Pedido') + '" foi aprovada. O pagamento continua pendente.';
      targetUrl = 'mensagens.html?order=' + encodeURIComponent(order.id || '');
      actionLabel = 'Abrir conversa';
    } else if (normalizedStatus === 'completed') {
      title = 'Pedido concluído';
      body = 'O pedido "' + (order.serviceTitle || order.title || 'Pedido') + '" foi concluído.';
    } else if (normalizedStatus === 'cancelled') {
      // "Cancelado" também cobre reembolso e desistência.
      var refunded = order.cancellationType === 'dispute_refund';
      var withdrawn = /_cancelled_before_payment$/.test(order.cancellationType || '');
      title = refunded ? 'Pedido encerrado' : withdrawn ? 'Pedido cancelado' : 'Pedido recusado';
      body = 'O pedido "' + (order.serviceTitle || order.title || 'Pedido') + '" '
        + (refunded ? 'terminou com reembolso ao cliente.' : withdrawn ? 'foi cancelado antes do pagamento.' : 'foi recusado.');
    }

    return {
      id: normalizeText(order.id || ''),
      eventKey: ['order', normalizedStatus || 'created', order.id || ''].filter(Boolean).join(':'),
      type: normalizedStatus && normalizedStatus !== 'pending' ? 'order_status_changed' : 'order_created',
      status: normalizedStatus,
      category: 'orders',
      title: title,
      body: body,
      orderId: normalizeText(order.id || ''),
      conversationId: normalizeText(order.conversationId || ''),
      messageId: '',
      targetUrl: targetUrl,
      actionLabel: actionLabel,
      createdAt: normalizeText(order.updatedAt || order.createdAt || ''),
      raw: clone(order)
    };
  }

  function normalizeMessageEvent(conversation, message) {
    if (!conversation || !message || !matchesConversationUser(conversation)) return null;
    var userId = getCurrentUserId();
    var senderId = normalizeText(message.senderId || message.authorId || '');
    if (userId && senderId && String(senderId) === String(userId)) return null;
    if (message.mine === true) return null;

    var text = normalizeText(message.text || message.body || 'Nova atualização na conversa.');
    if (!text && message.type === 'image') text = 'Enviou uma imagem.';
    if (!text && message.type === 'audio') text = 'Enviou um áudio.';
    if (!text && message.type === 'proposal') text = 'Enviou uma proposta.';
    if (!text && message.type === 'charge') text = 'Enviou uma cobrança.';
    var peerName = normalizeText(message.author || conversation.peerName || conversation.name || 'Contato');
    var orderTitle = normalizeText(conversation.order && (conversation.order.serviceTitle || conversation.order.title) || conversation.serviceTitle || 'um pedido');

    return {
      id: normalizeText(message.id || message.messageId || ''),
      eventKey: ['message_received', message.id || message.createdAt || '', conversation.id || ''].filter(Boolean).join(':'),
      type: 'message_received',
      status: '',
      category: 'messages',
      title: 'Nova mensagem',
      body: peerName + ' sobre ' + orderTitle + ': "' + compactText(text, 90) + '"',
      orderId: normalizeText(conversation.orderId || conversation.order && conversation.order.id || ''),
      conversationId: normalizeText(conversation.id || ''),
      messageId: normalizeText(message.id || message.messageId || ''),
      targetUrl: 'mensagens.html?order=' + encodeURIComponent(conversation.orderId || '') + (conversation.id ? '&conversation=' + encodeURIComponent(conversation.id) : ''),
      actionLabel: 'Abrir conversa',
      createdAt: normalizeText(message.createdAt || conversation.updatedAt || ''),
      raw: { conversation: clone(conversation), message: clone(message) }
    };
  }

  function normalizeFromDocumentEvent(eventName, detail) {
    detail = detail || {};
    if (detail.notification) return normalizeNotification(detail.notification);

    if (eventName === 'doke:notification-created') return normalizeNotification(detail.notification || detail);
    if (eventName === 'doke:order-created') return normalizeOrderEvent(detail.order, 'pending');
    if (eventName === 'doke:order-status-changed') return normalizeOrderEvent(detail.order, detail.status || detail.order && detail.order.status);
    if (eventName === 'doke:message-sent') return normalizeMessageEvent(detail.conversation, detail.message);
    return null;
  }

  function getEventAliases(event) {
    var aliases = [];
    if (!event) return aliases;
    if (event.id) aliases.push('id:' + event.category + ':' + event.id);
    if (event.eventKey) aliases.push('event:' + event.eventKey);
    if (event.orderId && event.type) {
      if (event.status) aliases.push('order:' + event.type + ':' + (event.status || '') + ':' + event.orderId);
    }
    if (event.messageId) aliases.push('message:' + event.messageId);
    if (!aliases.length && event.conversationId && event.type) aliases.push('conversation:' + event.type + ':' + event.conversationId);
    if (!aliases.length) aliases.push('fallback:' + [event.category, event.title, event.body, event.createdAt].join(':'));
    return aliases;
  }

  function hasSeen(event) {
    if (event.orderId && Date.now() - (recentOrders.get(event.type + ':' + event.orderId) || 0) < RECENT_MS) return true;
    return getEventAliases(event).some(function (alias) { return runtimeSeen.has(alias); });
  }

  function markSeen(event, primed) {
    if (event.orderId && !primed) recentOrders.set(event.type + ':' + event.orderId, Date.now());
    getEventAliases(event).forEach(function (alias) { runtimeSeen.add(alias); });
  }

  function primeCurrentStorage() {
    NOTIFICATION_KEYS.forEach(function (key) {
      safeRead(key).forEach(function (item) {
        var event = normalizeNotification(item);
        if (event) markSeen(event, true);
      });
    });

    ORDER_KEYS.forEach(function (key) {
      safeRead(key).forEach(function (item) {
        var event = normalizeOrderEvent(item, item && item.status);
        if (event) markSeen(event, true);
      });
    });

    MESSAGE_KEYS.forEach(function (key) {
      safeRead(key).forEach(function (conversation) {
        (conversation.messages || []).forEach(function (message) {
          var event = normalizeMessageEvent(conversation, message);
          if (event) markSeen(event, true);
        });
      });
    });
  }

  function getIconSvg(category) {
    if (category === 'support') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"></path><path d="M21 16v2a4 4 0 0 1-4 4h-5"></path></svg>';
    }
    if (category === 'messages') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"></path><path d="M8 12h.01"></path><path d="M12 12h.01"></path><path d="M16 12h.01"></path></svg>';
    }
    if (category === 'orders') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v3H7z"></path><path d="M6 7h12v13H6z"></path><path d="M9 12h6"></path><path d="M9 15h4"></path></svg>';
    }
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"></path></svg>';
  }

  function ensureRegion() {
    var region = documentRef.querySelector('[data-doke-event-toast-region]');
    if (region) return region;

    region = documentRef.createElement('div');
    region.className = 'doke-event-toast-region';
    region.setAttribute('data-doke-event-toast-region', 'true');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'false');
    documentRef.body.appendChild(region);
    new root.MutationObserver(function () { arrangeRegion(region); }).observe(region, { childList: true, subtree: true });
    root.addEventListener('resize', function () { arrangeRegion(region); });
    return region;
  }

  // Suporte primeiro, depois o mais novo. O que não cabe espera; ao fechar um, o próximo aparece.
  function arrangeRegion(region) {
    var phone = root.matchMedia('(max-width: 760px)').matches;
    var notices = Array.prototype.slice.call(region.querySelectorAll('.doke-event-toast:not(.is-leaving), .doke-live-toast:not(.is-leaving)'))
      .sort(function (a, b) { return Number(b.matches('.doke-event-toast--support')) - Number(a.matches('.doke-event-toast--support')); });
    notices.forEach(function (notice, index) {
      notice.hidden = index >= (phone ? MAX_VISIBLE_PHONE : MAX_VISIBLE_TOASTS);
      if (index >= MAX_QUEUED_TOASTS) notice.remove();
      else if (!notice.hidden) notice.dispatchEvent(new root.CustomEvent('doke:toast-visible'));
    });
  }

  function navigateTo(targetUrl) {
    var target = normalizeText(targetUrl);
    if (!target) return;
    if (typeof root.DokeNavigate === 'function') {
      root.DokeNavigate(target);
      return;
    }
    root.location.href = target;
  }

  function removeToast(toast) {
    if (!toast || toast.dataset.removing === 'true') return;
    toast.dataset.removing = 'true';
    toast.classList.add('is-leaving');
    root.setTimeout(function () { toast.remove(); }, 220);
  }

  function renderToast(event) {
    if (!documentRef.body || !event || hasSeen(event)) return null;
    markSeen(event);

    if (typeof Doke.syncOperationalBadges === 'function') Doke.syncOperationalBadges();

    var region = ensureRegion();
    var support = isSupportEvent(event);
    var toast = documentRef.createElement('div');
    toast.className = 'doke-event-toast doke-event-toast--' + (support ? 'support' : event.category);
    toast.setAttribute('data-operational-event-toast', 'true');
    toast.setAttribute('data-toast-category', event.category);
    toast.setAttribute('role', 'status');

    var main = documentRef.createElement(event.targetUrl ? 'button' : 'div');
    main.className = 'doke-event-toast__main';
    if (event.targetUrl) {
      main.type = 'button';
      main.addEventListener('click', function () {
        removeToast(toast);
        navigateTo(event.targetUrl);
      });
    }

    var icon = documentRef.createElement('span');
    icon.className = 'doke-event-toast__icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = getIconSvg(support ? 'support' : event.category);

    var copy = documentRef.createElement('span');
    copy.className = 'doke-event-toast__copy';

    var title = documentRef.createElement('strong');
    title.textContent = event.title || 'Nova atualização';

    var body = documentRef.createElement('span');
    body.textContent = event.body || 'Há uma nova atualização no Kontrat.';

    copy.append(title, body);
    if (event.targetUrl) {
      var action = documentRef.createElement('span');
      action.className = 'doke-event-toast__action';
      action.textContent = getActionLabel(event);
      copy.append(action);
    }
    main.append(icon, copy);

    var close = documentRef.createElement('button');
    close.type = 'button';
    close.className = 'doke-event-toast__close doke-close-button doke-icon-btn doke-icon-btn--flat';
    close.setAttribute('aria-label', 'Fechar aviso');
    close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg>';
    close.addEventListener('click', function () { removeToast(toast); });

    toast.append(main, close);
    bindSwipeToClose(toast);

    // Pedido novo e resposta do suporte ficam até a pessoa abrir ou fechar; os outros somem sozinhos,
    // contando a partir de quando aparecem.
    if (!support && !awaitsAnswer(event)) toast.addEventListener('doke:toast-visible', function () { scheduleDismiss(toast); }, { once: true });
    region.prepend(toast);
    arrangeRegion(region);
    return toast;
  }

  // Alguém está esperando resposta de quem vende: em poucos segundos o aviso passaria sem ser visto.
  function awaitsAnswer(event) {
    return /^(order_requested|rental_request|product_order)$/.test(String(event && event.type || ''));
  }

  function isSupportEvent(event) {
    return /^support_/.test(String(event && event.type || ''));
  }

  function scheduleDismiss(toast) {
    var timer = 0;
    function start() { root.clearTimeout(timer); timer = root.setTimeout(function () { removeToast(toast); }, DEFAULT_DISMISS_MS); }
    function pause() { root.clearTimeout(timer); }
    ['pointerenter', 'pointerdown', 'focusin'].forEach(function (name) { toast.addEventListener(name, pause); });
    ['pointerleave', 'pointerup', 'pointercancel', 'focusout'].forEach(function (name) { toast.addEventListener(name, start); });
    start();
  }

  // Arrastar para cima ou para o lado tira o aviso da tela.
  function bindSwipeToClose(toast) {
    var origin = null;
    var dragged = false;
    toast.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse') return;
      origin = { x: event.clientX, y: event.clientY };
      dragged = false;
    });
    toast.addEventListener('pointermove', function (event) {
      if (!origin) return;
      var x = event.clientX - origin.x;
      var y = Math.min(0, event.clientY - origin.y);
      if (Math.abs(x) < 8 && y > -8) return;
      dragged = true;
      toast.style.translate = Math.abs(x) > -y ? x + 'px 0' : '0 ' + y + 'px';
    });
    toast.addEventListener('pointerup', function (event) {
      if (!origin) return;
      var away = Math.abs(event.clientX - origin.x) > 70 || origin.y - event.clientY > 36;
      origin = null;
      if (dragged && away) removeToast(toast);
      else toast.style.translate = '';
    });
    toast.addEventListener('pointercancel', function () { origin = null; toast.style.translate = ''; });
    toast.addEventListener('click', function (event) {
      if (!dragged) return;
      dragged = false;
      event.preventDefault();
      event.stopPropagation();
    }, true);
  }

  // A conversa aberta já mostra a novidade: o aviso por cima dela só atrapalha.
  function isAlreadyOnScreen(event) {
    var open = documentRef.querySelector('[data-open-conversation]');
    if (!open || !open.getClientRects().length || documentRef.visibilityState === 'hidden') return false;
    var params;
    try { params = new URL(event.targetUrl || '', root.location.href).searchParams; } catch (error) { return false; }
    var orderId = event.orderId || params.get('order') || '';
    var conversationId = event.conversationId || params.get('conversation') || '';
    return Boolean((orderId && orderId === open.dataset.openOrder)
      || (conversationId && conversationId === open.dataset.openConversation));
  }

  // Consultado pelo aviso ao vivo: verdadeiro quando o fato já está na tela ou já foi avisado.
  function covers(detail) {
    var event = normalizeNotification(detail) || detail || {};
    if (isAlreadyOnScreen(event) || hasSeen(event)) return true;
    markSeen(event);
    return false;
  }

  function deliverToast(event) {
    if (!event || hasSeen(event)) return null;
    if (isAlreadyOnScreen(event)) { markSeen(event); return null; }
    return withDelivery(function (delivery) {
      if (hasSeen(event)) return null;
      var payload = { ...event, ...(event.raw || {}), id: event.id, eventKey: event.eventKey };
      var decision = delivery.decide(payload);
      if (decision.outcome === delivery.outcomes.ALLOW_TOAST) return renderToast(event);
      markSeen(event);
      if (typeof Doke.syncOperationalBadges === 'function') Doke.syncOperationalBadges();
      if (decision.outcome === delivery.outcomes.QUEUE_DIGEST) delivery.enqueueDigest(payload, decision);
      return null;
    });
  }

  function readShown(account) {
    try { return safeParse(root.localStorage.getItem(SHOWN_KEY + account), []); } catch (error) { return []; }
  }

  function rememberShown(account, ids) {
    if (!account || !ids.length) return;
    var known = readShown(account).filter(function (id) { return ids.indexOf(id) === -1; });
    try { root.localStorage.setItem(SHOWN_KEY + account, JSON.stringify(ids.concat(known).slice(0, 200))); } catch (error) {}
  }

  // O que chegou enquanto a pessoa estava fora pula na tela quando ela volta, uma vez por aparelho.
  function announceMissed(detail) {
    var account = getCurrentUserId();
    if (!account || detail.source !== 'remote-list' || detail.accountId !== account) return;
    var shown = readShown(account);
    var since = Date.now() - MISSED_DAYS * 86400000;
    var missed = (detail.items || []).filter(function (item) {
      return item && item.id && String(item.userId) === account && matchesNotificationUser(item)
        && shown.indexOf(String(item.id)) === -1 && Date.parse(item.createdAt || '') > since;
    }).sort(function (a, b) { return Date.parse(b.createdAt) - Date.parse(a.createdAt); });
    if (!missed.length) return;
    var remember = function (items) { rememberShown(account, items.map(function (item) { return String(item.id); })); };
    // Na própria lista de avisos não precisa pular.
    if (documentRef.body && documentRef.body.dataset.page === 'notificacoes') return remember(missed);
    return withDelivery(function (delivery) {
      var allowed = missed.filter(function (item) { return delivery.decide(item).outcome === delivery.outcomes.ALLOW_TOAST; });
      if (!allowed.length) return null;
      // Só o que vai para a tela conta como visto.
      remember(allowed);
      var event = normalizeNotification(allowed[0]);
      if (allowed.length > 1) {
        event.category = 'notifications';
        event.body = event.title + ' e mais ' + pluralizeCount(allowed.length - 1, 'aviso', 'avisos') + '.';
        event.title = 'Você tem avisos novos';
        event.targetUrl = 'notificacoes.html';
        event.actionLabel = 'Ver avisos';
      }
      // Já estar salvo no aparelho não conta como visto.
      event.id = 'missed:' + event.id;
      event.eventKey = '';
      event.orderId = '';
      event.messageId = '';
      return renderToast(event);
    });
  }

  function itemKey(item) {
    return normalizeText(item && (item.id || item.eventKey || item.createdAt || item.updatedAt || JSON.stringify(item).slice(0, 120)));
  }

  function mapByKey(items) {
    var map = Object.create(null);
    (items || []).forEach(function (item) {
      var key = itemKey(item);
      if (key) map[key] = item;
    });
    return map;
  }

  function getNewItems(oldValue, newValue) {
    var oldItems = safeParse(oldValue, []);
    var newItems = safeParse(newValue, []);
    var oldMap = mapByKey(oldItems);
    return newItems.filter(function (item) {
      var key = itemKey(item);
      return key && !oldMap[key];
    });
  }

  function getMessageKey(conversation, message) {
    return [conversation && conversation.id || '', message && (message.id || message.createdAt || message.text || message.body) || ''].join(':');
  }

  function mapMessages(items) {
    var map = Object.create(null);
    (items || []).forEach(function (conversation) {
      (conversation.messages || []).forEach(function (message) {
        map[getMessageKey(conversation, message)] = { conversation: conversation, message: message };
      });
    });
    return map;
  }

  function handleNotificationStorage(event) {
    getNewItems(event.oldValue, event.newValue).forEach(function (item) {
      var normalized = normalizeNotification(item);
      if (normalized) deliverToast(normalized);
    });
  }

  function handleOrderStorage(event) {
    getNewItems(event.oldValue, event.newValue).forEach(function (order) {
      var normalized = normalizeOrderEvent(order, order && order.status);
      if (normalized) deliverToast(normalized);
    });
  }

  function handleMessageStorage(event) {
    var previous = mapMessages(safeParse(event.oldValue, []));
    var next = mapMessages(safeParse(event.newValue, []));
    Object.keys(next).forEach(function (key) {
      if (previous[key]) return;
      var normalized = normalizeMessageEvent(next[key].conversation, next[key].message);
      if (normalized) deliverToast(normalized);
    });
  }

  function handleStorage(event) {
    if (!event || ALL_KEYS.indexOf(event.key) === -1) return;
    if (typeof Doke.syncOperationalBadges === 'function') Doke.syncOperationalBadges();
    if (NOTIFICATION_KEYS.indexOf(event.key) !== -1) return handleNotificationStorage(event);
    if (ORDER_KEYS.indexOf(event.key) !== -1) return handleOrderStorage(event);
    if (MESSAGE_KEYS.indexOf(event.key) !== -1) return handleMessageStorage(event);
  }

  function bindDocumentEvent(eventName) {
    documentRef.addEventListener(eventName, function (event) {
      var normalized = normalizeFromDocumentEvent(eventName, event.detail || {});
      if (normalized) deliverToast(normalized);
    });
  }

  function init() {
    primeCurrentStorage();
    documentRef.addEventListener('doke:notifications-synced', function (event) { announceMissed(event.detail || {}); });
    // Aviso que pulou ao vivo não pula de novo depois.
    documentRef.addEventListener('doke:notification-created', function (event) {
      var item = event.detail && event.detail.notification;
      if (item && item.id && documentRef.visibilityState === 'visible') rememberShown(getCurrentUserId(), [String(item.id)]);
    });
    ['doke:notification-created', 'doke:message-sent', 'doke:order-created', 'doke:order-status-changed'].forEach(bindDocumentEvent);
    ['doke:auth-session-change', 'doke:auth-surface-ready'].forEach(function (eventName) {
      documentRef.addEventListener(eventName, scheduleSessionDigest);
    });
    root.addEventListener('storage', function (event) {
      handleStorage(event);
      if (event && (event.key === 'doke.auth.session.v1' || ALL_KEYS.indexOf(event.key) !== -1)) scheduleSessionDigest();
    });
    root.setInterval(flushScheduledDigest, 30000);
    if (documentRef.readyState === 'loading') {
      documentRef.addEventListener('DOMContentLoaded', scheduleSessionDigest, { once: true });
    } else {
      scheduleSessionDigest();
    }
  }

  Doke.operationalEventToast = Object.freeze({
    notify: function (detail, options) {
      var normalized = options && options.normalized ? detail : normalizeNotification(detail && detail.notification || detail || {});
      if (normalized) return renderToast(normalized);
      return null;
    },
    notifyEvent: function (eventName, detail) {
      var normalized = normalizeFromDocumentEvent(eventName, detail || {});
      if (normalized) return deliverToast(normalized);
      return null;
    },
    region: ensureRegion,
    covers: covers,
    syncFromStorage: handleStorage,
    showSessionDigest: showSessionDigest,
    scheduleSessionDigest: scheduleSessionDigest,
    prime: primeCurrentStorage
  });

  init();
})();
