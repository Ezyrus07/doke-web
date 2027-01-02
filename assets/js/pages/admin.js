/* Doke Admin Mock Panel
   Responsibility: admin/support controller for mock financial dispute operations. */
(function () {
  'use strict';

  var Doke = window.Doke || (window.Doke = {});
  var ADMIN_ROLES = ['admin', 'support'];
  var ACTIVE_DISPUTE_STATUSES = ['open', 'responded', 'under_review', 'contestacao_aberta', 'em_analise'];
  var root = document.querySelector('[data-admin-root]');
  var locked = document.querySelector('[data-admin-locked]');
  var dashboard = document.querySelector('[data-admin-dashboard]');
  var searchInput = document.querySelector('[data-admin-search]');
  var toast = document.querySelector('[data-admin-toast]');
  var withdrawModal = document.querySelector('[data-admin-withdraw-modal]');
  var withdrawReasonInput = document.querySelector('[data-admin-withdraw-reason]');
  var withdrawModalTitle = document.querySelector('[data-admin-withdraw-modal-title]');
  var withdrawModalCopy = document.querySelector('[data-admin-withdraw-modal-copy]');
  var withdrawModalSubmit = document.querySelector('[data-admin-withdraw-submit]');
  var verificationDialog = document.querySelector('[data-admin-verification-dialog]');
  var verificationReasonInput = document.querySelector('[data-admin-verification-reason]');
  var verificationRejectConfirm = document.querySelector('[data-admin-verification-reject-confirm]');
  var verificationReview = document.querySelector('[data-admin-verification-review]');
  var verificationReviewBody = document.querySelector('[data-admin-verification-review-body]');
  var verificationReviewTitle = document.querySelector('[data-admin-verification-review-title]');
  var verificationReviewDescription = document.querySelector('[data-admin-verification-review-description]');
  var verificationReviewApprove = document.querySelector('[data-admin-verification-review-approve]');
  var verificationReviewReject = document.querySelector('[data-admin-verification-review-reject]');
  var activeVerificationReviewId = '';
  var verificationObjectUrls = [];
  var pendingVerificationId = '';
  var searchQuery = '';
  var toastTimer = null;
  var loadPromise = null;
  var disputePollBusy = false;
  var disputeSignature = '';
  var accessPending = document.querySelector('[data-admin-access-pending]');
  var accessPendingTitle = document.querySelector('[data-admin-access-pending-title]');
  var accessPendingMessage = document.querySelector('[data-admin-access-pending-message]');
  var accessError = document.querySelector('[data-admin-access-error]');
  var accessErrorMessage = document.querySelector('[data-admin-access-error-message]');
  var accessRun = 0;
  var accessOperation = null;
  var accessOperationRoot = null;
  var ADMIN_LIFECYCLE_TIMEOUT_MS = 9000;
  var eventsBound = false;

  function experience() {
    return Doke.adminExperience || null;
  }

  function lifecycle() {
    return window.DokeNavigationLifecycle || Doke.navigationLifecycle || null;
  }

  function adminAccessService() {
    return Doke.services && Doke.services.adminAccess || null;
  }

  function refreshNodes() {
    root = document.querySelector('[data-admin-root]');
    locked = document.querySelector('[data-admin-locked]');
    dashboard = document.querySelector('[data-admin-dashboard]');
    searchInput = document.querySelector('[data-admin-search]');
    toast = document.querySelector('[data-admin-toast]');
    withdrawModal = document.querySelector('[data-admin-withdraw-modal]');
    withdrawReasonInput = document.querySelector('[data-admin-withdraw-reason]');
    withdrawModalTitle = document.querySelector('[data-admin-withdraw-modal-title]');
    withdrawModalCopy = document.querySelector('[data-admin-withdraw-modal-copy]');
    withdrawModalSubmit = document.querySelector('[data-admin-withdraw-submit]');
    verificationDialog = document.querySelector('[data-admin-verification-dialog]');
    verificationReasonInput = document.querySelector('[data-admin-verification-reason]');
    verificationRejectConfirm = document.querySelector('[data-admin-verification-reject-confirm]');
    verificationReview = document.querySelector('[data-admin-verification-review]');
    verificationReviewBody = document.querySelector('[data-admin-verification-review-body]');
    verificationReviewTitle = document.querySelector('[data-admin-verification-review-title]');
    verificationReviewDescription = document.querySelector('[data-admin-verification-review-description]');
    verificationReviewApprove = document.querySelector('[data-admin-verification-review-approve]');
    verificationReviewReject = document.querySelector('[data-admin-verification-review-reject]');
    accessPending = document.querySelector('[data-admin-access-pending]');
    accessPendingTitle = document.querySelector('[data-admin-access-pending-title]');
    accessPendingMessage = document.querySelector('[data-admin-access-pending-message]');
    accessError = document.querySelector('[data-admin-access-error]');
    accessErrorMessage = document.querySelector('[data-admin-access-error-message]');
  }

  function onAdminResize() {
    showAdminView();
  }

  function setAccessSurface(state, detail) {
    var next = String(state || 'guard-pending');
    var busy = ['guard-pending', 'loading', 'redirecting'].indexOf(next) >= 0;
    if (root) {
      root.dataset.viewState = next;
      root.setAttribute('aria-busy', busy ? 'true' : 'false');
      root.dataset.adminAccess = next === 'ready' ? 'allowed' : next === 'blocked' ? 'blocked' : 'pending';
    }
    if (accessPending) accessPending.hidden = !busy;
    if (accessPendingTitle) accessPendingTitle.textContent = next === 'loading' ? 'Preparando o painel administrativo' : next === 'redirecting' ? 'Redirecionando com segurança' : 'Validando acesso administrativo';
    if (accessPendingMessage) accessPendingMessage.textContent = next === 'loading' ? 'Acesso confirmado. Carregando os dados operacionais.' : next === 'redirecting' ? 'Sua conta não possui acesso a esta área.' : 'Confirmando sua sessão e permissões de suporte.';
    if (dashboard) dashboard.hidden = next !== 'ready';
    if (next === 'ready') {
      showAdminView();
      window.addEventListener('resize', onAdminResize);
    }
    if (locked) locked.hidden = next !== 'blocked';
    if (accessError) accessError.hidden = next !== 'error';
    if (accessErrorMessage && detail && detail.message) accessErrorMessage.textContent = detail.message;
    if (document.body) document.body.dataset.adminLifecycleState = next;
    if (next === 'error' && accessError) {
      window.requestAnimationFrame(function () { accessError.focus(); });
    }
  }

  function markPageBegin(source) {
    var api = lifecycle();
    if (api && api.page) api.page.begin({ page: 'admin', source: source || 'admin-controller' });
  }

  function markPageReady(detail) {
    var api = lifecycle();
    if (api && api.page) api.page.ready(Object.assign({ page: 'admin', source: 'admin-controller', hasItems: true }, detail || {}));
  }

  function markPageFailed(error) {
    var api = lifecycle();
    if (api && api.page) api.page.fail(error, { page: 'admin', source: 'admin-controller' });
  }

  function navigateTo(url, options) {
    var api = lifecycle();
    var go = api && api.navigation && api.navigation.go || Doke.navigation && Doke.navigation.go;
    if (typeof go !== 'function') return Promise.reject(new Error('Não foi possível abrir a página. Recarregue e tente de novo.'));
    return Promise.resolve(go(url, Object.assign({ source: 'admin-controller' }, options || {})));
  }

  function clean(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  function normalizeSearch(value) {
    return clean(value)
      .toLocaleLowerCase('pt-BR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function escapeHtml(value) {
    return clean(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatCurrency(value) {
    var amount = Number(value || 0);
    if (!Number.isFinite(amount)) amount = 0;
    return amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function formatDate(value) {
    var date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return 'Agora';
    return date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  function getCurrentUser() {
    var access = adminAccessService();
    return access && typeof access.getCurrentUser === 'function' ? access.getCurrentUser() : null;
  }

  function canUseAdmin(user) {
    var access = adminAccessService();
    return Boolean(access && typeof access.canUseAdmin === 'function' && access.canUseAdmin(user || getCurrentUser()));
  }

  function walletService() {
    return Doke.services && Doke.services.wallet || Doke.repositories && Doke.repositories.wallet || null;
  }

  function verificationService() {
    return Doke.services && Doke.services.professionalIdentityVerification || null;
  }

  function ordersRepository() {
    return Doke.repositories && Doke.repositories.orders || null;
  }

  function notificationsRepository() {
    return Doke.repositories && Doke.repositories.notifications || null;
  }

  function serviceModerationRepository() {
    return Doke.repositories && Doke.repositories.serviceModeration || null;
  }

  function listOrders() {
    var repository = ordersRepository();
    if (!repository) return [];
    if (typeof repository.listLocal === 'function') return repository.listLocal({ currentUser: false }) || [];
    if (typeof repository.readLocal === 'function') return repository.readLocal() || [];
    return [];
  }

  function listNotifications() {
    var repository = notificationsRepository();
    if (!repository || typeof repository.readLocal !== 'function') return [];
    return repository.readLocal() || [];
  }

  function listAuditEvents() {
    var wallet = walletService();
    if (!wallet || typeof wallet.listAuditEvents !== 'function') return Promise.resolve([]);
    return Promise.resolve(wallet.listAuditEvents({ currentUser: false })).then(function (items) {
      return Array.isArray(items) ? items : [];
    });
  }

  function listServiceModerationEvents() {
    var repository = serviceModerationRepository();
    if (!repository || typeof repository.listAuditEvents !== 'function') return Promise.resolve([]);
    return Promise.resolve(repository.listAuditEvents(20)).then(function (items) {
      return Array.isArray(items) ? items : [];
    });
  }

  function listTransactions() {
    var wallet = walletService();
    if (!wallet || typeof wallet.listTransactions !== 'function') return Promise.resolve([]);
    return Promise.resolve(wallet.listTransactions({ currentUser: false })).then(function (items) {
      return Array.isArray(items) ? items : [];
    });
  }

  function listDisputes() {
    var wallet = walletService();
    if (!wallet || typeof wallet.listDisputes !== 'function') return Promise.resolve([]);
    return Promise.resolve(wallet.listDisputes({ currentUser: false })).then(function (items) {
      return Array.isArray(items) ? items : [];
    });
  }

  function isActiveDispute(dispute) {
    return ACTIVE_DISPUTE_STATUSES.indexOf(clean(dispute && dispute.status)) >= 0;
  }

  function isBlockedTransaction(transaction) {
    var status = clean(transaction && transaction.status);
    var releaseStatus = clean(transaction && (transaction.releaseStatus || transaction.repasseStatus || transaction.disputeStatus));
    return status === 'held' || releaseStatus === 'contestacao' || releaseStatus === 'em_analise' || releaseStatus === 'contestado';
  }

  function isSearchMatch(values) {
    var query = normalizeSearch(searchQuery);
    if (!query) return true;
    var haystack = values.map(normalizeSearch).join(' ');
    return haystack.indexOf(query) >= 0;
  }

  function transactionByDispute(dispute, transactions) {
    return (transactions || []).find(function (transaction) {
      if (dispute.transactionId && String(transaction.id || '') === String(dispute.transactionId)) return true;
      if (dispute.orderId && String(transaction.orderId || '') === String(dispute.orderId)) return true;
      if (dispute.messageId && String(transaction.messageId || '') === String(dispute.messageId)) return true;
      return false;
    }) || null;
  }

  // A decisão vale para o pedido inteiro: proposta e cobranças extras somadas.
  function disputeTotal(dispute, transactions) {
    return (transactions || []).reduce(function (total, item) {
      var sameOrder = dispute.orderId && String(item.orderId || '') === String(dispute.orderId);
      if (!sameOrder || item.type === 'withdraw' || item.type === 'fee') return total;
      return total + Math.abs(Number(item.grossAmount || item.netAmount || item.amount) || 0);
    }, 0);
  }

  function orderByDispute(dispute, orders) {
    return (orders || []).find(function (order) {
      return String(order.id || '') === String(dispute.orderId || '');
    }) || null;
  }

  function statusLabel(value, resolution) {
    var status = clean(value);
    if (status === 'em_analise') return 'Em análise';
    if (status === 'contestacao_aberta') return 'Em contestação';
    if (status === 'open') return 'Nova contestação';
    if (status === 'responded') return 'Resposta recebida';
    if (status === 'released') return 'Repasse liberado';
    if (status === 'resolvida_profissional' || resolution === 'profissional') return 'Repasse liberado';
    if (status === 'resolvida_cliente' || status === 'reembolsado' || resolution === 'cliente') return 'Cliente reembolsado';
    if (status === 'held') return 'Em garantia';
    if (status === 'available') return 'Disponível';
    if (status === 'refunded') return 'Reembolsado';
    if (status === 'processing') return 'Processando';
    if (status === 'completed') return 'Concluído';
    if (status === 'submitted') return 'Enviada';
    if (status === 'under_review') return 'Em análise';
    if (status === 'verified') return 'Verificada';
    if (status === 'declined' || status === 'rejected') return 'Recusado';
    return clean(value) || 'Pendente';
  }

  function statusClass(value, resolution) {
    var status = clean(value);
    if (status === 'resolvida_profissional' || status === 'released' || resolution === 'profissional' || status === 'available' || status === 'completed' || status === 'verified') return 'admin-status admin-status--success';
    if (status === 'resolvida_cliente' || status === 'reembolsado' || resolution === 'cliente' || status === 'refunded' || status === 'declined' || status === 'rejected') return 'admin-status admin-status--danger';
    if (status === 'open' || status === 'responded' || status === 'contestacao_aberta' || status === 'em_analise' || status === 'held' || status === 'processing' || status === 'submitted' || status === 'under_review') return 'admin-status admin-status--warning';
    return 'admin-status';
  }

  function receiptUrl(transaction) {
    var id = clean(transaction && transaction.id);
    return id ? 'carteira.html?transaction=' + encodeURIComponent(id) + '&receipt=1' : '';
  }

  function setStat(name, value) {
    var node = document.querySelector('[data-admin-stat="' + name + '"]');
    if (!node) return;
    node.textContent = String(value || 0);
    node.hidden = !value;
  }


  function showAdminView() {
    if (window.Doke && window.Doke.ui && window.Doke.ui.adminViews) window.Doke.ui.adminViews.show();
  }

  function empty(label) {
    return '<div class="doke-empty-state doke-empty-state--compact"><p>' + escapeHtml(label) + '</p></div>';
  }

  function disputeEvidenceButton(orderId, uploaderId, path, label) {
    if (!orderId || !uploaderId || typeof path !== 'string') return '';
    var prefix = orderId + '/' + uploaderId + '/';
    if (!path.startsWith(prefix) || !/^[a-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(path.slice(prefix.length))) return '';
    return '<button class="doke-btn doke-btn--secondary doke-btn--sm" type="button" data-admin-dispute-evidence="' + escapeHtml(path) + '">' + escapeHtml(label) + '</button>';
  }

  async function openDisputeEvidence(button) {
    if (!canUseAdmin()) return;
    var finance = Doke.financeRepository;
    if (!finance?.downloadOrderEvidence) {
      showToast('Não foi possível abrir o anexo.');
      return;
    }
    button.disabled = true;
    var url;
    try {
      var photo = await finance.downloadOrderEvidence(button.dataset.adminDisputeEvidence);
      if (!button.isConnected) return;
      url = URL.createObjectURL(photo);
      await window.DokeChatDialog.open({
        title: 'Foto da disputa',
        bodyHtml: '<img alt="Foto enviada na disputa">',
        onMount: function (dialog) { dialog.querySelector('img').src = url; }
      });
    } catch (error) {
      showToast('Não foi possível abrir o anexo.');
    } finally {
      if (url) URL.revokeObjectURL(url);
      button.disabled = false;
    }
  }

  function renderDisputeHistory(dispute) {
    var events = Array.isArray(dispute.events) ? dispute.events : [];
    var labels = {
      opened: 'Contestação aberta',
      professional_responded: 'Profissional respondeu',
      under_review: 'Em análise',
      refunded: 'Cliente reembolsado',
      released: 'Repasse liberado'
    };
    var ids = '<dl class="admin-dispute__ids">'
      + '<div><dt>Pedido</dt><dd>' + escapeHtml(dispute.orderId || '—') + '</dd></div>'
      + '<div><dt>Pagamento</dt><dd>' + escapeHtml(dispute.paymentId || '—') + '</dd></div>'
      + '</dl>';
    var history = events.length ? '<ol class="admin-dispute__history">' + events.map(function (event) {
      var participant = event.actorId === dispute.clientId ? dispute.clientName || 'Cliente'
        : event.actorId === dispute.professionalId ? dispute.professionalName || 'Profissional' : 'Equipe Kontrat';
      return '<li><strong>' + escapeHtml(labels[event.type] || event.type) + '</strong> · '
        + escapeHtml(formatDate(event.createdAt)) + (participant ? ' · ' + escapeHtml(participant) : '')
        + (event.note ? '<p>' + escapeHtml(event.note) + '</p>' : '') + '</li>';
    }).join('') + '</ol>' : '';
    return '<details class="admin-dispute__more"><summary>Histórico e identificadores</summary>' + history + ids + '</details>';
  }

  function disputeContextButton(dispute, view, label) {
    return '<button class="doke-btn doke-btn--secondary doke-btn--sm" type="button" data-admin-dispute-view="'
      + view + '" data-dispute-id="' + escapeHtml(dispute.id) + '">' + label + '</button>';
  }

  function renderSupportSummary(tickets) {
    if (!tickets.length) return '<p>Nenhum atendimento vinculado a esta contestação.</p>';
    return '<ul class="admin-dispute__history">' + tickets.map(function (ticket) {
      var label = ticket.party === 'client' ? 'Cliente' : 'Profissional';
      return '<li><strong>' + label + '</strong> · ' + escapeHtml(window.KontratSupportTickets.mediationStatus(ticket.status) || ticket.status)
        + '<p><button class="doke-btn doke-btn--sm doke-btn--secondary" type="button" data-admin-dispute-ticket="'
        + escapeHtml(ticket.id) + '">Abrir atendimento · ' + label + '</button></p></li>';
    }).join('') + '</ul>';
  }

  function renderDisputeNotes(content, caseId, notes, isCurrent) {
    content.insertAdjacentHTML('beforeend', '<h3>Anotações internas</h3><ul class="admin-dispute__history" data-dispute-notes></ul>'
      + '<form><label>Nova anotação interna<textarea class="doke-system-dialog__input doke-textarea" rows="3" maxlength="2000" required></textarea></label>'
      + '<p class="doke-system-dialog__message" role="status"></p>'
      + '<button class="doke-btn doke-btn--primary" type="submit">Registrar anotação</button></form>');
    var list = content.querySelector('[data-dispute-notes]');
    var form = content.querySelector('form');
    var input = form.querySelector('textarea');
    var feedback = form.querySelector('[role="status"]');
    var send = form.querySelector('button');
    var paint = function (items) {
      list.innerHTML = items.length ? items.map(function (note) {
        return '<li><strong>' + escapeHtml(note.author_name || 'Equipe Kontrat') + '</strong> · '
          + escapeHtml(formatDate(note.created_at)) + '<p>' + escapeHtml(note.body) + '</p></li>';
      }).join('') : '<li>Nenhuma anotação registrada.</li>';
    };
    paint(notes);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (send.disabled || !input.value.trim() || !isCurrent()) return;
      send.disabled = true;
      try {
        await Doke.services.support.addDisputeNote(caseId, input.value);
        input.value = '';
        var refreshed = await Doke.services.support.listDisputeNotes(caseId);
        if (isCurrent()) paint(refreshed);
      } catch (error) {
        if (isCurrent()) feedback.textContent = window.KontratErrorText(error);
      } finally {
        send.disabled = false;
      }
    });
  }

  function renderDisputeProposals(proposals) {
    var status = { sent: 'Enviada', accepted: 'Aprovada', declined: 'Recusada', expired: 'Expirada', superseded: 'Substituída', draft: 'Rascunho' };
    if (!proposals?.length) return '<h3>Propostas</h3><p>Nenhuma proposta registrada.</p>';
    return '<h3>Propostas</h3><ol class="admin-dispute__history">' + proposals.map(function (proposal) {
      return '<li><strong>' + escapeHtml(status[proposal.status] || proposal.status) + (proposal.current ? ' · Vigente' : '')
        + '</strong> · ' + escapeHtml(formatCurrency(proposal.amountCents / 100)) + ' · ' + escapeHtml(formatDate(proposal.createdAt))
        + (proposal.description ? '<p>' + escapeHtml(proposal.description) + '</p>' : '')
        + (proposal.declineReason ? '<p>Justificativa da recusa: ' + escapeHtml(proposal.declineReason) + '</p>' : '') + '</li>';
    }).join('') + '</ol>';
  }

  function disputeParticipant(name, avatarUrl) {
    try {
      var url = new URL(avatarUrl, window.location.origin);
      if (avatarUrl && ['https:', 'http:'].includes(url.protocol)) {
        return '<img class="doke-avatar" src="' + escapeHtml(url.href) + '" width="24" height="24" alt="" loading="lazy"> ' + escapeHtml(name);
      }
    } catch (_) {}
    return escapeHtml(name);
  }

  async function openDisputeSupport(button, party) {
    if (!canDecideDispute() || button.disabled) return;
    button.disabled = true;
    try {
      var ticketId = await Doke.services.support.openDisputeTicket(button.dataset.disputeId, party);
      if (button.isConnected) await window.KontratSupportTickets.open(ticketId, { staff: true });
    } catch (error) {
      showToast(window.KontratErrorText(error));
    } finally {
      button.disabled = false;
    }
  }

  async function openDisputeContext(button) {
    var view = button.dataset.adminDisputeView;
    var allowed = view === 'support' ? canUseAdmin : canDecideDispute;
    if (!allowed()) return;
    var dialog = document.querySelector('[data-admin-dispute-context]');
    var content = dialog?.querySelector('[data-admin-dispute-context-content]');
    if (!content || dialog.open) return;
    var actorId = getCurrentUser()?.id;
    var titles = { order: 'Pedido da contestação', conversation: 'Conversa do pedido', receipt: 'Comprovantes do pagamento', support: 'Atendimentos da contestação' };
    dialog.querySelector('h2').textContent = titles[view];
    content.textContent = 'Carregando…';
    dialog.showModal();
    var closed = false;
    var unsubscribe = window.DokeAuth?.service?.onAuthChange?.(function () {
      if (dialog.open && (actorId !== getCurrentUser()?.id || !allowed())) dialog.close();
    });
    dialog.addEventListener('close', function () {
      closed = true;
      unsubscribe?.();
      content.replaceChildren();
      if (button.isConnected) button.focus({ preventScroll: true });
    }, { once: true });
    try {
      var caseId = button.dataset.disputeId;
      var isCurrent = function () { return !closed && dialog.open && actorId === getCurrentUser()?.id && allowed(); };
      var result = view === 'support' ? await Promise.all([
        Doke.services.support.listDisputeTickets(caseId), Doke.services.support.listDisputeNotes(caseId)
      ]) : await walletService().getDisputeContext(caseId, view);
      if (!isCurrent()) return;
      if (view === 'support') {
        content.innerHTML = renderSupportSummary(result[0]);
        renderDisputeNotes(content, caseId, result[1], isCurrent);
      } else if (view === 'order') {
        var order = result.order;
        content.innerHTML = '<h3>' + escapeHtml(order.title) + '</h3><p>Pedido ' + escapeHtml(order.id)
          + '</p><p>' + escapeHtml(formatDate(order.created_at)) + '</p><p>' + escapeHtml(order.description).replace(/\r?\n/g, '<br>') + '</p>'
          + renderDisputeProposals(result.proposals);
      } else if (view === 'conversation') {
        var messages = result.messages || [];
        content.innerHTML = messages.length ? '<p>Até 50 mensagens recentes vinculadas ao pedido.</p><ol class="admin-dispute__history">'
          + messages.map(function (message) {
            return '<li><strong>' + escapeHtml(message.author) + '</strong> · ' + escapeHtml(formatDate(message.createdAt))
              + '<p>' + escapeHtml(message.body || 'Mensagem sem texto').replace(/\r?\n/g, '<br>') + '</p></li>';
          }).join('') + '</ol>' : '<p>Nenhuma mensagem disponível para este caso.</p>';
      } else {
        var receipts = result.receipts || [];
        var payments = result.payments || [];
        var documents = receipts.length ? '<ul class="admin-dispute__history">' + receipts.map(function (receipt) {
          return '<li><strong>' + escapeHtml(receipt.code || 'Comprovante do pedido') + '</strong> · '
            + escapeHtml(formatDate(receipt.createdAt)) + '<p>Valor registrado: ' + escapeHtml(formatCurrency(receipt.grossAmount))
            + '</p><p>Taxa: ' + escapeHtml(formatCurrency(receipt.feeAmount)) + '</p><p>Valor líquido: '
            + escapeHtml(formatCurrency(receipt.netAmount)) + '</p></li>';
        }).join('') + '</ul>' : '<p>Nenhum comprovante emitido para o cliente neste pedido.</p>';
        content.innerHTML = documents + (payments.length ? '<h3>Registros de pagamento</h3><ul class="admin-dispute__history">'
          + payments.map(function (payment) {
            return '<li><strong>' + escapeHtml(statusLabel(payment.status)) + '</strong> · ' + escapeHtml(formatDate(payment.created_at))
              + '<p>Valor pago: ' + escapeHtml(formatCurrency(payment.charged_amount_cents / 100)) + '</p></li>';
          }).join('') + '</ul>' : '');
      }
    } catch (_) {
      if (!closed && dialog.open) content.textContent = 'Não foi possível carregar os dados. Feche a janela e tente novamente.';
    }
  }

  // Histórico do profissional: reembolsos por serviço que não aconteceu (o critério é o da avaliação).
  function missedServices(disputes, professionalId) {
    return professionalId ? disputes.filter(function (item) {
      return item.professionalId === professionalId && ['refunded', 'reembolsado'].indexOf(item.status) >= 0 && window.DokeReview.serviceDidNotHappen(item);
    }).length : 0;
  }

  function renderDispute(dispute, order, total, missed) {
    var title = clean(dispute.orderTitle) || clean(order && order.title) || clean(dispute.serviceTitle) || 'Pedido em análise';
    var peer = clean(dispute.clientName) || clean(order && (order.clientName || order.customerName)) || 'Nome indisponível';
    var pro = clean(dispute.professionalName) || clean(order && (order.professionalName || order.companyName)) || 'Nome indisponível';
    var amounts = dispute.paymentSummaryCents;
    var amount = amounts ? formatCurrency(amounts.paid / 100) : total ? formatCurrency(total) : '—';
    var finance = amounts ? [
      ['Taxas registradas', amounts.fees], [isActiveDispute(dispute) ? 'Repasse previsto' : 'Repasse', amounts.net],
      [isActiveDispute(dispute) ? 'Valor reembolsável' : 'Valor reembolsado', isActiveDispute(dispute) ? amounts.refundable : amounts.refunded]
    ].map(function (entry) {
      return '<div><dt>' + entry[0] + '</dt><dd>' + escapeHtml(formatCurrency(entry[1] / 100)) + '</dd></div>';
    }).join('') : '';
    // O profissional tem 48 horas para responder antes da equipe; serviço não realizado vem direto. O servidor também recusa.
    var answerBy = Date.parse(dispute.createdAt) + 48 * 3600000;
    var waiting = isActiveDispute(dispute) && !clean(dispute.responseText || dispute.professionalResponse)
      && dispute.reason !== 'Serviço não realizado' && (dispute.description || dispute.reasonCode) !== 'professional_absent' && answerBy > Date.now();
    var canResolve = isActiveDispute(dispute) && canDecideDispute() && !waiting;

    var report = clean(dispute.description);
    if (report === clean(dispute.reasonCode)) report = '';
    var decide = canResolve ? [
      '<span class="admin-dispute__test">Modo de teste</span>',
      '<button class="doke-btn doke-btn--danger doke-btn--sm" type="button" data-admin-dispute-resolve="cliente" data-dispute-id="' + escapeHtml(dispute.id) + '">Reembolsar cliente</button>',
      '<button class="doke-btn doke-btn--primary doke-btn--sm" type="button" data-admin-dispute-resolve="profissional" data-dispute-id="' + escapeHtml(dispute.id) + '">Liberar repasse</button>'
    ].join('') : '';

    return [
      '<article class="admin-list-item admin-dispute" data-admin-dispute-card data-dispute-id="' + escapeHtml(dispute.id) + '">',
        '<div class="admin-dispute__head">',
          '<div><h3 class="admin-list-item__title">' + escapeHtml(title) + '</h3><p class="admin-list-item__copy">' + escapeHtml(clean(dispute.reason) || 'Contestação financeira') + '</p></div>',
          '<span class="' + statusClass(dispute.status, dispute.resolution) + '">' + escapeHtml(statusLabel(dispute.status, dispute.resolution)) + '</span>',
        '</div>',
        '<dl class="admin-dispute__facts">',
          '<div><dt>Cliente</dt><dd>' + disputeParticipant(peer, dispute.clientAvatarUrl) + '</dd></div>',
          '<div><dt>Profissional</dt><dd>' + disputeParticipant(pro, dispute.professionalAvatarUrl) + '</dd></div>',
          missed ? '<div><dt>Serviços não feitos</dt><dd>' + missed + (missed === 1 ? ' reembolso' : ' reembolsos') + '</dd></div>' : '',
          '<div><dt>' + (amounts ? 'Valor pago' : 'Valor associado') + '</dt><dd>' + escapeHtml(amount) + '</dd></div>',
          finance,
          '<div><dt>Atualizado</dt><dd>' + escapeHtml(formatDate(dispute.updatedAt || dispute.createdAt)) + '</dd></div>',
        '</dl>',
        '<div class="admin-dispute__notes">',
          report ? '<p class="admin-dispute__note"><strong>Relato do cliente</strong>' + escapeHtml(report) + '</p>' : '',
          '<p class="admin-dispute__note"><strong>Resposta do profissional</strong>' + escapeHtml(clean(dispute.responseText || dispute.professionalResponse) || 'Ainda não enviada') + '</p>',
        '</div>',
        renderDisputeHistory(dispute),
        '<div class="admin-dispute__actions">',
          '<div class="admin-dispute__links">',
            canDecideDispute() ? disputeContextButton(dispute, 'order', 'Ver pedido') : '',
            canDecideDispute() ? disputeContextButton(dispute, 'conversation', 'Abrir conversa') : '',
            canDecideDispute() ? disputeContextButton(dispute, 'receipt', 'Ver comprovante') : '',
            canDecideDispute() ? disputeContextButton(dispute, 'support-client', 'Contatar cliente') : '',
            canDecideDispute() ? disputeContextButton(dispute, 'support-professional', 'Contatar profissional') : '',
            disputeContextButton(dispute, 'support', 'Ver atendimentos'),
            disputeEvidenceButton(dispute.orderId, dispute.clientId, dispute.metadata?.evidencePath, 'Abrir foto do cliente'),
            disputeEvidenceButton(dispute.orderId, dispute.professionalId, dispute.metadata?.responsePhotoPath, 'Abrir foto do profissional'),
          '</div>',
          decide ? '<div class="admin-dispute__decide">' + decide + '</div>' : '',
          waiting ? '<p class="admin-list-item__copy">Aguardando o profissional responder até ' + escapeHtml(formatDate(new Date(answerBy).toISOString())) + '.</p>' : '',
        '</div>',
      '</article>'
    ].join('');
  }

  function renderDisputes(disputes, transactions, orders) {
    var list = document.querySelector('[data-admin-disputes]');
    if (!list) return;
    disputeSignature = JSON.stringify(disputes);
    var filtered = disputes.filter(function (dispute) {
      var transaction = transactionByDispute(dispute, transactions);
      var order = orderByDispute(dispute, orders);
      return isSearchMatch([
        dispute.id,
        dispute.status,
        dispute.reason,
        dispute.report,
        dispute.responseText,
        dispute.orderTitle,
        dispute.clientName,
        dispute.professionalName,
        transaction && transaction.title,
        order && order.title,
        order && order.clientName,
        order && order.professionalName
      ]);
    });
    list.innerHTML = filtered.length
      ? filtered.map(function (dispute) { return renderDispute(dispute, orderByDispute(dispute, orders), disputeTotal(dispute, transactions), missedServices(disputes, dispute.professionalId)); }).join('')
      : empty('Nenhuma contestação encontrada para este filtro.');
  }

  function pollDisputes() {
    var actorId = getCurrentUser()?.id;
    if (!root?.isConnected || dashboard?.hidden || !actorId || !canUseAdmin()) return;
    if (disputePollBusy || loadPromise || !walletService()?.getWalletProviderStatus?.()?.walletApiActive) return;
    if (!root.querySelector('[data-admin-tab="disputes"][aria-pressed="true"]')) return;
    disputePollBusy = true;
    listDisputes().then(function (disputes) {
      if (JSON.stringify(disputes) === disputeSignature) return;
      return listTransactions().then(function (transactions) {
        if (!root?.isConnected || loadPromise || getCurrentUser()?.id !== actorId || !canUseAdmin()) return;
        updateStats(disputes, transactions);
        renderDisputes(disputes, transactions, listOrders());
      });
    }).catch(function () {
      // Leave the last confirmed list in place until the next read succeeds.
    }).finally(function () { disputePollBusy = false; });
  }

  function listVerifications() {
    var service = verificationService();
    if (!service || typeof service.listForReview !== 'function') return Promise.resolve([]);
    return Promise.resolve(service.listForReview()).then(function (items) { return Array.isArray(items) ? items : []; });
  }

  function verificationTypeLabel(value) {
    return String(value || '') === 'business' ? 'Pessoa jurídica' : 'Pessoa física';
  }

  function fileCount(payload) {
    payload = payload || {};
    return ['documentFront', 'documentBack', 'selfieDocument', 'proofOfAddress', 'businessDocument'].filter(function (key) { return Boolean(payload[key]); }).length;
  }

  function renderVerification(item) {
    var payload = item && item.payload || {};
    var status = clean(item && item.status);
    var canStart = status === 'submitted';
    var canDecide = status === 'submitted' || status === 'under_review';
    var summary = [[payload.city, payload.state].filter(Boolean).join(', '), formatDate(item.submittedAt || item.updatedAt)].filter(Boolean).join(' · ');
    var href = 'admin-verificacao.html?id=' + encodeURIComponent(item.id);
    return [
      '<article class="admin-list-item admin-list-item--verification" data-admin-verification-card data-verification-id="' + escapeHtml(item.id) + '">',
        '<div><h3 class="admin-list-item__title">' + escapeHtml(verificationTypeLabel(payload.verificationType)) + '</h3><p class="admin-list-item__copy">' + escapeHtml(summary) + '</p></div>',
        '<span class="' + statusClass(status) + '">' + escapeHtml(statusLabel(status)) + '</span>',
        canStart ? '<button class="doke-btn doke-btn--primary doke-btn--sm" type="button" data-admin-verification-action="start" data-verification-id="' + escapeHtml(item.id) + '">Iniciar análise</button>'
          : '<a class="doke-btn doke-btn--' + (canDecide ? 'primary' : 'ghost') + ' doke-btn--sm" href="' + href + '">' + (canDecide ? 'Abrir' : 'Ver') + '</a>',
      '</article>'
    ].join('');
  }

  function renderVerifications(items) {
    var list = document.querySelector('[data-admin-verifications]');
    if (!list) return;
    var filtered = items.filter(function (item) {
      var payload = item && item.payload || {};
      return isSearchMatch([item.id, item.userId, item.status, payload.verificationType, payload.city, payload.state, payload.taxIdLast4]);
    });
    list.innerHTML = filtered.length ? filtered.map(renderVerification).join('') : empty('Nenhuma verificação profissional encontrada.');
  }

  function releaseVerificationObjectUrls() {
    verificationObjectUrls.forEach(function (url) { try { URL.revokeObjectURL(url); } catch (_) {} });
    verificationObjectUrls = [];
  }

  function formatTaxId(value, type) {
    var digits = String(value || '').replace(/\D/g, '');
    if (type === 'business' && digits.length === 14) return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    if (digits.length === 11) return digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    return digits || 'Não informado';
  }

  function formatPostalCode(value) {
    var digits = String(value || '').replace(/\D/g, '');
    return digits.length === 8 ? digits.replace(/^(\d{5})(\d{3})$/, '$1-$2') : digits || 'Não informado';
  }

  function reviewField(label, value) {
    return '<div class="admin-verification-review__field"><span>' + escapeHtml(label) + '</span><strong>' + escapeHtml(value || 'Não informado') + '</strong></div>';
  }

  function evidencePreview(file, label) {
    if (!file) {
      return '<article class="admin-verification-evidence is-unavailable"><div><strong>' + escapeHtml(label) + '</strong><span>Arquivo não enviado.</span></div></article>';
    }
    var name = clean(file.fileName || 'Arquivo');
    var type = clean(file.type || '');
    var size = Number(file.size || 0);
    var meta = [name, size ? (size / 1024 / 1024).toFixed(2).replace('.', ',') + ' MB' : '', type].filter(Boolean).join(' · ');
    if (!(typeof Blob !== 'undefined' && file.blob instanceof Blob)) {
      return '<article class="admin-verification-evidence is-unavailable"><div><strong>' + escapeHtml(label) + '</strong><span>' + escapeHtml(meta || 'Metadados preservados') + '</span><p>O arquivo pertence a um envio anterior à persistência documental e não está disponível para pré-visualização.</p></div></article>';
    }
    var url = URL.createObjectURL(file.blob);
    verificationObjectUrls.push(url);
    var preview = type === 'application/pdf'
      ? '<iframe class="admin-verification-evidence__pdf" src="' + escapeHtml(url) + '" title="' + escapeHtml(label) + '"></iframe>'
      : '<img class="admin-verification-evidence__image" src="' + escapeHtml(url) + '" alt="' + escapeHtml(label) + '">';
    return '<article class="admin-verification-evidence"><div class="admin-verification-evidence__header"><div><strong>' + escapeHtml(label) + '</strong><span>' + escapeHtml(meta) + '</span></div><a class="doke-btn doke-btn--ghost doke-btn--sm" href="' + escapeHtml(url) + '" target="_blank" rel="noopener">Abrir arquivo</a></div>' + preview + '</article>';
  }

  function renderVerificationReview(verification) {
    var payload = verification && verification.payload || {};
    var business = payload.verificationType === 'business';
    var address = [payload.street, payload.number, payload.complement, payload.district, payload.city, payload.state].filter(Boolean).join(', ');
    var hasFullEvidence = ['documentFront', 'documentBack', 'selfieDocument', 'proofOfAddress'].some(function (key) {
      return payload[key] && typeof Blob !== 'undefined' && payload[key].blob instanceof Blob;
    });
    if (verificationReviewTitle) verificationReviewTitle.textContent = business ? 'Verificação de pessoa jurídica' : 'Verificação de pessoa física';
    if (verificationReviewDescription) verificationReviewDescription.textContent = 'Enviada em ' + formatDate(verification.submittedAt || verification.updatedAt) + ' · ' + statusLabel(verification.status);
    if (!verificationReviewBody) return;
    verificationReviewBody.innerHTML = [
      '<section class="admin-verification-review__section"><div class="admin-verification-review__section-heading"><span>Identificação</span><h3>Dados do titular</h3></div><div class="admin-verification-review__fields">',
        reviewField(business ? 'Razão social' : 'Nome legal', payload.legalName),
        reviewField(business ? 'CNPJ' : 'CPF', formatTaxId(payload.taxId || payload.taxIdLast4, payload.verificationType)),
        business ? reviewField('Responsável legal', payload.representativeName) : reviewField('Data de nascimento', payload.birthDate),
        reviewField('Tipo de documento', payload.documentType),
      '</div></section>',
      '<section class="admin-verification-review__section"><div class="admin-verification-review__section-heading"><span>Endereço</span><h3>Residência ou sede</h3></div><div class="admin-verification-review__fields">',
        reviewField('CEP', formatPostalCode(payload.postalCode)),
        reviewField('Endereço completo', address),
      '</div></section>',
      '<section class="admin-verification-review__section"><div class="admin-verification-review__section-heading"><span>Documentos</span><h3>Evidências enviadas</h3></div>',
        hasFullEvidence ? '' : '<div class="admin-verification-review__notice">Este registro não possui todos os binários porque foi enviado antes da implantação do armazenamento documental. Não aprove sem revisar os arquivos originais.</div>',
        '<div class="admin-verification-review__evidence-grid">',
          evidencePreview(payload.documentFront, 'Frente do documento'),
          evidencePreview(payload.documentBack, 'Verso do documento'),
          evidencePreview(payload.selfieDocument, 'Selfie de verificação'),
          evidencePreview(payload.proofOfAddress, 'Comprovante de endereço'),
          business ? evidencePreview(payload.businessDocument, 'Documento empresarial') : '',
        '</div>',
      '</section>',
      '<section class="admin-verification-review__section"><div class="admin-verification-review__section-heading"><span>Declarações</span><h3>Consentimentos</h3></div><div class="admin-verification-review__checks">',
        '<span class="' + (payload.truthConfirmed ? 'is-confirmed' : 'is-missing') + '">' + (payload.truthConfirmed ? '✓' : '!') + ' Autenticidade dos dados confirmada</span>',
        '<span class="' + (payload.consentAccepted ? 'is-confirmed' : 'is-missing') + '">' + (payload.consentAccepted ? '✓' : '!') + ' Processamento dos dados autorizado</span>',
      '</div></section>'
    ].join('');
    var canDecide = verification.status === 'under_review';
    if (verificationReviewApprove) verificationReviewApprove.hidden = !canDecide || !hasFullEvidence;
    if (verificationReviewReject) verificationReviewReject.hidden = !canDecide;
  }

  function closeVerificationReview() {
    activeVerificationReviewId = '';
    releaseVerificationObjectUrls();
    if (!verificationReview) return;
    if (typeof verificationReview.close === 'function' && verificationReview.open) verificationReview.close();
    else verificationReview.removeAttribute('open');
  }

  function openVerificationReview(verificationId) {
    var id = clean(verificationId);
    var service = verificationService();
    if (!id || !service || typeof service.getReviewDetail !== 'function' || !verificationReview) return Promise.reject(new Error('Detalhes da verificação indisponíveis.'));
    activeVerificationReviewId = id;
    releaseVerificationObjectUrls();
    if (verificationReviewBody) verificationReviewBody.innerHTML = '<div class="admin-verification-review__loading">Carregando dados e documentos...</div>';
    if (verificationReviewApprove) verificationReviewApprove.hidden = true;
    if (verificationReviewReject) verificationReviewReject.hidden = true;
    if (typeof verificationReview.showModal === 'function') verificationReview.showModal();
    else verificationReview.setAttribute('open', '');
    return service.getReviewDetail(id).then(function (verification) {
      if (activeVerificationReviewId !== id) return;
      renderVerificationReview(verification);
    }).catch(function (error) {
      if (verificationReviewBody) verificationReviewBody.innerHTML = '<div class="admin-verification-review__notice">' + escapeHtml(window.KontratErrorText(error, 'Não foi possível carregar a análise.')) + '</div>';
      throw error;
    });
  }

  function openVerificationRejectDialog(verificationId) {
    pendingVerificationId = clean(verificationId);
    if (!verificationDialog || !pendingVerificationId) return;
    if (verificationReasonInput) verificationReasonInput.value = '';
    if (typeof verificationDialog.showModal === 'function') verificationDialog.showModal();
    else verificationDialog.setAttribute('open', '');
    if (verificationReasonInput) verificationReasonInput.focus({ preventScroll: true });
  }

  function closeVerificationRejectDialog() {
    pendingVerificationId = '';
    if (!verificationDialog) return;
    if (typeof verificationDialog.close === 'function' && verificationDialog.open) verificationDialog.close();
    else verificationDialog.removeAttribute('open');
  }

  function runVerificationAction(action, verificationId, reason) {
    var service = verificationService();
    if (!service) return Promise.reject(new Error('Autoridade de verificação indisponível.'));
    if (action === 'start') return service.startReview(verificationId);
    if (action === 'approve') return service.approve(verificationId);
    if (action === 'reject') return service.reject(verificationId, reason);
    return Promise.reject(new Error('Ação de verificação inválida.'));
  }

  function resolveVerification(action, verificationId, reason) {
    if (!canUseAdmin()) return;
    var id = clean(verificationId);
    if (!id) return;
    var mutationKey = 'verification:' + id;
    var runtime = experience();
    if (runtime && runtime.isSubmitting(mutationKey)) return;
    var card = document.querySelector('[data-admin-verification-card][data-verification-id="' + CSS.escape(id) + '"]');
    var buttons = card ? Array.prototype.slice.call(card.querySelectorAll('button')) : [];
    buttons.forEach(function (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); });
    if (verificationRejectConfirm) { verificationRejectConfirm.disabled = true; verificationRejectConfirm.setAttribute('aria-busy', 'true'); }
    showToast(action === 'approve' ? 'Ativando perfil profissional...' : action === 'reject' ? 'Registrando rejeição...' : 'Iniciando análise...');
    var operation = function () {
      return Promise.resolve(runVerificationAction(action, id, reason)).then(function () {
        closeVerificationRejectDialog();
        if (action === 'approve' || action === 'reject') closeVerificationReview();
        if (runtime) runtime.invalidateRelated();
        showToast(action === 'approve' ? 'Verificação aprovada e perfil profissional ativado.' : action === 'reject' ? 'Verificação rejeitada com motivo registrado.' : 'Análise iniciada.');
        return loadAdminData(true);
      });
    };
    var promise = runtime ? runtime.runMutation(mutationKey, operation) : operation();
    promise.catch(function (error) { showToast(window.KontratErrorText(error, 'Não foi possível atualizar a verificação.')); }).finally(function () {
      buttons.forEach(function (button) { button.disabled = false; button.removeAttribute('aria-busy'); });
      if (verificationRejectConfirm) { verificationRejectConfirm.disabled = false; verificationRejectConfirm.removeAttribute('aria-busy'); }
    });
  }

  function paymentTypeLabel(transaction) {
    if (transaction.type === 'withdraw') return 'Saque';
    if (transaction.type === 'refund' || transaction.status === 'refunded') return 'Reembolso';
    if (transaction.status === 'held') return 'Pagamento em garantia';
    return 'Recebível';
  }

  function renderPayments(transactions) {
    var tbody = document.querySelector('[data-admin-payments]');
    if (!tbody) return;
    var items = transactions.filter(function (transaction) {
      return transaction.type !== 'fee' && isSearchMatch([
        transaction.id,
        transaction.title,
        transaction.description,
        transaction.status,
        transaction.releaseStatus,
        transaction.orderId,
        transaction.conversationId,
        transaction.reference
      ]);
    }).slice(0, 12);

    if (!items.length) {
      tbody.innerHTML = '<tr><td colspan="5">Nenhuma movimentação encontrada.</td></tr>';
      return;
    }

    tbody.innerHTML = items.map(function (transaction) {
      var receipt = receiptUrl(transaction);
      return [
        '<tr>',
          '<td><strong>' + escapeHtml(transaction.title || paymentTypeLabel(transaction)) + '</strong><br><span>' + escapeHtml(paymentTypeLabel(transaction)) + '</span></td>',
          '<td>' + escapeHtml(formatCurrency(transaction.netAmount != null ? transaction.netAmount : transaction.amount)) + '</td>',
          '<td><span class="' + statusClass(transaction.status || transaction.releaseStatus, transaction.releaseStatus) + '">' + escapeHtml(statusLabel(transaction.status || transaction.releaseStatus, transaction.releaseStatus)) + '</span></td>',
          '<td>Pedido: ' + escapeHtml(transaction.orderId || '—') + '<br>Ref.: ' + escapeHtml(transaction.reference || transaction.id || '—') + '</td>',
          '<td>' + (receipt ? '<a class="doke-btn doke-btn--ghost doke-btn--sm" href="' + escapeHtml(receipt) + '">Comprovante</a>' : '—') + '</td>',
        '</tr>'
      ].join('');
    }).join('');
  }

  function renderWithdraws(transactions) {
    var list = document.querySelector('[data-admin-withdraws]');
    if (!list) return;
    var withdraws = transactions.filter(function (transaction) {
      return transaction.type === 'withdraw' && isSearchMatch([
        transaction.title,
        transaction.destination,
        transaction.reference,
        transaction.status,
        transaction.note,
        transaction.adminReason
      ]);
    }).slice(0, 10);
    list.innerHTML = withdraws.length
      ? withdraws.map(function (transaction) {
        var status = clean(transaction.status || 'processing');
        var pending = status === 'processing';
        var amount = formatCurrency(transaction.amount || transaction.netAmount);
        var statusText = statusLabel(status);
        var supportActions = pending ? [
          '<span class="admin-support-label">Modo de teste</span>',
          '<button class="doke-btn doke-btn--primary doke-btn--sm" type="button" data-admin-withdraw-resolve="approve" data-transaction-id="' + escapeHtml(transaction.id) + '">Aprovar saque</button>',
          '<button class="doke-btn doke-btn--danger doke-btn--sm" type="button" data-admin-withdraw-resolve="decline" data-transaction-id="' + escapeHtml(transaction.id) + '">Recusar saque</button>'
        ].join('') : '';
        return [
          '<article class="admin-list-item" data-admin-withdraw-card data-transaction-id="' + escapeHtml(transaction.id) + '">',
            '<div class="admin-list-item__top"><div><h3 class="admin-list-item__title">' + escapeHtml(transaction.title || 'Saque solicitado') + '</h3><p class="admin-list-item__copy">' + escapeHtml(transaction.destination || transaction.method || 'Conta cadastrada') + '</p></div><span class="' + statusClass(status) + '">' + escapeHtml(statusText) + '</span></div>',
            '<div class="admin-list-item__row"><span>Valor: <strong>' + escapeHtml(amount) + '</strong></span><span>Solicitado: <strong>' + escapeHtml(formatDate(transaction.createdAt)) + '</strong></span></div>',
            '<p class="admin-list-item__copy">' + escapeHtml(transaction.note || (pending ? 'Aguardando decisão administrativa.' : 'Decisão administrativa registrada.')) + '</p>',
            transaction.adminReason ? '<p class="admin-list-item__copy">Motivo: ' + escapeHtml(transaction.adminReason) + '</p>' : '',
            '<div class="admin-list-item__actions"><a class="doke-btn doke-btn--ghost doke-btn--sm" href="' + escapeHtml(receiptUrl(transaction)) + '">Ver comprovante</a>' + supportActions + '</div>',
          '</article>'
        ].join('');
      }).join('')
      : empty('Nenhum saque encontrado para este filtro.');
  }


  function moderationEventLabel(value) {
    var labels = {
      version_submitted: 'Versão enviada para análise',
      version_resubmitted: 'Versão reenviada após ajustes',
      version_approved: 'Anúncio aprovado',
      changes_requested: 'Ajustes solicitados no anúncio',
      version_rejected: 'Versão do anúncio rejeitada',
      version_superseded: 'Versão substituída',
      listing_paused: 'Anúncio retirado temporariamente',
      listing_published: 'Anúncio publicado',
      listing_restored: 'Versão pública restaurada',
      listing_unpublished: 'Anúncio retirado do catálogo'
    };
    return labels[clean(value)] || clean(value).replace(/_/g, ' ');
  }

  function renderAudit(disputes, transactions, auditEvents, moderationEvents) {
    var list = document.querySelector('[data-admin-audit]');
    if (!list) return;
    var notifications = listNotifications();
    var events = [];
    (moderationEvents || []).slice(0, 16).forEach(function (event) {
      events.push({
        title: moderationEventLabel(event.eventType),
        body: [
          event.serviceTitle || 'Anúncio Kontrat',
          event.professionalName ? 'Profissional: ' + event.professionalName : '',
          event.actorName ? 'Responsável: ' + event.actorName : '',
          event.reason ? 'Motivo: ' + event.reason : ''
        ].filter(Boolean).join(' · '),
        date: event.occurredAt,
        targetUrl: event.targetUrl
      });
    });
    (auditEvents || []).slice(0, 12).forEach(function (event) {
      events.push({
        title: event.title || 'Decisão administrativa',
        body: [event.body, event.reason ? 'Motivo: ' + event.reason : '', event.actorName ? 'Responsável: ' + event.actorName : ''].filter(Boolean).join(' · '),
        date: event.updatedAt || event.createdAt,
        receiptUrl: event.receiptUrl,
        targetUrl: event.targetUrl
      });
    });
    disputes.slice(0, 6).forEach(function (dispute) {
      events.push({ title: 'Contestação ' + statusLabel(dispute.status, dispute.resolution), body: dispute.reason || dispute.id, date: dispute.updatedAt || dispute.createdAt });
    });
    transactions.slice(0, 6).forEach(function (transaction) {
      events.push({ title: paymentTypeLabel(transaction), body: transaction.note || transaction.description || transaction.reference, date: transaction.updatedAt || transaction.createdAt, receiptUrl: receiptUrl(transaction) });
    });
    notifications.slice(0, 6).forEach(function (notification) {
      events.push({ title: notification.title || 'Notificação', body: notification.body || notification.type, date: notification.createdAt, targetUrl: notification.targetUrl });
    });
    events.sort(function (a, b) { return new Date(b.date || 0) - new Date(a.date || 0); });
    events = events.filter(function (event) { return isSearchMatch([event.title, event.body]); }).slice(0, 10);

    list.innerHTML = events.length
      ? events.map(function (event) {
        var actions = [
          event.targetUrl ? '<a class="doke-btn doke-btn--ghost doke-btn--sm" href="' + escapeHtml(event.targetUrl) + '">Abrir vínculo</a>' : '',
          event.receiptUrl ? '<a class="doke-btn doke-btn--ghost doke-btn--sm" href="' + escapeHtml(event.receiptUrl) + '">Comprovante</a>' : ''
        ].filter(Boolean).join('');
        return '<article class="admin-list-item"><div class="admin-list-item__top"><div><h3 class="admin-list-item__title">' + escapeHtml(event.title) + '</h3><p class="admin-list-item__copy">' + escapeHtml(event.body) + '</p></div><span class="admin-status">' + escapeHtml(formatDate(event.date)) + '</span></div>' + (actions ? '<div class="admin-list-item__actions">' + actions + '</div>' : '') + '</article>';
      }).join('')
      : empty('Nenhum evento recente encontrado.');
  }


  function updateStats(disputes, transactions) {
    var activeDisputes = disputes.filter(isActiveDispute).length;
    var held = transactions.filter(function (transaction) { return transaction.status === 'held'; }).length;
    var blocked = transactions.filter(isBlockedTransaction).length;
    var withdraws = transactions.filter(function (transaction) { return transaction.type === 'withdraw' && transaction.status === 'processing'; }).length;
    // A aba conta serviços e produtos; cada botão de dentro conta o seu.
    setStat('dispute-services', activeDisputes);
    setStat('disputes', activeDisputes + document.querySelectorAll('[data-admin-product-cases] article').length);
    setStat('held', held);
    setStat('blocked', blocked);
    setStat('withdraws', withdraws);
  }

  function showToast(message) {
    if (!toast) return;
    toast.textContent = clean(message);
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.hidden = true;
    }, 2600);
  }


  function getAdminActorPayload() {
    var user = getCurrentUser() || {};
    return {
      actorId: clean(user.id || ''),
      actorRole: clean(user.role || user.type || 'support'),
      actorName: clean(user.name || user.displayName || user.firstName || 'Suporte Kontrat')
    };
  }

  function closeWithdrawModal() {
    if (!withdrawModal) return;
    withdrawModal.hidden = true;
    withdrawModal.classList.remove('is-active');
    withdrawModal.setAttribute('aria-hidden', 'true');
    withdrawModal.dataset.transactionId = '';
    withdrawModal.dataset.adminWithdrawAction = '';
    withdrawModal.dataset.disputeId = '';
    withdrawModal.dataset.disputeResolution = '';
    if (withdrawReasonInput) withdrawReasonInput.value = '';
  }

  function openWithdrawModal(button) {
    if (!button || !withdrawModal) return;
    var action = clean(button.dataset.adminWithdrawResolve || 'approve');
    var transactionId = clean(button.dataset.transactionId || '');
    if (!transactionId) return;
    withdrawModal.dataset.transactionId = transactionId;
    withdrawModal.dataset.adminWithdrawAction = action;
    var isDecline = action === 'decline';
    if (withdrawModalTitle) withdrawModalTitle.textContent = isDecline ? 'Recusar saque' : 'Aprovar saque';
    if (withdrawModalCopy) withdrawModalCopy.textContent = isDecline
      ? 'Informe um motivo curto para registrar a recusa no histórico.'
      : 'Modo de teste: aprovar conclui o saque sem movimentar dinheiro.';
    if (withdrawReasonInput) {
      withdrawReasonInput.required = isDecline;
      withdrawReasonInput.placeholder = isDecline ? 'Ex.: Dados bancários inconsistentes.' : 'Observação opcional para auditoria.';
    }
    if (withdrawModalSubmit) withdrawModalSubmit.textContent = isDecline ? 'Recusar saque' : 'Aprovar saque';
    withdrawModal.hidden = false;
    withdrawModal.classList.add('is-active');
    withdrawModal.setAttribute('aria-hidden', 'false');
    if (withdrawReasonInput) withdrawReasonInput.focus({ preventScroll: true });
  }

  function canDecideDispute() {
    return window.Doke?.permissions?.canResolveDispute?.(getCurrentUser()) === true;
  }

  function openDisputeModal(button) {
    if (!button || !withdrawModal || !canDecideDispute()) return;
    var disputeId = clean(button.dataset.disputeId);
    var resolution = clean(button.dataset.adminDisputeResolve);
    if (!disputeId || !resolution) return;
    withdrawModal.dataset.disputeId = disputeId;
    withdrawModal.dataset.disputeResolution = resolution;
    withdrawModal.dataset.transactionId = '';
    withdrawModal.dataset.adminWithdrawAction = '';
    if (withdrawModalTitle) withdrawModalTitle.textContent = resolution === 'cliente' ? 'Reembolsar cliente' : 'Liberar repasse';
    if (withdrawModalCopy) withdrawModalCopy.textContent = 'Confira o caso e informe a justificativa da decisão. Ela ficará registrada no histórico.';
    if (withdrawReasonInput) {
      withdrawReasonInput.required = true;
      withdrawReasonInput.placeholder = 'Descreva por que esta decisão foi tomada.';
    }
    if (withdrawModalSubmit) withdrawModalSubmit.textContent = 'Confirmar decisão';
    withdrawModal.hidden = false;
    withdrawModal.classList.add('is-active');
    withdrawModal.setAttribute('aria-hidden', 'false');
    if (withdrawReasonInput) withdrawReasonInput.focus({ preventScroll: true });
  }

  function resolveWithdrawFromModal() {
    if (!withdrawModal || !canUseAdmin()) return;
    if (withdrawModal.dataset.disputeId) {
      resolveDispute(withdrawModal.dataset.disputeId, withdrawModal.dataset.disputeResolution, clean(withdrawReasonInput && withdrawReasonInput.value));
      return;
    }
    var wallet = walletService();
    if (!wallet || typeof wallet.resolveWithdraw !== 'function') {
      showToast('Ainda não dá para decidir saques por aqui.');
      return;
    }
    var transactionId = clean(withdrawModal.dataset.transactionId || '');
    var action = clean(withdrawModal.dataset.adminWithdrawAction || 'approve');
    var reason = clean(withdrawReasonInput && withdrawReasonInput.value);
    if (!transactionId) return;
    if (action === 'decline' && !reason) {
      showToast('Informe o motivo da recusa.');
      if (withdrawReasonInput) withdrawReasonInput.focus({ preventScroll: true });
      return;
    }
    var mutationKey = 'withdraw:' + transactionId;
    var runtime = experience();
    if (runtime && runtime.isSubmitting(mutationKey)) return;
    if (withdrawModalSubmit) {
      withdrawModalSubmit.disabled = true;
      withdrawModalSubmit.setAttribute('aria-busy', 'true');
    }
    showToast(action === 'decline' ? 'Recusando saque...' : 'Aprovando saque...');
    var operation = function () {
      return Promise.resolve(wallet.resolveWithdraw(Object.assign({ transactionId: transactionId, action: action, reason: reason }, getAdminActorPayload()))).then(function (result) {
        if (!result || (!result.id && !result.transactionId && !result.action)) {
          throw new Error('A autoridade financeira não confirmou a decisão do saque.');
        }
        if (runtime) runtime.invalidateRelated();
        closeWithdrawModal();
        showToast(result.action === 'declined' ? 'Saque recusado e auditado.' : 'Saque aprovado e concluído.');
        return loadAdminData(true);
      });
    };
    var promise = runtime ? runtime.runMutation(mutationKey, operation) : operation();
    promise.catch(function (error) {
      showToast(window.KontratErrorText(error, 'Não foi possível resolver o saque.'));
    }).finally(function () {
      if (withdrawModalSubmit) {
        withdrawModalSubmit.disabled = false;
        withdrawModalSubmit.removeAttribute('aria-busy');
      }
    });
  }

  function loadAdminData(force) {
    if (loadPromise && !force) return loadPromise;
    var runtime = experience();
    if (runtime) runtime.startLoad();

    var orders = listOrders();
    var failures = [];
    var state = {
      verifications: [],
      disputes: [],
      transactions: [],
      auditEvents: [],
      moderationEvents: []
    };

    function trackFailure(scope, error) {
      failures.push({ scope: scope, error: error });
      return [];
    }

    var verificationsTask = listVerifications().then(function (items) {
      state.verifications = items;
      setStat('verifications', items.filter(function (item) {
        return ['submitted', 'under_review'].indexOf(item.status) >= 0;
      }).length);
      renderVerifications(items);
      return items;
    }).catch(function (error) {
      renderVerifications([]);
      return trackFailure('verificações', error);
    });

    var disputesTask = listDisputes().then(function (items) {
      state.disputes = items;
      return items;
    }).catch(function (error) {
      return trackFailure('contestações', error);
    });

    var transactionsTask = listTransactions().then(function (items) {
      state.transactions = items;
      renderPayments(items);
      renderWithdraws(items);
      return items;
    }).catch(function (error) {
      renderPayments([]);
      renderWithdraws([]);
      return trackFailure('pagamentos', error);
    });

    var auditTask = listAuditEvents().then(function (items) {
      state.auditEvents = items;
      return items;
    }).catch(function (error) {
      return trackFailure('auditoria financeira', error);
    });

    var moderationAuditTask = listServiceModerationEvents().then(function (items) {
      state.moderationEvents = items;
      return items;
    }).catch(function (error) {
      return trackFailure('auditoria de anúncios', error);
    });

    var disputesRenderTask = Promise.all([disputesTask, transactionsTask]).then(function (result) {
      updateStats(result[0], result[1]);
      renderDisputes(result[0], result[1], orders);
    });

    var auditRenderTask = Promise.all([disputesTask, transactionsTask, auditTask, moderationAuditTask]).then(function (result) {
      renderAudit(result[0], result[1], result[2], result[3]);
    });

    loadPromise = Promise.all([
      verificationsTask,
      transactionsTask,
      disputesRenderTask,
      auditRenderTask
    ]).then(function () {
      if (failures.length === 5) {
        var fatal = failures[0] && failures[0].error || new Error('Não foi possível carregar o admin.');
        if (runtime) runtime.fail(fatal);
        throw fatal;
      }
      if (runtime) runtime.finishLoad();
      if (failures.length) {
        showToast('Parte do painel não pôde ser atualizada: ' + failures.map(function (item) { return item.scope; }).join(', ') + '.');
      }
      return state;
    }).catch(function (error) {
      if (runtime) runtime.fail(error);
      showToast(window.KontratErrorText(error, 'Não foi possível carregar o admin.'));
      throw error;
    }).finally(function () {
      loadPromise = null;
    });

    return loadPromise;
  }

  function resolveDispute(disputeId, resolution, reason) {
    if (!canUseAdmin()) return;
    var wallet = walletService();
    if (!wallet || typeof wallet.resolveDispute !== 'function') {
      showToast('Ainda não dá para decidir isso por aqui.');
      return;
    }
    if (!disputeId || !resolution) return;
    if (!reason) {
      showToast('Informe a justificativa da decisão.');
      if (withdrawReasonInput) withdrawReasonInput.focus({ preventScroll: true });
      return;
    }
    var mutationKey = 'dispute:' + disputeId;
    var runtime = experience();
    if (runtime && runtime.isSubmitting(mutationKey)) return;

    var card = document.querySelector('[data-admin-dispute-card][data-dispute-id="' + disputeId + '"]');
    var buttons = card ? Array.prototype.slice.call(card.querySelectorAll('button')) : [];
    buttons.forEach(function (item) { item.disabled = true; item.setAttribute('aria-busy', 'true'); });
    if (withdrawModalSubmit) { withdrawModalSubmit.disabled = true; withdrawModalSubmit.setAttribute('aria-busy', 'true'); }
    showToast(resolution === 'cliente' ? 'Reembolsando cliente...' : 'Liberando repasse...');

    var operation = function () {
      return Promise.resolve(wallet.resolveDispute(Object.assign({ disputeId: disputeId, resolution: resolution, reason: reason }, getAdminActorPayload()))).then(function (result) {
        if (!result || (!result.id && !result.disputeId && !result.status && !result.resolution)) {
          throw new Error('A autoridade financeira não confirmou a resolução da contestação.');
        }
        if (runtime) runtime.invalidateRelated();
        closeWithdrawModal();
        showToast(resolution === 'cliente' ? 'Contestação encerrada. Cliente reembolsado.' : 'Contestação encerrada. Repasse liberado.');
        return loadAdminData(true);
      });
    };
    var promise = runtime ? runtime.runMutation(mutationKey, operation) : operation();
    promise.catch(function (error) {
      showToast(window.KontratErrorText(error, 'Não foi possível concluir a análise.'));
    }).finally(function () {
      buttons.forEach(function (item) { item.disabled = false; item.removeAttribute('aria-busy'); });
      if (withdrawModalSubmit) { withdrawModalSubmit.disabled = false; withdrawModalSubmit.removeAttribute('aria-busy'); }
    });
  }

  function withAdminTimeout(operation, message) {
    var timer = null;
    return Promise.race([
      Promise.resolve(operation),
      new Promise(function (_, reject) {
        timer = window.setTimeout(function () {
          reject(new Error(message || 'A operação administrativa demorou mais do que o esperado.'));
        }, ADMIN_LIFECYCLE_TIMEOUT_MS);
      })
    ]).finally(function () {
      if (timer) window.clearTimeout(timer);
    });
  }

  function updateAccess() {
    refreshNodes();
    var activeRoot = root;
    if (!activeRoot) return Promise.resolve(null);
    if (accessOperation && accessOperationRoot === activeRoot) return accessOperation;

    var runId = ++accessRun;
    var access = adminAccessService();
    setAccessSurface('guard-pending');
    markPageBegin('admin-access-guard');

    if (!access || typeof access.guardPage !== 'function') {
      var unavailable = new Error('O serviço de acesso administrativo não está disponível.');
      setAccessSurface('error', { message: unavailable.message });
      markPageFailed(unavailable);
      return Promise.resolve(null);
    }

    accessOperationRoot = activeRoot;
    accessOperation = withAdminTimeout(access.guardPage({
      name: 'admin-dashboard-access',
      source: 'admin.html',
      deniedRedirect: 'pedidos.html',
      loginRedirect: 'auth/login.html'
    }), 'A validação do acesso administrativo demorou mais do que o esperado.').then(function (result) {
      if (runId !== accessRun || !activeRoot.isConnected || root !== activeRoot) return null;
      if (!result || result.allowed !== true) {
        setAccessSurface(result && result.redirecting ? 'redirecting' : 'blocked');
        return null;
      }

      setAccessSurface('loading');
      return withAdminTimeout(loadAdminData(), 'O carregamento do painel administrativo demorou mais do que o esperado.').then(function (state) {
        if (runId !== accessRun || !activeRoot.isConnected || root !== activeRoot) return state;
        setAccessSurface('ready');
        markPageReady();
        return state;
      });
    }).catch(function (error) {
      if (runId !== accessRun || !activeRoot.isConnected || root !== activeRoot) return null;
      console.error('[Doke][admin] Falha no lifecycle administrativo', error);
      setAccessSurface('error', {
        message: error && error.message ? error.message : 'Não foi possível validar o acesso administrativo.'
      });
      markPageFailed(error);
      return null;
    }).finally(function () {
      if (accessOperationRoot === activeRoot) {
        accessOperation = null;
        accessOperationRoot = null;
      }
    });

    return accessOperation;
  }

  function bind() {
    document.addEventListener('click', function (event) {
      var accessRetry = event.target.closest('[data-admin-access-retry]');
      if (accessRetry) {
        event.preventDefault();
        updateAccess();
        return;
      }

      var reviewLink = event.target.closest('a[href^="admin-verificacao.html"]');
      if (reviewLink) {
        event.preventDefault();
        navigateTo(reviewLink.getAttribute('href'), {
          source: 'admin-verification-open',
          forceDocument: true
        }).catch(function (error) {
          showToast(window.KontratErrorText(error, 'Não foi possível abrir a análise.'));
        });
        return;
      }

      var verificationOpen = event.target.closest('[data-admin-verification-open]');
      if (verificationOpen) {
        event.preventDefault();
        openVerificationReview(verificationOpen.dataset.verificationId).catch(function (error) { showToast(window.KontratErrorText(error, 'Não foi possível abrir a análise.')); });
        return;
      }

      var verificationReviewClose = event.target.closest('[data-admin-verification-review-close]');
      if (verificationReviewClose) {
        event.preventDefault();
        closeVerificationReview();
        return;
      }

      var verificationReviewApproveButton = event.target.closest('[data-admin-verification-review-approve]');
      if (verificationReviewApproveButton) {
        event.preventDefault();
        resolveVerification('approve', activeVerificationReviewId);
        return;
      }

      var verificationReviewRejectButton = event.target.closest('[data-admin-verification-review-reject]');
      if (verificationReviewRejectButton) {
        event.preventDefault();
        var reviewId = activeVerificationReviewId;
        closeVerificationReview();
        openVerificationRejectDialog(reviewId);
        return;
      }

      var verificationButton = event.target.closest('[data-admin-verification-action]');
      if (verificationButton) {
        event.preventDefault();
        var verificationAction = clean(verificationButton.dataset.adminVerificationAction);
        var verificationId = clean(verificationButton.dataset.verificationId);
        if (verificationAction === 'start') {
          var service = verificationService();
          var runtime = experience();
          var operation = function () {
            return service.startReview(verificationId).then(function () {
              if (runtime) runtime.invalidateRelated();
              return navigateTo('admin-verificacao.html?id=' + encodeURIComponent(verificationId), {
                source: 'admin-verification-start',
                forceDocument: true
              });
            });
          };
          var promise = runtime ? runtime.runMutation('verification:' + verificationId, operation) : operation();
          promise.catch(function (error) { showToast(window.KontratErrorText(error, 'Não foi possível iniciar a análise.')); });
        } else if (verificationAction === 'reject') openVerificationRejectDialog(verificationId);
        else resolveVerification(verificationAction, verificationId);
        return;
      }

      var verificationDialogClose = event.target.closest('[data-admin-verification-dialog-close]');
      if (verificationDialogClose) {
        event.preventDefault();
        closeVerificationRejectDialog();
        return;
      }

      var verificationReject = event.target.closest('[data-admin-verification-reject-confirm]');
      if (verificationReject) {
        event.preventDefault();
        var reason = clean(verificationReasonInput && verificationReasonInput.value);
        if (reason.length < 10) {
          showToast('Informe um motivo com pelo menos 10 caracteres.');
          if (verificationReasonInput) verificationReasonInput.focus({ preventScroll: true });
          return;
        }
        resolveVerification('reject', pendingVerificationId, reason);
        return;
      }

      var supportTicket = event.target.closest('[data-admin-dispute-ticket]');
      if (supportTicket) {
        event.preventDefault();
        supportTicket.closest('dialog')?.close();
        window.KontratSupportTickets.open(supportTicket.dataset.adminDisputeTicket, { staff: true }).catch(window.KontratSupportTickets.showError);
        return;
      }
      var caseButton = event.target.closest('[data-admin-dispute-view]');
      if (caseButton) {
        event.preventDefault();
        if (caseButton.dataset.adminDisputeView === 'support-client') {
          openDisputeSupport(caseButton, 'client');
          return;
        }
        if (caseButton.dataset.adminDisputeView === 'support-professional') {
          openDisputeSupport(caseButton, 'professional');
          return;
        }
        openDisputeContext(caseButton);
        return;
      }
      var evidenceButton = event.target.closest('[data-admin-dispute-evidence]');
      if (evidenceButton) {
        event.preventDefault();
        openDisputeEvidence(evidenceButton);
        return;
      }

      var resolveButton = event.target.closest('[data-admin-dispute-resolve]');
      if (resolveButton) {
        event.preventDefault();
        openDisputeModal(resolveButton);
        return;
      }

      var withdrawButton = event.target.closest('[data-admin-withdraw-resolve]');
      if (withdrawButton) {
        event.preventDefault();
        openWithdrawModal(withdrawButton);
        return;
      }

      var withdrawClose = event.target.closest('[data-admin-withdraw-close]');
      if (withdrawClose) {
        event.preventDefault();
        closeWithdrawModal();
        return;
      }

      var withdrawSubmit = event.target.closest('[data-admin-withdraw-submit]');
      if (withdrawSubmit) {
        event.preventDefault();
        resolveWithdrawFromModal();
        return;
      }

    });

    document.addEventListener('input', function (event) {
      var input = event.target.closest('[data-admin-search]');
      if (!input) return;
      searchInput = input;
      searchQuery = input.value || '';
      if (canUseAdmin()) loadAdminData().catch(function () {});
    });

    document.addEventListener('doke:auth-session-change', function () {
      updateAccess().catch(function () {});
    });
    document.addEventListener('doke:wallet-dispute-resolved', function () { loadAdminData(true).catch(function () {}); });
    document.addEventListener('doke:wallet-dispute-opened', function () { loadAdminData(true).catch(function () {}); });
    document.addEventListener('doke:wallet-dispute-responded', function () { loadAdminData(true).catch(function () {}); });
    document.addEventListener('doke:wallet-withdraw-requested', function () { loadAdminData(true).catch(function () {}); });
    document.addEventListener('doke:wallet-withdraw-completed', function () { loadAdminData(true).catch(function () {}); });
    document.addEventListener('doke:wallet-withdraw-resolved', function () { loadAdminData(true).catch(function () {}); });
    document.addEventListener('doke:professional-verification-submitted', function () { loadAdminData(true).catch(function () {}); });
    document.addEventListener('doke:professional-verification-approved', function () { loadAdminData(true).catch(function () {}); });
    document.addEventListener('doke:professional-verification-rejected', function () { loadAdminData(true).catch(function () {}); });
  }

  function init() {
    refreshNodes();
    if (!root) return;
    Doke.initAdminServiceModeration?.();
    if (!eventsBound) {
      bind();
      window.setInterval(pollDisputes, 8000);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) pollDisputes(); });
      eventsBound = true;
    }
    return updateAccess();
  }

  window.DokeInitAdmin = init;

  function bootstrap() {
    Promise.resolve(init()).catch(function (error) {
      console.error('[Doke][admin] Falha na inicialização', error);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
  } else {
    bootstrap();
  }
})();
