(function () {
  'use strict';

  var body = document.body;
  if (!body || body.dataset.page !== 'mensagens') return;

  var repositoryFactory = window.DokeMessagesPresenceRepository;
  if (!repositoryFactory || typeof repositoryFactory.create !== 'function') return;

  var config = window.DOKE_SUPABASE_CONFIG || {};
  // A disabled optional feature must not create DOM observers or read Auth.
  if (config.messagesPresenceEnabled !== true) {
    var disabledPresence = repositoryFactory.create({ client: null, config: config });
    function disabledReconnect() { return disabledPresence.connect({}); }
    window.DokeMessagesPresence = Object.freeze({
      reconnect: disabledReconnect,
      disconnect: disabledPresence.disconnect,
      getStatus: disabledPresence.getStatus
    });
    disabledReconnect();
    return;
  }
  var client = window.DokeSupabase && typeof window.DokeSupabase.getClient === 'function'
    ? window.DokeSupabase.getClient()
    : window.DOKE_SUPABASE_CLIENT;
  var presence = repositoryFactory.create({ client: client, config: config });
  var activeConversationId = '';
  var activeSessionId = '';
  var typingStopTimer = null;
  var refreshTimer = null;
  var reconnectNonce = 0;
  var domSyncScheduled = false;
  var REALTIME_UI = '[data-realtime-presence-line], [data-realtime-typing]';

  function setHtmlIfChanged(node, html) {
    if (node.innerHTML !== html) node.innerHTML = html;
  }

  function setTextIfChanged(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function setHiddenIfChanged(node, hidden) {
    if (node.hidden !== hidden) node.hidden = hidden;
  }

  function conversationIdFromDom() {
    var candidates = [
      document.querySelector('[data-conversation-id][aria-current="true"]'),
      document.querySelector('.message-item.is-active[data-conversation-id]'),
      document.querySelector('.message-item.is-active[data-message-id]'),
      document.querySelector('[data-messages-thread][data-conversation-id]'),
    ];
    for (var i = 0; i < candidates.length; i += 1) {
      var node = candidates[i];
      var value = node && (node.dataset.conversationId || node.dataset.messageId);
      if (repositoryFactory.isUuid(value)) return String(value);
    }
    var params = new URLSearchParams(window.location.search);
    var queryId = params.get('conversation') || params.get('conversationId');
    return repositoryFactory.isUuid(queryId) ? String(queryId) : '';
  }

  function ensureUi() {
    var profile = document.querySelector('.messages-thread__profile > div');
    if (profile && !profile.querySelector('[data-realtime-presence-line]')) {
      var line = document.createElement('div');
      line.className = 'chat-presence-line';
      line.setAttribute('data-realtime-presence-line', '');
      line.setAttribute('aria-live', 'polite');
      line.hidden = true;
      profile.appendChild(line);
    }

    var composer = document.querySelector('[data-messages-composer]');
    if (composer && !document.querySelector('[data-realtime-typing]')) {
      var typing = document.createElement('div');
      typing.className = 'chat-typing-indicator';
      typing.setAttribute('data-realtime-typing', '');
      typing.setAttribute('aria-live', 'polite');
      typing.hidden = true;
      composer.parentNode.insertBefore(typing, composer);
    }
  }

  // Na conversa aberta: "online agora" pelo canal; senão, o horário que o servidor guardou.
  var channelState = { online: 0, away: 0 };
  var peerSeenAt = 0;
  var seenTimer = null;

  function lastSeenLabel(time) {
    var date = new Date(time);
    var clock = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    var day = date.toDateString();
    if (day === new Date().toDateString()) return 'visto por último hoje às ' + clock;
    if (day === new Date(Date.now() - 86400000).toDateString()) return 'visto por último ontem às ' + clock;
    return 'visto por último em ' + date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  }

  function paintPresence() {
    ensureUi();
    var line = document.querySelector('[data-realtime-presence-line]');
    if (!line) return;
    // Fora do canal mas usando o site há instantes também é estar online.
    var online = channelState.online > 0
      || (!channelState.away && peerSeenAt && Date.now() - peerSeenAt < 120000);
    var html = online ? '<span class="chat-presence-dot is-online"></span><span>online agora</span>'
      : peerSeenAt ? '<span>' + lastSeenLabel(peerSeenAt) + '</span>' : '';
    setHtmlIfChanged(line, html);
    setHiddenIfChanged(line, !html);
  }

  function readLastSeen() {
    var conversationId = activeConversationId;
    if (!conversationId || !client || typeof client.rpc !== 'function') return;
    Promise.resolve(client.rpc('peer_last_seen', { p_conversation_id: conversationId })).then(function (result) {
      if (conversationId !== activeConversationId) return;
      peerSeenAt = Date.parse(result && result.data) || 0;
      paintPresence();
    }).catch(function () {});
  }

  function renderPresence(state) {
    var online = Number(state && state.online || 0);
    var away = Number(state && state.away || 0);
    var left = (channelState.online || channelState.away) && !online && !away;
    channelState = { online: online, away: away };
    paintPresence();
    // Quem saiu agora tem um horário mais novo no servidor.
    if (left || away) readLastSeen();
  }

  function forgetPeer() {
    clearInterval(seenTimer);
    peerSeenAt = 0;
    channelState = { online: 0, away: 0 };
    paintPresence();
  }

  function renderTyping(state) {
    ensureUi();
    var node = document.querySelector('[data-realtime-typing]');
    if (!node) return;
    var active = Boolean(state && state.active);
    setHiddenIfChanged(node, !active);
    setHtmlIfChanged(node, active
      ? '<span class="chat-typing-dots" aria-hidden="true"><i></i><i></i><i></i></span><span data-realtime-typing-label></span>'
      : '');
    if (!active) return;
    // O nome é texto de outra pessoa: entra como texto, nunca como HTML.
    var name = document.querySelector('[data-thread-name]');
    setTextIfChanged(node.querySelector('[data-realtime-typing-label]'),
      ((name && name.textContent.trim()) || 'A outra pessoa') + (state.kind === 'audio' ? ' está gravando áudio…' : ' está digitando…'));
  }

  function renderStatus(event) {
    var node = document.querySelector('[data-realtime-presence-line]');
    var next = event && event.status;
    if (!node) return;
    if (next === 'disabled' || next === 'idle' || next === 'error') {
      setHiddenIfChanged(node, true);
      setTextIfChanged(node, '');
    }
  }

  function getCanonicalSessionId() {
    if (!client || !client.auth || typeof client.auth.getSession !== 'function') {
      return Promise.resolve('');
    }
    return Promise.resolve(client.auth.getSession()).then(function (result) {
      var session = result && result.data && result.data.session;
      var id = session && session.user && session.user.id;
      return repositoryFactory.isUuid(id) ? String(id) : '';
    }).catch(function () { return ''; });
  }

  function reconcile() {
    var nonce = ++reconnectNonce;
    clearTimeout(refreshTimer);
    ensureUi();
    return getCanonicalSessionId().then(function (sessionId) {
      if (nonce !== reconnectNonce) return false;
      var conversationId = conversationIdFromDom();
      if (!sessionId || !conversationId || config.messagesPresenceEnabled !== true) {
        activeConversationId = '';
        activeSessionId = '';
        renderTyping({ active: false });
        forgetPeer();
        return presence.disconnect();
      }
      if (sessionId === activeSessionId && conversationId === activeConversationId && presence.getStatus().status === 'connected') {
        return true;
      }
      activeConversationId = conversationId;
      activeSessionId = sessionId;
      // O "online" da conversa anterior não pode ficar na nova.
      forgetPeer();
      readLastSeen();
      seenTimer = setInterval(readLastSeen, 30000);
      return presence.connect({
        sessionId: sessionId,
        conversationId: conversationId,
        visibility: document.visibilityState,
        onPresence: renderPresence,
        onTyping: renderTyping,
        onStatus: renderStatus,
        onError: function () { renderStatus({ status: 'error' }); },
      }).catch(function () { return false; });
    });
  }

  function scheduleReconcile() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(reconcile, 80);
  }

  // Enquanto o rascunho de áudio está aberto (gravando ou enviando), o outro lado sabe.
  var audioBeat = null;
  function isRecording() {
    var draft = document.querySelector('[data-messages-audio-draft]');
    return Boolean(draft && !draft.hidden);
  }

  function beatAudio() {
    presence.setTyping(true, 'audio').catch(function () {});
  }

  function bindAudioDraft() {
    var draft = document.querySelector('[data-messages-audio-draft]');
    if (!draft || draft.dataset.presenceBound === 'true') return;
    draft.dataset.presenceBound = 'true';
    new MutationObserver(function () {
      if (!draft.hidden) {
        if (audioBeat) return;
        clearTimeout(typingStopTimer);
        beatAudio();
        // O aviso expira sozinho; a gravação pode durar minutos.
        audioBeat = setInterval(beatAudio, 2000);
      } else if (audioBeat) {
        clearInterval(audioBeat);
        audioBeat = null;
        presence.setTyping(false).catch(function () {});
      }
    }).observe(draft, { attributes: true, attributeFilter: ['hidden'] });
  }

  function stopTyping() {
    clearTimeout(typingStopTimer);
    // Tocar no microfone tira o foco do campo; isso não encerra o aviso de gravação.
    if (!isRecording()) presence.setTyping(false).catch(function () {});
  }

  function bindComposer() {
    var input = document.querySelector('[data-messages-composer-input]');
    if (!input || input.dataset.presenceBound === 'true') return;
    input.dataset.presenceBound = 'true';
    input.addEventListener('input', function () {
      if (!input.value.trim()) {
        clearTimeout(typingStopTimer);
        presence.setTyping(false).catch(function () {});
        return;
      }
      presence.setTyping(true).catch(function () {});
      clearTimeout(typingStopTimer);
      typingStopTimer = setTimeout(function () {
        presence.setTyping(false).catch(function () {});
      }, Number(config.messagesPresenceTypingTtlMs || 6000) - 500);
    });
    input.addEventListener('blur', stopTyping);
    var form = input.closest('form');
    if (form) {
      form.addEventListener('submit', stopTyping);
    }
  }

  document.addEventListener('visibilitychange', function () {
    presence.trackVisibility(document.visibilityState).catch(function () {});
  });
  document.addEventListener('click', function (event) {
    if (event.target && event.target.closest('.message-item')) scheduleReconcile();
  });

  function isRealtimeUi(node) {
    var element = node && (node.nodeType === 1 ? node : node.parentElement);
    return Boolean(element && typeof element.closest === 'function' && element.closest(REALTIME_UI));
  }

  function hasExternalDomMutation(records) {
    return Array.prototype.some.call(records || [], function (record) {
      if (isRealtimeUi(record.target)) return false;
      var changed = Array.from(record.addedNodes || []).concat(Array.from(record.removedNodes || []));
      return changed.length === 0 || changed.some(function (node) { return !isRealtimeUi(node); });
    });
  }

  function scheduleDomSync() {
    if (domSyncScheduled) return;
    domSyncScheduled = true;
    var schedule = window.requestAnimationFrame || function (callback) { return setTimeout(callback, 0); };
    schedule(function () {
      domSyncScheduled = false;
      if (document.body !== body || body.dataset.page !== 'mensagens') return;
      ensureUi();
      bindComposer();
      bindAudioDraft();
      // A render of the same thread does not change presence authority.
      // Auth state changes and explicit clicks retain their own reconcile path.
      if (conversationIdFromDom() !== activeConversationId) scheduleReconcile();
    });
  }

  var observer = new MutationObserver(function (records) {
    if (hasExternalDomMutation(records)) scheduleDomSync();
  });
  observer.observe(document.body, { childList: true, subtree: true });

  if (client && client.auth && typeof client.auth.onAuthStateChange === 'function') {
    client.auth.onAuthStateChange(scheduleReconcile);
  }

  window.addEventListener('pagehide', function () {
    clearTimeout(typingStopTimer);
    clearTimeout(refreshTimer);
    presence.disconnect();
  });

  window.DokeMessagesPresence = Object.freeze({
    reconnect: reconcile,
    disconnect: presence.disconnect,
    getStatus: presence.getStatus,
  });

  ensureUi();
  bindComposer();
  bindAudioDraft();
  reconcile();
}());
