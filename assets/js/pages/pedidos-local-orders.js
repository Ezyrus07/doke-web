/* Doke pedidos local orders
   Responsibility: render locally-created order cards before pedidos page controllers read DOM. */
(function () {
  'use strict';

  var Doke = window.Doke || (window.Doke = {});
  var accessGranted = false;
  var acceptCommandKeys = new Map();
  var renderVersion = 0;
  var renderedAuthority = '';
  var loadedOrders = [];
  var pendingStatus = new Map();
  // Last confirmed list, kept only for this tab and only for the same account
  // and role, so the page can paint before the server answers again.
  var SNAPSHOT_KEY = 'doke.orders.last-list.v1';

  function readSnapshot(authority) {
    try {
      var saved = JSON.parse(window.sessionStorage.getItem(SNAPSHOT_KEY) || 'null');
      return saved && saved.authority === authority && Array.isArray(saved.orders) ? saved.orders : [];
    } catch (error) {
      return [];
    }
  }

  function writeSnapshot(authority, orders) {
    try {
      if (orders && orders.length) window.sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ authority: authority, orders: orders }));
      else window.sessionStorage.removeItem(SNAPSHOT_KEY);
    } catch (error) { /* storage unavailable: the page just loads from the server */ }
  }

  var CARD_ICONS = {
    receipt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5h10v15H7z"></path><path d="M9.5 9.5h5"></path><path d="M9.5 13h5"></path></svg>'
  };

  function escapeHtml(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function createDomId(value) {
    return String(value || 'order')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'order';
  }

  function formatCreatedAt(value) {
    if (!value) return 'Solicitado agora';
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Solicitado agora';
    return 'Solicitado em ' + new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit'
    }).format(date);
  }

  function getProgressDate(value) {
    var date = value ? new Date(value) : new Date();
    if (Number.isNaN(date.getTime())) date = new Date();
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit'
    }).format(date);
  }

  function getCurrentUser() {
    try {
      if (Doke.session && typeof Doke.session.getCurrentUser === 'function') {
        var sessionUser = Doke.session.getCurrentUser();
        if (sessionUser) return sessionUser;
      }
      if (window.DokeAuth && window.DokeAuth.service && typeof window.DokeAuth.service.getCurrentUser === 'function') {
        return window.DokeAuth.service.getCurrentUser() || null;
      }
    } catch (error) {
      return null;
    }
    return null;
  }

  function getInitials(value) {
    return String(value || 'Kontrat')
      .trim()
      .replace(/^@+/, '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(function (part) { return part.charAt(0).toUpperCase(); })
      .join('') || 'K';
  }

  function isDemoProfessional(user) {
    return Boolean(user && user.role === 'professional' && String(user.id) === 'user_profissional_demo');
  }

  function isProfessionalView(order) {
    var user = getCurrentUser();
    if (!user || !user.id || user.role !== 'professional') return false;
    if (String(user.id) === String(order.professionalId || order.providerId)) return true;
    return isDemoProfessional(user) && Boolean(order && order.id && (order.clientId || order.serviceId));
  }

  function normalizeStatusToken(value) {
    var normalized = String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');
    var stateMachine = Doke.services && Doke.services.orders && Doke.services.orders.stateMachine;
    if (stateMachine && typeof stateMachine.normalizeStatus === 'function') return stateMachine.normalizeStatus(normalized);
    if (normalized === 'conversation') return 'accepted';
    if (normalized === 'responded') return 'quoted';
    return normalized;
  }

  function canTransitionOrder(order, nextStatus) {
    var user = getCurrentUser();
    var stateMachine = Doke.services && Doke.services.orders && Doke.services.orders.stateMachine;
    if (!order || !user || !user.id) return false;
    if (stateMachine && typeof stateMachine.canTransition === 'function') {
      return stateMachine.canTransition(order, nextStatus, user);
    }

    var currentStatus = normalizeStatusToken(order.status || 'pending');
    var targetStatus = normalizeStatusToken(nextStatus);
    if (user.role === 'professional' && isProfessionalView(order)) {
      return currentStatus === 'pending' && (targetStatus === 'accepted' || targetStatus === 'cancelled');
    }
    if (user.role === 'client' && String(order.clientId || '') === String(user.id)) {
      return currentStatus === 'quoted' && (targetStatus === 'in_progress' || targetStatus === 'cancelled');
    }
    return false;
  }

  function getWalletDisputeForOrder(order) {
    var wallet = Doke.repositories && Doke.repositories.wallet;
    if (!wallet || typeof wallet.listDisputes !== 'function' || !order || !order.id) return null;
    var disputes = wallet.listDisputes({ orderId: order.id, currentUser: false }) || [];
    return serverDisputes[String(order.id)] || disputes[0] || null;
  }

  // Com o servidor ativo, a contestação não está guardada no aparelho: a lista pergunta a ele.
  var serverDisputes = {};
  var serverDisputesKey = '{}';
  var serverDisputesBusy = false;
  function loadServerDisputes(list, user) {
    var service = Doke.services && Doke.services.wallet;
    if (serverDisputesBusy || !service || !service.getWalletProviderStatus || !service.getWalletProviderStatus().walletApiActive) return;
    if (!loadedOrders.some(function (order) { return order && ['disputed', 'completed', 'cancelled'].indexOf(order.status) !== -1; })) return;
    var statuses = { open: 'contestacao_aberta', responded: 'em_analise', under_review: 'em_analise', released: 'resolvida_profissional', refunded: 'reembolsado' };
    serverDisputesBusy = true;
    service.listDisputes({ currentUser: true }).then(function (cases) {
      var found = {};
      (cases || []).forEach(function (item) {
        var id = String(item.orderId || '');
        if (id && !found[id]) found[id] = Object.assign({}, item, { status: statuses[item.status] || item.status });
      });
      var key = JSON.stringify(found);
      serverDisputesBusy = false;
      if (key === serverDisputesKey || !list.isConnected || presentationAuthority(getCurrentUser()) !== presentationAuthority(user)) return;
      serverDisputesKey = key;
      serverDisputes = found;
      renderOrders(list, loadedOrders, user, { force: true });
    }).catch(function () { serverDisputesBusy = false; });
  }

  function getWalletTransactionForOrder(order) {
    var wallet = Doke.repositories && Doke.repositories.wallet;
    if (!wallet || typeof wallet.readWallet !== 'function' || !order || !order.id) return null;
    var orderId = String(order.id || '');
    var messageId = String(order.messageId || order.conversationId || '');
    var data = wallet.readWallet() || {};
    var transactions = Array.isArray(data.transactions) ? data.transactions : [];
    return transactions.find(function (transaction) {
      if (!transaction) return false;
      var type = String(transaction.type || '').toLowerCase();
      if (type === 'withdraw') return false;
      if (orderId && String(transaction.orderId || '') === orderId) return true;
      if (messageId && String(transaction.messageId || transaction.conversationId || '') === messageId) return true;
      return false;
    }) || null;
  }

  function getReceiptUrl(transaction) {
    if (!transaction || !transaction.id) return '';
    return 'carteira.html?transaction=' + encodeURIComponent(transaction.id) + '&receipt=1';
  }

  function getOrderDisputePresentation(dispute, order) {
    var explicit = normalizeStatusToken(order && order.disputeStatus || '');
    var status = normalizeStatusToken(dispute && dispute.status || explicit);
    if (!status) return null;

    if (['reembolsado', 'resolvida_cliente', 'refunded'].includes(status)) {
      return {
        state: 'reembolsado',
        label: 'Reembolsado ao cliente',
        title: 'Contestação encerrada',
        text: 'Contestação encerrada. Cliente reembolsado.'
      };
    }

    if (status === 'resolvida_profissional' || status === 'released') {
      return {
        state: 'resolvida',
        label: 'Encerrado após análise',
        title: 'Contestação encerrada',
        text: 'Contestação encerrada. Repasse liberado ao profissional.'
      };
    }

    if (status === 'em_analise') {
      return {
        state: 'analise',
        label: 'Em análise',
        title: 'Pedido em análise',
        text: 'Mantenha a conversa centralizada enquanto o suporte financeiro conclui a análise.'
      };
    }

    return {
      state: 'contestacao',
      label: 'Em contestação',
      title: 'Pedido em contestação',
      text: 'O cliente abriu uma análise sobre este serviço. Acompanhe pelo pedido ou pela conversa.'
    };
  }


  function isActiveDisputePresentation(presentation) {
    return Boolean(presentation && (presentation.state === 'contestacao' || presentation.state === 'analise'));
  }

  function getDisputeStatusClass(presentation, fallbackStatus) {
    if (!presentation) return statusClass(fallbackStatus);
    if (presentation.state === 'contestacao' || presentation.state === 'analise') return 'disputed';
    if (presentation.state === 'resolvida' || presentation.state === 'reembolsado') return 'completed';
    return statusClass(fallbackStatus);
  }

  function getDisputeReasonLabel(dispute, order) {
    var code = normalizeStatusToken(dispute && dispute.reasonCode || order && order.disputeReasonCode || '');
    if (code === 'service_not_completed') return 'Serviço não foi concluído';
    if (code === 'different_result') return 'Resultado diferente do combinado';
    if (code === 'no_response') return 'Profissional não respondeu';
    if (code === 'other') return 'Outro motivo';
    var reason = String(dispute && dispute.reason || order && order.disputeReason || '').trim();
    if (!reason) return 'Motivo não informado';
    return reason.split('.')[0] || reason;
  }

  function getDisputeReportText(dispute, order) {
    var reason = String(dispute && dispute.reason || order && order.disputeReason || '').trim();
    if (!reason) return 'O relato do cliente ainda não foi detalhado.';
    var label = getDisputeReasonLabel(dispute, order);
    var normalizedReason = reason.toLowerCase();
    var normalizedLabel = label.toLowerCase();
    if (normalizedReason.indexOf(normalizedLabel + '.') === 0) {
      return reason.slice(label.length + 1).trim() || reason;
    }
    return reason;
  }

  function statusClass(status) {
    if (status === 'disputed') return 'disputed';
    if (status === 'completed') return 'completed';
    if (status === 'cancelled') return 'cancelled';
    if (status === 'conversation' || status === 'accepted' || status === 'scheduled' || status === 'in_progress') return 'conversation';
    if (status === 'responded' || status === 'quoted') return 'responded';
    return 'pending';
  }

  function serializeAttachments(attachments) {
    if (!Array.isArray(attachments) || !attachments.length) return '';
    try {
      return JSON.stringify(attachments.map(function (attachment) {
        if (typeof attachment === 'string') {
          return { name: attachment, type: '', size: 0, url: '', previewable: false };
        }

        return {
          name: attachment && attachment.name || 'anexo',
          type: attachment && attachment.type || '',
          size: Number(attachment && attachment.size) || 0,
          url: attachment && attachment.url || '',
          previewable: Boolean(attachment && (attachment.previewable || attachment.url)),
          tooLarge: Boolean(attachment && attachment.tooLarge),
          error: Boolean(attachment && attachment.error)
        };
      }));
    } catch (error) {
      return '';
    }
  }

  function getServiceImage(order) {
    var snapshot = order && order.serviceSnapshot && typeof order.serviceSnapshot === 'object' ? order.serviceSnapshot : {};
    var images = Array.isArray(order && order.serviceImages) ? order.serviceImages : [];
    return String(order && order.serviceImage || images[0] || snapshot.image || '').trim();
  }

  function getServiceCategory(order) {
    var snapshot = order && order.serviceSnapshot && typeof order.serviceSnapshot === 'object' ? order.serviceSnapshot : {};
    return String(order && order.serviceCategory || snapshot.category || '').trim();
  }

  function getServiceSchedule(order) {
    var snapshot = order && order.serviceSnapshot && typeof order.serviceSnapshot === 'object' ? order.serviceSnapshot : {};
    var schedule = Array.isArray(order && order.serviceAvailabilitySchedule)
      ? order.serviceAvailabilitySchedule
      : Array.isArray(snapshot.availabilitySchedule) ? snapshot.availabilitySchedule : [];
    return schedule.filter(function (slot) {
      return slot && slot.start && slot.end;
    }).slice(0, 2);
  }

  function formatServiceSchedule(order) {
    var schedule = getServiceSchedule(order);
    if (!schedule.length) return 'Agenda a combinar';
    return schedule.map(function (slot) {
      return String(slot.label || slot.day || 'Dia') + ' ' + String(slot.start) + '–' + String(slot.end);
    }).join(' • ');
  }


  function formatIntentDate(value) {
    var presenter = Doke.patterns && Doke.patterns.orderSchedulePresentation;
    return presenter && typeof presenter.formatIntentDate === 'function' ? presenter.formatIntentDate(value) : '';
  }

  function formatCanonicalSchedule(value) {
    var date = new Date(value || '');
    if (Number.isNaN(date.getTime())) return null;
    var timeZone = '';
    try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; }
    catch (error) { timeZone = ''; }
    var options = { dateStyle: 'medium', timeStyle: 'short' };
    if (timeZone) options.timeZone = timeZone;
    return {
      label: new Intl.DateTimeFormat('pt-BR', options).format(date),
      timeZone: timeZone
    };
  }

  function getSchedulePresentation(order) {
    order = order || {};
    var sharedPresenter = Doke.patterns && Doke.patterns.orderSchedulePresentation;
    if (sharedPresenter && typeof sharedPresenter.getPresentation === 'function') {
      return sharedPresenter.getPresentation(order);
    }
    var authority = String(order.scheduleAuthority || 'none');
    if (authority === 'canonical_confirmed' && order.hasCanonicalSchedule === true) {
      var canonical = formatCanonicalSchedule(order.scheduledAt);
      if (canonical) {
        return {
          authority: 'canonical_confirmed',
          label: 'Agendado: ' + canonical.label,
          detail: 'Agendamento confirmado para ' + canonical.label + (canonical.timeZone ? ' (' + canonical.timeZone + ')' : '')
        };
      }
      authority = 'incomplete_projection';
    }
    if (authority === 'incomplete_projection') {
      return {
        authority: 'incomplete_projection',
        label: 'Agenda indisponível: atualize o pedido',
        detail: 'A projeção de agenda está incompleta. Nenhum horário deve ser tratado como confirmado.'
      };
    }
    if (authority === 'client_intent') {
      var intent = formatIntentDate(order.desiredDate || order.date || order.daté || '');
      return {
        authority: 'client_intent',
        label: 'Data desejada: ' + (intent || 'a combinar'),
        detail: 'Data desejada pelo cliente. O horário ainda não foi confirmado.'
      };
    }
    return {
      authority: 'none',
      label: 'Disponibilidade do anúncio: ' + formatServiceSchedule(order),
      detail: 'Nenhum agendamento foi confirmado para este pedido.'
    };
  }

  function getCardBadgeLabel(order) {
    var status = normalizeStatusToken(order && order.status || 'pending');
    if (order && order.smartBadge) return order.smartBadge;
    if (order && order.scheduleAuthority === 'incomplete_projection') return 'Agenda indisponível';
    if (order && order.scheduleAuthority === 'canonical_confirmed' && order.hasCanonicalSchedule === true) return 'Agendado';
    if (status === 'completed') return 'Pós-serviço';
    if (status === 'accepted' || status === 'conversation') return 'Conversa';
    if (status === 'quoted') return 'Proposta';
    if (status === 'responded') return 'Acompanhar';
    if (status === 'in_progress' && normalizeStatusToken(order.completionStatus || '') === 'requested') return 'Confirmar conclusão';
    if (status === 'in_progress' && normalizeStatusToken(order.paymentStatus || '') === 'held') return 'Pagamento protegido';
    if (status === 'in_progress') return 'Em andamento';
    if (status === 'cancelled') return 'Encerrado';
    return 'Ação pendente';
  }

  function formatCardTitle(value) {
    var title = String(value || '').replace(/\s+/g, ' ').trim();
    var words = title.split(' ').filter(Boolean);
    var titleCaseLike = words.length > 2 && words.every(function (word, index) {
      if (/^(de|da|do|das|dos|e)$/i.test(word)) return true;
      return index === 0 || /^[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][a-záàâãéêíóôõúç-]+$/.test(word);
    });

    if (!titleCaseLike || /\b[A-Z]{2,}\b/.test(title)) return title;
    return title.charAt(0).toUpperCase() + title.slice(1).toLocaleLowerCase('pt-BR');
  }

  function formatCardLocation(value) {
    var location = String(value || '').replace(/\s+/g, ' ').trim();
    if (!location) return 'Endereço a confirmar';

    var parts = location.split(/[•·]/).map(function (part) { return part.trim(); }).filter(Boolean);
    var state = parts.length ? parts[parts.length - 1] : '';
    var city = parts.length > 1 ? parts[parts.length - 2] : '';

    if (parts.length >= 3 && /^[A-Z]{2}$/.test(state) && city) {
      return parts[0] + ' • ' + city + ' - ' + state;
    }

    return location.replace(/\s*[•·]\s*([A-Z]{2})$/, ' - $1');
  }

  function getDetailFlow(order, professionalView) {
    var status = order.status || 'pending';
    if (order.scheduleAuthority === 'incomplete_projection') return 'A projeção de agenda está incompleta. Atualize o pedido antes de considerar qualquer horário confirmado.';
    if (order.scheduleAuthority === 'canonical_confirmed' && order.hasCanonicalSchedule === true) return 'O horário foi confirmado.';
    if (status === 'accepted' || status === 'conversation' || status === 'responded') return 'Pedido aceito. A conversa está liberada para alinhar proposta e próximos passos.';
    if (status === 'quoted') return 'Proposta enviada pelo profissional. O cliente precisa aprovar para liberar o atendimento.';
    if (status === 'in_progress') {
      var paymentStatus = normalizeStatusToken(order.paymentStatus || '');
      var completionStatus = normalizeStatusToken(order.completionStatus || '');
      if (completionStatus === 'requested') return professionalView
        ? 'Conclusão solicitada. O pagamento permanece em garantia até a confirmação do cliente.'
        : 'O profissional informou a conclusão. Confirme a entrega ou relate um problema pelo chat.';
      if (paymentStatus === 'held') return professionalView
        ? 'Pagamento em garantia. Finalize o serviço antes de solicitar a confirmação do cliente.'
        : 'Pagamento em garantia. Aguarde o profissional informar a conclusão do serviço.';
      return 'Proposta aprovada. O atendimento está em andamento.';
    }
    if (status === 'completed') return order.reviewId || order.reviewedAt
      ? 'Pedido concluído e avaliado. A avaliação permanece registrada no histórico.'
      : 'Pedido concluído. O pagamento foi liberado e o fluxo fica disponível para avaliação e histórico.';
    if (status === 'cancelled') {
      if (order.cancellationType === 'client_cancelled_before_payment') return 'Pedido cancelado pelo cliente antes do pagamento. Nenhum valor foi movimentado.';
      if (order.cancellationType === 'professional_cancelled_before_payment') return 'Pedido cancelado pelo profissional antes do pagamento. Nenhum valor foi movimentado.';
      if (order.cancellationType === 'proposal_rejected') return 'Proposta recusada pelo cliente. A justificativa fica registrada no histórico do pedido.';
      if (order.cancellationType === 'dispute_refund') return 'Pedido encerrado após resolução da contestação com reembolso ao cliente.';
      return order.refusalReason ? 'Pedido recusado pelo profissional. Motivo: ' + order.refusalReason : 'Pedido recusado pelo profissional.';
    }
    return professionalView ? 'Pedido recebido pelo fluxo de orçamento. Responda o cliente para avançar a negociação.' : 'Pedido criado pelo fluxo de orçamento. Aguarde o retorno do profissional.';
  }

  // Conclusão, cobrança em aberto e pagamento retido vêm do servidor, uma leitura por pedido.
  var completionStates = new Map();
  function getCompletionState(order) {
    var finance = Doke.financeRepository;
    var id = String(order.id);
    if (completionStates.has(id) || !finance || !finance.loadOrderCompletionState) return completionStates.get(id) || null;
    completionStates.set(id, null);
    finance.loadOrderCompletionState([id]).then(function (state) {
      completionStates.set(id, {
        completion: state.completions[0] ? state.completions[0].status : '',
        openCharge: state.openCharges.length > 0,
        paid: state.paid.length > 0
      });
      if (state.paid.length || state.openCharges.length) scheduleRender({ force: true });
    }).catch(function (error) { console.warn('[DokePedidos:completion]', error); });
    return null;
  }

  // Pedido concluído: o cliente vê Avaliar até avaliar.
  var reviewRatings = new Map();
  function renderReviewAction(order, professionalView) {
    var id = String(order.id);
    if (professionalView || !window.DokeReview) return '';
    if (!reviewRatings.has(id)) {
      reviewRatings.set(id, null);
      window.DokeReview.load([id]).then(function (ratings) {
        reviewRatings.set(id, ratings.get(id) || 0);
        if (!ratings.get(id)) scheduleRender({ force: true });
      }).catch(function (error) { console.warn('[DokePedidos:review]', error); });
      return '';
    }
    return reviewRatings.get(id) === 0 ? '<button class="order-card__button order-card__button--primary doke-btn doke-btn--primary" type="button" data-order-review="' + escapeHtml(order.id) + '"><span>Avaliar</span></button>' : '';
  }

  // Contratar de novo: o mesmo anúncio já no pedido de orçamento; sem anúncio, o perfil do profissional.
  function renderRehireAction(order, professionalView) {
    if (professionalView) return '';
    var service = order.remoteServiceId || order.serviceId;
    var href = service ? 'detalhe-anuncio.html?id=' + encodeURIComponent(service) + '&orcamento=1'
      : order.professionalId ? 'perfil.html?id=' + encodeURIComponent(order.professionalId) : '';
    return href ? '<a class="order-card__button order-card__button--secondary doke-btn doke-btn--ghost" href="' + escapeHtml(href) + '" data-order-rehire><span>Contratar de novo</span></a>' : '';
  }

  // O pedido não foi para a frente: outra pessoa do mesmo serviço. Quem desistiu do serviço não recebe o convite.
  function renderReplaceAction(order, professionalView) {
    if (professionalView || /^(não preciso mais|contratei outra pessoa|mudei de ideia)/i.test(String(order.refusalReason || '').trim())) return '';
    var category = getServiceCategory(order);
    var title = String(order.serviceTitle || '').trim();
    var search = category ? 'category=' + encodeURIComponent(category) : title ? 'q=' + encodeURIComponent(title) : '';
    return search ? '<a class="order-card__button order-card__button--secondary doke-btn doke-btn--ghost" href="resultados.html?' + escapeHtml(search) + '" data-order-replace="' + escapeHtml(order.id) + '"><span>Procurar outra pessoa</span></a>' : '';
  }

  // Pagar e confirmar no próprio pedido quando a tela tem as peças; senão, pela conversa.
  function canPayHere() {
    return Boolean(window.DokeTestPayment && Doke.services?.orders?.canApproveProposalVersion?.());
  }

  function canReleaseHere() {
    return Boolean(window.DokeChatDialog?.confirmRelease && Doke.financeRepository?.approveOrderCompletion);
  }

  function refreshAfterMoney(orderId) {
    completionStates.delete(orderId);
    ['orders:', 'messages:', 'notifications:', 'wallet:'].forEach(function (prefix) {
      window.Doke.experience?.cache?.invalidate?.(prefix, { prefix: true });
    });
    scheduleRender({ force: true });
  }

  function payProposalHere(button) {
    var orderId = button.dataset.orderPay;
    var card = button.closest('.order-card');
    window.DokeTestPayment.open({
      kind: 'quote', orderId: orderId, budgetId: card?.dataset.proposalBudgetId || '', approveOnPay: true,
      provider: card?.dataset.professionalName || '', service: card?.querySelector('h3, .order-card__title')?.textContent.trim() || '',
      onPaid: function () { refreshAfterMoney(orderId); }
    });
  }

  // O valor mostrado é o que está guardado para este pedido, e é ele que o servidor confere.
  function releaseHere(button) {
    var orderId = button.dataset.orderApproveCompletion;
    var finance = Doke.financeRepository;
    button.disabled = true;
    return finance.loadPayments({ fresh: true }).then(function (rows) {
      var cents = (rows || []).filter(function (row) {
        return String(row.orderId) === String(orderId) && row.syncStatus === 'synced' && String(row.status || '').trim() === 'held';
      }).reduce(function (sum, row) { return sum + Math.round(Number(row.chargedAmount || 0) * 100); }, 0);
      if (!cents) throw new Error('Nada guardado para este pedido.');
      return window.DokeChatDialog.confirmRelease({
        amount: (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
        errorText: function (error) { return /foto/i.test(error?.message || '') ? error.message : 'Não foi possível concluir. Feche e confira o pedido.'; },
        submit: async function (form) {
          var photoPath = form.file ? await finance.uploadOrderEvidence(orderId, form.file) : '';
          await finance.approveOrderCompletion(orderId, cents, photoPath);
          return true;
        }
      });
    }).then(function (released) {
      if (!released) return null;
      refreshAfterMoney(orderId);
      return window.DokeReview?.ask(orderId, {}).then(function (sent) {
        if (!sent) return;
        reviewRatings.set(orderId, sent.rating);
        scheduleRender({ force: true });
      });
    }).catch(function (error) {
      console.warn('[DokePedidos:release]', error);
      window.DokeDialog.alert('Não foi possível confirmar agora. Recarregue a página e tente novamente.');
    }).finally(function () { button.disabled = false; });
  }

  function renderCompletionAction(order, professionalView) {
    var dispute = getOrderDisputePresentation(getWalletDisputeForOrder(order), order);
    if (dispute?.state === 'reembolsado') return renderReviewAction(order, professionalView);
    if (normalizeStatusToken(order.status) === 'completed') return renderReviewAction(order, professionalView) + renderRehireAction(order, professionalView);
    if (normalizeStatusToken(order.status) === 'cancelled') return renderReplaceAction(order, professionalView);
    if (normalizeStatusToken(order.status) !== 'in_progress') return '';
    var state = getCompletionState(order);
    if (!state || !state.paid) return '';
    if (!professionalView) {
      if (dispute) return '';
      var report = '<button class="order-card__button order-card__button--secondary doke-btn doke-btn--ghost" type="button" data-order-problem="' + escapeHtml(order.id) + '"><span>Informar um problema</span></button>';
      if (state.completion) return '<button class="order-card__button order-card__button--primary doke-btn doke-btn--primary" type="button" ' + (canReleaseHere() ? 'data-order-approve-completion="' + escapeHtml(order.id) + '"><span>Confirmar conclusão' : 'data-order-open="chat"><span>Conferir e confirmar') + '</span></button>'
        + '<button class="order-card__button order-card__button--secondary doke-btn doke-btn--ghost" type="button" data-order-open="chat"><span>Informar um problema</span></button>';
      return report;
    }
    var help = '<button class="order-card__button order-card__button--secondary doke-btn doke-btn--ghost" type="button" data-order-help="' + escapeHtml(order.id) + '"><span>Preciso de ajuda</span></button>';
    if (dispute) return '';
    if (state.completion) return help;
    return '<button class="order-card__button order-card__button--secondary doke-btn doke-btn--ghost" type="button" data-order-complete="' + escapeHtml(order.id) + '"' + (state.openCharge ? ' disabled title="Há uma cobrança em aberto"' : '') + '><span>' + (state.openCharge ? 'Cobrança em aberto' : 'Marcar como concluído') + '</span></button>' + help;
  }

  // Uma frase que diz o que acontece agora e quem precisa agir.
  function getNextStepText(status, professionalView, completion, completionStatus) {
    var pick = function (professional, client) { return professionalView ? professional : client; };
    if (status === 'pending') return pick('Aceite ou recuse o pedido.', 'Aguardando o profissional aceitar.');
    if (status === 'accepted' || status === 'conversation') return pick('Envie a proposta pela conversa.', 'Aguardando a proposta do profissional.');
    if (status === 'quoted') return pick('Aguardando o cliente pagar a proposta.', 'Confira a proposta e pague para começar.');
    if (status !== 'in_progress') return '';
    if (completionStatus === 'requested' || (completion && completion.completion)) return pick('Aguardando o cliente confirmar.', 'Confira o serviço e confirme a conclusão.');
    if (completion && completion.openCharge) return pick('Aguardando o cliente pagar a cobrança.', 'Pague a cobrança pela conversa.');
    return pick('Faça o serviço e marque como concluído.', 'O profissional está cuidando do serviço.');
  }

  var PATH_STEPS = ['Pedido', 'Proposta', 'Pago', 'Feito', 'Aprovado'];

  // Pedido cancelado ou em disputa saiu do caminho: o cartão não mostra as etapas.
  function getPathStep(status, completionSent) {
    if (status === 'in_progress') return completionSent ? 3 : 2;
    var steps = { pending: 0, accepted: 0, conversation: 0, responded: 0, scheduled: 0, quoted: 1, completed: 4 };
    return Object.prototype.hasOwnProperty.call(steps, status) ? steps[status] : -1;
  }


  function createOrderCard(order) {
    var id = escapeHtml(order.id);
    var status = escapeHtml(order.status || 'pending');
    var professionalView = isProfessionalView(order);
    var normalizedOrderStatus = normalizeStatusToken(order.status);
    var canAcceptOrder = canTransitionOrder(order, 'accepted');
    var canDeclineOrder = professionalView && normalizedOrderStatus === 'pending' && canTransitionOrder(order, 'cancelled');
    var canApproveProposal = !professionalView && canTransitionOrder(order, 'in_progress');
    var canRejectProposal = !professionalView && normalizedOrderStatus === 'quoted' && canTransitionOrder(order, 'cancelled');
    var ordersService = Doke.services && Doke.services.orders;
    var canCancelBeforePayment = Boolean(
      ordersService
      && typeof ordersService.canCancelBeforePayment === 'function'
      && ordersService.canCancelBeforePayment(order, getCurrentUser())
      && !canDeclineOrder
      && !canRejectProposal
    );
    var canRemoveFromList = Boolean(normalizedOrderStatus === 'cancelled' && ordersService && ordersService.removeFromList);
    var dispute = getWalletDisputeForOrder(order);
    var disputePresentation = getOrderDisputePresentation(dispute, order);
    var walletTransaction = getWalletTransactionForOrder(order);
    var disputeReasonLabel = disputePresentation ? getDisputeReasonLabel(dispute, order) : '';
    var disputeReportText = disputePresentation ? getDisputeReportText(dispute, order) : '';
    var disputeResponseText = disputePresentation ? String(dispute && (dispute.responseText || dispute.professionalResponse) || order.disputeResponseText || '').trim() : '';
    var disputeResponseAt = disputePresentation ? String(dispute && (dispute.responseAt || dispute.professionalResponseAt) || order.disputeResponseAt || '').trim() : '';
    var disputeRespondedBy = disputePresentation ? String(dispute && (dispute.respondedBy || dispute.professionalResponseBy) || order.disputeRespondedBy || '').trim() : '';
    var actionsMenuId = 'order-actions-menu-' + createDomId(id);
    // Quem recebeu e quem enviou a proposta leem o mesmo estado cada um do seu lado.
    var statusText = disputePresentation ? disputePresentation.label
      : normalizedOrderStatus === 'quoted' ? (professionalView ? 'Proposta enviada' : 'Proposta recebida')
      : order.statusLabel || 'Aguardando resposta';
    var statusLabel = escapeHtml(statusText);
    var peerNameRaw = professionalView
      ? order.clientName || 'Cliente Kontrat'
      : order.providerName || order.provider || 'Profissional Kontrat';
    var peerRole = professionalView ? 'client' : 'professional';
    var peerRoleLabel = professionalView ? 'Cliente' : 'Profissional';
    var provider = escapeHtml(peerNameRaw);
    var initials = escapeHtml(professionalView ? order.clientInitials || getInitials(peerNameRaw) : order.providerInitials || getInitials(peerNameRaw));
    var peerPhoto = String((professionalView ? order.clientAvatarUrl : order.providerAvatarUrl) || '');
    var avatarContent = /^https:\/\//.test(peerPhoto) ? '<img src="' + escapeHtml(peerPhoto) + '" alt="" loading="lazy" decoding="async">' : initials;
    var title = escapeHtml(formatCardTitle(order.serviceTitle || order.service || order.title || 'Serviço solicitado'));
    var serviceImage = getServiceImage(order);
    var schedulePresentation = getSchedulePresentation(order);
    var serviceSchedule = escapeHtml(schedulePresentation.label);
    var serviceHref = order.serviceId ? 'detalhe-anuncio.html?id=' + encodeURIComponent(order.serviceId) : '';
    // O cartão só mostra endereço e data que alguém informou de verdade.
    var rawLocation = order.location || order.locationTitle || '';
    var location = /^(|Endereço a confirmar)$/.test(rawLocation) ? '' : escapeHtml(formatCardLocation(rawLocation));
    var showSchedule = !/(Agenda a combinar|Flexível)$/i.test(schedulePresentation.label);
    var cardBadge = escapeHtml(getCardBadgeLabel(order));
    var scope = escapeHtml(order.scope || order.details || order.description || '');
    var timeline = escapeHtml(order.urgency || order.desiredDate || '');
    var materials = escapeHtml(order.materials || '');
    var budget = escapeHtml(order.budget || order.detailBudget || 'A definir após resposta do profissional');
    var payment = escapeHtml(order.payment || 'Pagamento a combinar');
    var requestType = escapeHtml(order.requestType || 'Orçamento para execução');
    var detailFlow = escapeHtml(disputePresentation ? disputePresentation.text : order.detailFlow || getDetailFlow(order, professionalView));
    var attachments = serializeAttachments(order.attachments || []);
    var progressDate = escapeHtml(getProgressDate(order.createdAt || order.creatédAt));
    var completion = normalizedOrderStatus === 'in_progress' ? getCompletionState(order) : null;
    var pathStep = disputePresentation ? -1 : getPathStep(normalizedOrderStatus, Boolean(completion && completion.completion));
    var cardValue = /\d/.test(String(order.budget || '')) ? escapeHtml(order.budget) : '';
    var viewerTurn = !disputePresentation && window.KontratOrderTurn(normalizedOrderStatus, professionalView, completion, normalizeStatusToken(order.completionStatus || ''));
    var nextStep = disputePresentation ? '' : getNextStepText(normalizedOrderStatus, professionalView, completion, normalizeStatusToken(order.completionStatus || ''));
    var showcase = window.KontratOrderShowcase && !disputePresentation && normalizedOrderStatus === 'completed'
      ? window.KontratOrderShowcase.view(window.KontratOrderShowcase.get(order.remoteId || order.id), escapeHtml(order.remoteId || order.id), professionalView) : null;
    if (showcase && showcase.note) nextStep = showcase.note;
    if (showcase && showcase.waitingViewer) viewerTurn = true;
    // Dia e hora: só em pedido pago e ainda não entregue.
    var visitOpen = window.KontratOrderVisit && !disputePresentation && normalizedOrderStatus === 'in_progress'
      && !(completion && completion.completion) && normalizeStatusToken(order.completionStatus || '') !== 'requested';
    var visit = visitOpen ? window.KontratOrderVisit.view(window.KontratOrderVisit.get(order.remoteId || order.id), getCurrentUser()?.id) : null;
    if (visit && visit.label) {
      schedulePresentation = { authority: 'agreed_visit', label: visit.label, title: 'Dia e hora', value: visit.label, detail: '' };
      serviceSchedule = escapeHtml(visit.label);
      showSchedule = true;
      viewerTurn = viewerTurn || visit.waitingViewer;
      if (visit.waitingViewer) nextStep = 'Responda o horário sugerido.';
    }

    // Cor do selo, como nos pedidos de produto: vermelho parou, amarelo pede atenção.
    var chipKind = normalizedOrderStatus === 'cancelled' ? 'cancelled'
      : disputePresentation && disputePresentation.state !== 'resolvida' ? 'problem'
      : viewerTurn ? 'requested' : 'accepted';

    // Ver detalhes sempre aparece; os outros botões só quando há algo a fazer.
    // Decidida a favor do profissional, o serviço segue como concluído: o cliente ainda pode avaliar.
    var actions = (disputePresentation && disputePresentation.state !== 'resolvida'
      ? '<button class="order-card__button order-card__button--secondary doke-btn doke-btn--ghost" type="button" data-order-open="chat"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a7.5 7.5 0 0 1-7.5 7.5H8l-5 3V11.5A7.5 7.5 0 0 1 10.5 4h3a7.5 7.5 0 0 1 7.5 7.5Z"></path></svg><span>Conversa</span></button>'
      : [
          canAcceptOrder ? '<button class="order-card__button order-card__button--primary doke-btn doke-btn--primary" type="button" data-order-accept="' + id + '"><span>Aceitar pedido</span></button>' : '',
          canDeclineOrder ? '<button class="order-card__button order-card__button--secondary doke-btn doke-btn--ghost" type="button" data-order-decline="' + id + '"><span>Recusar</span></button>' : '',
          canApproveProposal ? '<button class="order-card__button order-card__button--primary doke-btn doke-btn--primary" type="button" ' + (canPayHere() ? 'data-order-pay="' + escapeHtml(order.id) + '"' : 'data-order-open="chat"') + '><span>Pagar proposta</span></button>' : '',
          canRejectProposal ? '<button class="order-card__button order-card__button--secondary doke-btn doke-btn--ghost" type="button" data-order-reject-proposal="' + id + '"><span>Recusar</span></button>' : '',
          visit ? window.KontratOrderVisit.actions(escapeHtml(order.remoteId || order.id), visit) : '',
          renderCompletionAction(order, professionalView),
          showcase ? showcase.actions : ''
        ].join('')) +
      '<button class="order-card__button order-card__button--secondary doke-btn doke-btn--ghost" type="button" data-order-open="details"><span>Ver detalhes</span></button>';

    // Fica também o que o selo não conta: foto a autorizar, conclusão enviada e cobrança em aberto.
    var more = (showcase && showcase.note) || (completion && (completion.completion || completion.openCharge))
      || normalizeStatusToken(order.completionStatus || '') === 'requested';
    if (!viewerTurn && !more) nextStep = '';

    var article = document.createElement('article');
    article.className = 'order-card doke-selectable-card doke-card doke-order-card';
    article.dataset.id = order.id;
    article.dataset.remoteOrderId = order.remoteId || '';
    article.dataset.proposalBudgetId = order.budgetId || '';
    article.dataset.localOrder = 'true';
    article.dataset.domainCard = 'order';
    article.dataset.status = order.status || 'pending';
    article.dataset.needsYou = String(viewerTurn);
    article.dataset.detailStatus = statusText;
    if (disputePresentation) {
      article.dataset.disputeState = disputePresentation.state;
      article.dataset.disputeStatus = dispute && dispute.status || order.disputeStatus || '';
      article.dataset.disputeReason = dispute && dispute.reason || order.disputeReason || '';
      article.dataset.disputeReasonCode = dispute && dispute.reasonCode || order.disputeReasonCode || '';
      article.dataset.disputeReasonLabel = disputeReasonLabel;
      article.dataset.disputeReportText = disputeReportText;
      article.dataset.disputeOpenedBy = dispute && dispute.openedBy || order.disputeOpenedBy || 'client';
      article.dataset.disputeResolution = dispute && dispute.resolution || order.disputeResolution || '';
      article.dataset.disputeId = dispute && dispute.id || order.disputeId || '';
      article.dataset.disputeResponseText = disputeResponseText;
      article.dataset.disputeResponseAt = disputeResponseAt;
      article.dataset.disputeRespondedBy = disputeRespondedBy;
      if (isActiveDisputePresentation(disputePresentation)) article.classList.add('order-card--disputed');
      else article.classList.add('order-card--dispute-closed');
    }
    if (walletTransaction && walletTransaction.id) {
      article.dataset.walletTransactionId = walletTransaction.id;
      article.dataset.receiptUrl = getReceiptUrl(walletTransaction);
      article.dataset.walletReceiptUrl = getReceiptUrl(walletTransaction);
    }
    article.dataset.detailAddress = order.location || order.locationTitle || 'Endereço a confirmar';
    article.dataset.detailScope = order.scope || order.details || order.description || '';
    article.dataset.detailTimeline = order.urgency || order.desiredDate || '';
    article.dataset.detailMatérials = order.materials || '';
    article.dataset.detailBudget = order.budget || order.detailBudget || 'A definir após resposta do profissional';
    article.dataset.detailPayment = order.payment || 'Pagamento a combinar';
    article.dataset.detailFlow = order.detailFlow || getDetailFlow(order, professionalView);
    article.dataset.serviceId = order.serviceId || '';
    article.dataset.serviceImage = serviceImage;
    article.dataset.serviceCategory = getServiceCategory(order);
    article.dataset.serviceSchedule = JSON.stringify(getServiceSchedule(order));
    article.dataset.scheduleAuthority = schedulePresentation.authority;
    article.dataset.scheduleReservationId = order.scheduleReservationId || '';
    article.dataset.scheduledAt = order.scheduledAt || '';
    article.dataset.hasCanonicalSchedule = order.hasCanonicalSchedule === true ? 'true' : 'false';
    article.dataset.schedulePresentationTitle = schedulePresentation.title || '';
    article.dataset.schedulePresentationValue = schedulePresentation.value || schedulePresentation.label || '';
    article.dataset.schedulePresentationDetail = schedulePresentation.detail || '';
    article.dataset.desiredDate = order.desiredDate || order.date || order.daté || '';
    article.dataset.shift = order.shift || '';
    article.dataset.professionalId = order.professionalId || order.providerId || '';
    article.dataset.professionalProfileId = order.professionalProfileId || '';
    article.dataset.createdLabel = formatCreatedAt(order.createdAt || order.creatédAt);
    article.dataset.viewerRole = professionalView ? 'professional' : 'client';
    article.dataset.peerRole = peerRole;
    article.dataset.peerRoleLabel = peerRoleLabel;
    article.dataset.clientName = order.clientName || 'Cliente Kontrat';
    article.dataset.professionalName = order.providerName || order.provider || 'Profissional Kontrat';
    article.dataset.attachments = attachments;
    article.dataset.pathStep = String(pathStep);
    article.dataset.pathLabels = PATH_STEPS.join('|');
    article.tabIndex = 0;
    article.innerHTML = `
      <button class="order-card__select doke-selection-check" type="button" aria-label="Selecionar pedido" aria-pressed="false"><span></span></button>
      <div class="order-card__top orders-product__head">
        <span class="orders-product__chip orders-product__chip--${chipKind}"><span class="order-card__status-text">${statusLabel}</span></span>
        <span class="order-card__smart-badge doke-badge">${cardBadge}</span>
        <small class="order-card__subtitle orders-product__muted"><strong>${provider}</strong></small>
        <span class="order-card__avatar" hidden>${avatarContent}</span>
      </div>
      <div class="order-card__body">
        <ul class="orders-product__items"><li>
          ${serviceImage ? `<a class="order-card__service-media" href="${escapeHtml(serviceHref || '#')}" ${serviceHref ? '' : 'aria-disabled="true"'}><img class="orders-product__photo" src="${escapeHtml(serviceImage)}" alt="Imagem de ${title}"></a>` : '<span class="orders-product__photo" aria-hidden="true"></span>'}
          <div class="order-card__copy">
            <h2><button class="order-card__title" type="button" data-order-open="details">${title}</button></h2>
            ${showSchedule ? `<small class="orders-product__muted" data-order-schedule-authority="${escapeHtml(schedulePresentation.authority)}">${serviceSchedule}</small>` : ''}
            ${location ? `<small class="order-card__location orders-product__muted">${location}</small>` : ''}
          </div>
        </li></ul>
        <p class="orders-product__total"><span>Total</span><strong class="order-card__value">${cardValue || 'A combinar'}</strong></p>
      </div>
      ${nextStep ? `<p class="order-card__note">${nextStep}</p>` : ''}
      ${order.refusalReason ? `<p class="order-card__note">Motivo da recusa: ${escapeHtml(order.refusalReason)}</p>` : ``}
      <div class="order-card__actions">${actions}</div>
      ${(walletTransaction && walletTransaction.id) || canCancelBeforePayment || canRemoveFromList ? `
      <div class="order-card__support-actions" aria-label="Ações secundárias do pedido">
        ${canCancelBeforePayment ? `<button class="order-card__support-action order-card__support-action--warning" type="button" data-order-cancel-before-payment="${id}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="m9 9 6 6M15 9l-6 6"></path></svg>
          <span>Cancelar pedido</span>
        </button>` : ``}
        ${canRemoveFromList ? `<button class="order-card__support-action order-card__support-action--warning" type="button" data-order-remove="${id}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M9 7V5h6v2M7 7l1 12h8l1-12"></path></svg>
          <span>Remover da minha lista</span>
        </button>` : ``}
        ${walletTransaction && walletTransaction.id ? `<a class="order-card__support-action" href="${escapeHtml(getReceiptUrl(walletTransaction))}" data-order-receipt>
          ${CARD_ICONS.receipt}
          <span>Comprovante</span>
        </a>
` : ``}
      </div>` : ``}
`;

    var buttons = Array.prototype.slice.call(article.querySelectorAll('.order-card__actions .doke-btn'));
    var mainButton = buttons.filter(function (button) { return button.classList.contains('doke-btn--primary'); })[0]
      || buttons.filter(function (button) { return !button.matches('[data-order-open="details"], [data-order-help], [data-order-problem], [data-order-decline], [data-order-reject-proposal]'); })[0];
    buttons.forEach(function (button) {
      button.classList.remove('doke-btn--ghost', 'doke-btn--primary', 'order-card__button--primary', 'order-card__button--secondary');
      button.classList.add(button === mainButton ? 'doke-btn--primary' : 'doke-btn--tonal');
    });

    article.dataset.detailScope = scope;
    article.dataset.detailTimeline = timeline;
    article.dataset.detailMatérials = materials;
    article.dataset.detailBudget = budget;
    article.dataset.detailPayment = payment;
    article.dataset.detailFlow = detailFlow;
    article.dataset.attachments = attachments;

    return article;
  }

  function presentationAuthority(user) {
    var service = Doke.services && Doke.services.orders;
    var status = service && typeof service.getOrdersProviderStatus === 'function' ? service.getOrdersProviderStatus() : {};
    return JSON.stringify([user && user.id || '', user && user.role || '', status.activeProvider || '']);
  }

  function lockOrders() {
    accessGranted = false;
    renderVersion++;
    if (document.body?.dataset.page !== 'pedidos' || !renderedAuthority || renderedAuthority === presentationAuthority(getCurrentUser())) return;
    renderedAuthority = '';
    loadedOrders = [];
    pendingStatus.clear();
    var list = document.querySelector('.orders-list');
    if (list) {
      list.querySelectorAll('.order-card[data-id]').forEach(function (card) { card.remove(); });
      delete list.dataset.localOrdersRendered;
      delete list.dataset.localOrdersSignature;
    }
    var ns = window.DokeOrders;
    if (ns && ns.details && typeof ns.details.dismissPage === 'function') ns.details.dismissPage();
    document.querySelectorAll('[data-orders-detail-layer]').forEach(function (layer) { layer.remove(); });
    if (ns && ns.state && typeof ns.state.setOrders === 'function') ns.state.setOrders([]);
    document.dispatchEvent(new CustomEvent('doke:orders-authority-reset'));
  }

  function renderOrders(list, orders, user, options) {
    options = options || {};
    loadedOrders = Array.isArray(orders) ? orders : [];
    // Um aviso ou link direto para uma venda abre o lado de Vendas.
    var address = new URL(window.location.href);
    var linked = address.searchParams.get('order') || address.searchParams.get('orderId');
    if (linked && !address.searchParams.has('aba')) {
      var target = loadedOrders.find(function (order) { return order && [order.id, order.remoteId].map(String).indexOf(linked) !== -1; });
      if (target && isProfessionalView(target)) {
        address.searchParams.set('aba', 'vendas');
        // Recarrega já no lado certo: menu, título e produtos saem iguais aos de quem entra por "Vendas".
        window.location.replace(address.href);
        return;
      }
    }
    // O registro diz o lado (compras ou vendas); sem ele, nada é separado.
    var registry = window.DokeNavigationRegistry;
    var sales = registry?.isSalesView() === true;
    orders = loadedOrders.filter(function (order) { return !registry || isProfessionalView(order || {}) === sales; }).map(function (order) {
      return order && pendingStatus.has(String(order.id))
        ? withStatus(order, pendingStatus.get(String(order.id)))
        : order;
    });
    var signature = [
      user && user.id || 'guest',
      user && user.role || 'guest',
      sales ? 'vendas' : 'compras',
      orders.map(function (order) {
        return [
          order && order.id,
          order && order.remoteId,
          order && order.status,
          order && order.updatedAt,
          order && order.scheduleReservationId,
          order && order.scheduledAt,
          order && order.scheduleAuthority,
          order && order.disputeStatus,
          order && order.disputeResponseText,
          (() => { var d = getWalletDisputeForOrder(order); return d && (d.status + ':' + d.updatedAt + ':' + (d.responseAt || '')); })(),
          (() => { var t = getWalletTransactionForOrder(order); return t && (t.id + ':' + t.status + ':' + (t.releaseStatus || '') + ':' + (t.updatedAt || '')); })(),
          isProfessionalView(order) ? 'professional' : 'client'
        ].filter(Boolean).join(':');
      }).filter(Boolean).join('|')
    ].join('::');

    if (!options.force && list.dataset.localOrdersRendered === 'true' && list.dataset.localOrdersSignature === signature) return;

    Array.from(list.querySelectorAll('.order-card[data-local-order="true"]')).forEach(function (card) {
      card.remove();
    });

    orders.slice().reverse().forEach(function (order) {
      if (!order || !order.id) return;
      var card = createOrderCard(order);
      if (pendingStatus.has(String(order.id))) {
        // The server has not confirmed yet, so no further command is offered.
        card.setAttribute('aria-busy', 'true');
        card.querySelectorAll('button').forEach(function (button) { button.disabled = true; });
      }
      list.insertBefore(card, list.firstElementChild);
    });

    loadServerDisputes(list, user);
    renderedAuthority = presentationAuthority(user);
    list.dataset.localOrdersRendered = 'true';
    list.dataset.localOrdersSignature = signature;
    document.dispatchEvent(new CustomEvent('doke:orders-list-hydrated', {
      detail: {
        localCount: orders.length,
        totalCount: list.querySelectorAll('.order-card[data-id]').length,
        user: user
      }
    }));
  }

  function render(options) {
    options = options || {};
    if (document.body?.dataset.page !== 'pedidos') return Promise.resolve([]);
    var list = document.querySelector('.orders-list');
    if (!list) return Promise.resolve([]);
    var user = getCurrentUser();
    if (!accessGranted || !user || !user.id) return Promise.resolve([]);
    var version = ++renderVersion;
    var authority = presentationAuthority(user);
    var isCurrent = function () {
      return version === renderVersion && list.isConnected && accessGranted && presentationAuthority(getCurrentUser()) === authority;
    };
    var experience = window.DokeOrders && window.DokeOrders.experience;

    if (options.background) {
      return Doke.services.orders.listForCurrentUser({ fresh: true }).then(function (orders) {
        if (isCurrent()) renderOrders(list, orders, user);
      });
    }

    if (experience && typeof experience.load === 'function') {
      return experience.load({ force: options.force === true }).then(function (result) {
        var orders = Array.isArray(result && result.data) ? result.data : [];
        if (!isCurrent()) return [];
        renderOrders(list, orders, user, options);
        return orders;
      }).catch(function (error) {
        if (!isCurrent()) return [];
        document.dispatchEvent(new CustomEvent('doke:orders-list-error', {
          detail: { error: error && error.message ? error.message : String(error) }
        }));
        renderOrders(list, [], user, { force: true });
        return [];
      });
    }

    var service = Doke.services && Doke.services.orders;
    if (!service || typeof service.listForCurrentUser !== 'function') {
      renderOrders(list, [], user, { force: true });
      return Promise.resolve([]);
    }
    var snapshot = list.dataset.localOrdersRendered === 'true' ? [] : readSnapshot(authority);
    if (snapshot.length) renderOrders(list, snapshot, user, { force: true });
    var request = service.listForCurrentUser({ fresh: options.force === true }).then(function (orders) {
      if (!isCurrent()) return [];
      writeSnapshot(authority, orders);
      renderOrders(list, orders, user, options);
      return orders;
    }).catch(function (error) {
      if (!isCurrent()) return [];
      writeSnapshot(authority, []);
      document.dispatchEvent(new CustomEvent('doke:orders-list-error', {
        detail: { error: error && error.message ? error.message : String(error) }
      }));
      renderOrders(list, [], user, { force: true });
      return [];
    });
    return snapshot.length ? Promise.resolve(snapshot) : request;
  }

  // The status text and next steps are stored on the order, so changing only
  // the status would leave the card showing the previous situation.
  function withStatus(order, status) {
    var machine = Doke.services && Doke.services.orders && Doke.services.orders.stateMachine;
    var meta = machine && machine.getStatusMeta(status) || {};
    return Object.assign({}, order, { status: status, statusLabel: meta.label, detailFlow: meta.flow, smartBadge: '' });
  }

  function repaintLoadedOrders() {
    var list = document.querySelector('.orders-list');
    var user = getCurrentUser();
    if (list && accessGranted && user) renderOrders(list, loadedOrders, user, { force: true });
  }

  function showPendingStatus(orderId, status) {
    pendingStatus.set(String(orderId), status);
    repaintLoadedOrders();
  }

  function settlePendingStatus(orderId, confirmedStatus) {
    pendingStatus.delete(String(orderId));
    if (confirmedStatus) {
      loadedOrders = loadedOrders.map(function (order) {
        return order && String(order.id) === String(orderId) ? withStatus(order, confirmedStatus) : order;
      });
      writeSnapshot(presentationAuthority(getCurrentUser()), loadedOrders);
    }
    repaintLoadedOrders();
  }


  function requestDeclineReason(kind) {
    if (window.DokeDeclineReasonDialog) return window.DokeDeclineReasonDialog.request({ kind: kind });
    window.DokeDialog.alert('Não foi possível abrir a justificativa. Recarregue a página e tente novamente.');
    return Promise.resolve(null);
  }

  function closeOrderActionMenus(exceptMenu) {
    Array.from(document.querySelectorAll('[data-order-actions-menu]')).forEach(function (menu) {
      if (exceptMenu && menu === exceptMenu) return;
      var button = menu.querySelector('[data-order-actions-toggle]');
      var popover = menu.querySelector('[data-order-actions-popover]');
      if (button) button.setAttribute('aria-expanded', 'false');
      if (popover) popover.hidden = true;
    });
  }

  document.addEventListener('click', function (event) {
    var toggle = event.target && event.target.closest && event.target.closest('[data-order-actions-toggle]');
    if (toggle) {
      var menu = toggle.closest('[data-order-actions-menu]');
      var popover = menu && menu.querySelector('[data-order-actions-popover]');
      if (!menu || !popover) return;

      event.preventDefault();
      event.stopPropagation();

      var willOpen = popover.hidden;
      closeOrderActionMenus(menu);
      popover.hidden = !willOpen;
      toggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      return;
    }

    if (!event.target.closest || !event.target.closest('[data-order-actions-menu]')) {
      closeOrderActionMenus();
    }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeOrderActionMenus();
  });

  document.addEventListener('click', function (event) {
    var cancelButton = event.target && event.target.closest && event.target.closest('[data-order-cancel-before-payment]');
    if (!cancelButton) return;

    var orderId = cancelButton.dataset.orderCancelBeforePayment || '';
    var ordersService = Doke.services && Doke.services.orders;
    if (!orderId || !ordersService || typeof ordersService.cancelBeforePayment !== 'function') return;

    event.preventDefault();
    event.stopPropagation();
    closeOrderActionMenus();

    getOrderForTransition(orderId).then(function (order) {
      if (!order || typeof ordersService.canCancelBeforePayment !== 'function' || !ordersService.canCancelBeforePayment(order, getCurrentUser())) {
        scheduleRender({ force: true });
        window.DokeDialog.alert('Este pedido já não pode ser cancelado por este fluxo.');
        return null;
      }
      return requestDeclineReason('cancel');
    }).then(function (reason) {
      if (!reason || !reason.trim()) return null;
      cancelButton.disabled = true;
      cancelButton.setAttribute('aria-busy', 'true');
      return ordersService.cancelBeforePayment(orderId, reason.trim(), { cancellationSource: 'orders-list' }).then(function () {
        scheduleRender({ force: true });
      });
    }).catch(function (error) {
      window.DokeDialog.alert(error && error.message ? error.message : 'Não foi possível cancelar o pedido.');
    }).finally(function () {
      cancelButton.disabled = false;
      cancelButton.removeAttribute('aria-busy');
    });
  });

  function removeOrdersFromList(orderIds) {
    var service = Doke.services && Doke.services.orders;
    if (!orderIds.length || !service || !service.removeFromList) return;
    window.DokeDialog.confirm(
      'Some só para você. A outra pessoa continua vendo e o registro fica guardado.',
      { title: 'Remover da minha lista?', confirmText: 'Remover', danger: true }
    ).then(function (confirmed) {
      if (!confirmed) return null;
      return Promise.all(orderIds.map(function (id) { return service.removeFromList(id); })).then(function () {
        scheduleRender({ force: true });
      });
    }).catch(function () {
      window.DokeDialog.alert('Não foi possível remover. Tente de novo.');
    });
  }

  // O que a pessoa já escreveu vai junto, para o próximo pedido do mesmo serviço.
  function carryRequestText(event) {
    var link = event.target && event.target.closest && event.target.closest('[data-order-replace]');
    var order = link && loadedOrders.find(function (item) { return String(item && item.id || '') === link.dataset.orderReplace; });
    if (!order || !getServiceCategory(order) || !order.details) return;
    try { window.sessionStorage.setItem('kontrat.guide.request', JSON.stringify({ category: getServiceCategory(order), text: order.details })); } catch (error) { /* sem armazenamento, escreve de novo */ }
  }
  document.addEventListener('click', carryRequestText);

  document.addEventListener('click', function (event) {
    var removeButton = event.target && event.target.closest && event.target.closest('[data-order-remove]');
    if (!removeButton) return;
    event.preventDefault();
    event.stopPropagation();
    closeOrderActionMenus();
    removeOrdersFromList([removeButton.dataset.orderRemove]);
  });

  // Na seleção, o botão só libera quando todos os marcados estão cancelados.
  document.addEventListener('click', function (event) {
    var bulk = event.target && event.target.closest && event.target.closest('[data-orders-remove-selected]');
    if (!bulk || bulk.disabled) return;
    event.preventDefault();
    removeOrdersFromList(Array.prototype.map.call(
      document.querySelectorAll('.orders-list .order-card.is-selected'),
      function (card) { return card.querySelector('[data-order-remove]'); }
    ).filter(Boolean).map(function (button) { return button.dataset.orderRemove; }));
  });

  function getOrderForTransition(orderId) {
    // The card on screen already carries the order; the server validates the
    // transition again, so reading it first would only delay the click.
    var shown = loadedOrders.find(function (item) { return String(item && item.id || '') === String(orderId || ''); });
    if (shown) return Promise.resolve(shown);
    var service = Doke.services && Doke.services.orders;
    if (service && typeof service.getById === 'function') return service.getById(orderId);
    var repository = Doke.repositories && Doke.repositories.orders;
    if (repository && typeof repository.listLocal === 'function') {
      var order = repository.listLocal({ currentUser: true }).find(function (item) {
        return String(item && item.id || '') === String(orderId || '');
      }) || null;
      return Promise.resolve(order);
    }
    return Promise.resolve(null);
  }

  function chatPaths(orderId) {
    var openChat = function () { window.DokeNavigate?.('mensagens.html?order=' + encodeURIComponent(orderId)); };
    return {
      talk: openChat,
      adjust: function () {
        window.sessionStorage.setItem('kontrat:pedir-ajuste', String(orderId));
        openChat();
      }
    };
  }

  // O profissional pede ajuda por um chamado de suporte: não mexe no pagamento nem abre contestação.
  function requestProfessionalHelp(orderId, trigger) {
    var order = getOrderForTransition(orderId);
    var orderTitle = String(order?.serviceTitle || order?.title || '').trim();
    var ticket = null;
    window.DokeIssueReportDialog?.request({
      trigger: trigger,
      role: 'professional',
      orderTitle: orderTitle,
      title: 'Pedir ajuda à Kontrat',
      text: 'Conte o que aconteceu. A resposta chega na página de Ajuda. O pagamento não muda.',
      submitLabel: 'Pedir ajuda',
      paths: chatPaths(orderId),
      onSubmit: async function (report) {
        ticket = await Doke.services.support.createTicket({
          category: 'orders',
          subject: ('Ajuda ao profissional: ' + (orderTitle || 'pedido')).slice(0, 120),
          message: report.reason + '\n\nPedido: ' + orderId
        });
      }
    }).then(function (report) {
      if (report) window.DokeDialog.alert('Pedido de ajuda enviado. Protocolo ' + ticket.protocol + '. Acompanhe a resposta em Ajuda.');
    });
  }

  document.addEventListener('click', function (event) {
    var payButton = event.target && event.target.closest && event.target.closest('[data-order-pay]');
    var releaseButton = event.target && event.target.closest && event.target.closest('[data-order-approve-completion]');
    if (payButton || releaseButton) {
      event.preventDefault();
      event.stopPropagation();
      if (payButton) payProposalHere(payButton);
      else releaseHere(releaseButton);
      return;
    }
    var rejectButton = event.target && event.target.closest && event.target.closest('[data-order-reject-proposal]');
    var completeButton = event.target && event.target.closest && event.target.closest('[data-order-complete]');
    var reviewButton = event.target && event.target.closest && event.target.closest('[data-order-review]');
    var problemButton = event.target && event.target.closest && event.target.closest('[data-order-problem]');
    var helpButton = event.target && event.target.closest && event.target.closest('[data-order-help]');
    if (helpButton) {
      event.preventDefault();
      event.stopPropagation();
      requestProfessionalHelp(helpButton.dataset.orderHelp, helpButton);
      return;
    }
    if (problemButton) {
      event.preventDefault();
      event.stopPropagation();
      var problemId = problemButton.dataset.orderProblem;
      window.DokeIssueReportDialog?.request({
        trigger: problemButton,
        beforeCompletion: true,
        title: 'Pedir ajuda à Kontrat',
        submitLabel: 'Pedir ajuda',
        paths: chatPaths(problemId),
        onSubmit: function (report) {
          return Doke.services.wallet.openDispute({ orderId: problemId, reason: report.reason, reasonCode: report.reasonCode });
        }
      }).then(function (report) { if (report) scheduleRender({ force: true }); });
      return;
    }
    if (reviewButton) {
      event.preventDefault();
      event.stopPropagation();
      var reviewId = reviewButton.dataset.orderReview;
      var reviewOrder = getOrderForTransition(reviewId);
      var reviewDispute = reviewOrder && getOrderDisputePresentation(getWalletDisputeForOrder(reviewOrder), reviewOrder);
      window.DokeReview.ask(reviewId, { administrative: ['resolvida', 'reembolsado'].includes(reviewDispute?.state) }).then(function (sent) {
        if (!sent) return;
        reviewRatings.set(reviewId, sent.rating);
        scheduleRender({ force: true });
      }).catch(function (error) {
        console.warn('[DokePedidos:review]', error);
        window.DokeDialog.alert('Não foi possível enviar a avaliação. Tente novamente.');
      });
      return;
    }
    if (completeButton) {
      event.preventDefault();
      event.stopPropagation();
      var completeId = completeButton.dataset.orderComplete;
      window.DokeChatDialog.confirm({ title: 'Marcar como concluído', text: 'O cliente vai conferir o serviço e aprovar para liberar o pagamento.', confirmText: 'Marcar como concluído' }).then(function (confirmed) {
        if (!confirmed) return null;
        completeButton.disabled = true;
        return Doke.financeRepository.requestOrderCompletion(completeId).then(function () {
          completionStates.delete(completeId);
          scheduleRender({ force: true });
        });
      }).catch(function (error) {
        console.warn('[DokePedidos:complete]', error);
        completeButton.disabled = false;
        window.DokeDialog.alert('Não foi possível marcar como concluído. Recarregue a página e confira se há cobrança em aberto.');
      });
      return;
    }
    if (!rejectButton) return;

    var orderId = rejectButton.dataset.orderRejectProposal;
    var ordersService = Doke.services && Doke.services.orders;
    if (!orderId || !ordersService) return;

    event.preventDefault();
    event.stopPropagation();

    getOrderForTransition(orderId).then(function (order) {
      if (!order || !canTransitionOrder(order, 'cancelled')) {
        scheduleRender({ force: true });
        window.DokeDialog.alert('Esta proposta já não pode ser alterada.');
        return;
      }

      if (typeof ordersService.rejectProposal !== 'function') throw new Error('Recusa de proposta indisponível.');
      return requestDeclineReason('reject').then(function (reason) {
        if (!reason || !reason.trim()) return;
        return getOrderForTransition(orderId).then(function (currentOrder) {
          if (!currentOrder || !canTransitionOrder(currentOrder, 'cancelled')) {
            scheduleRender({ force: true });
            window.DokeDialog.alert('Esta proposta já não pode ser recusada.');
            return;
          }
          var rejectLabel = rejectButton.querySelector('span') || rejectButton;
          rejectButton.disabled = true;
          rejectButton.setAttribute('aria-disabled', 'true');
          rejectLabel.textContent = 'Recusando...';
          return ordersService.rejectProposal(orderId, reason.trim(), {
            rejectionSource: 'orders-list',
            budgetId: rejectButton.closest('.order-card')?.dataset.proposalBudgetId
          }).then(function () {
            scheduleRender({ force: true });
          }).catch(function (error) {
            rejectButton.disabled = false;
            rejectButton.removeAttribute('aria-disabled');
            rejectLabel.textContent = 'Recusar';
            window.DokeDialog.alert(error && error.message ? error.message : 'Não foi possível recusar a proposta.');
          });
        });
      });
    }).catch(function (error) {
      scheduleRender({ force: true });
      window.DokeDialog.alert(error && error.message ? error.message : 'Não foi possível validar a proposta.');
    });
  });

  document.addEventListener('click', function (event) {
    var acceptButton = event.target && event.target.closest && event.target.closest('[data-order-accept]');
    var declineButton = event.target && event.target.closest && event.target.closest('[data-order-decline]');
    if (!acceptButton && !declineButton) return;

    var orderId = acceptButton ? acceptButton.dataset.orderAccept : declineButton.dataset.orderDecline;
    if (!orderId || !Doke.services || !Doke.services.orders) return;

    event.preventDefault();
    event.stopPropagation();

    getOrderForTransition(orderId).then(function (order) {
      var nextStatus = acceptButton ? 'accepted' : 'cancelled';
      if (!order || !canTransitionOrder(order, nextStatus)) {
        scheduleRender({ force: true });
        window.DokeDialog.alert('Esta ação não é permitida no estado atual do pedido.');
        return;
      }

      if (pendingStatus.has(String(orderId))) return;

      if (acceptButton) {
        var commandScope = String(getCurrentUser()?.id || '') + ':' + orderId;
        if (!acceptCommandKeys.has(commandScope)) {
          acceptCommandKeys.set(commandScope, 'order-accept:' + (window.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)));
        }
        var acceptOptions = { idempotencyKey: acceptCommandKeys.get(commandScope) };
        var acceptAuthority = presentationAuthority(getCurrentUser());
        var acceptExperience = window.DokeOrders && window.DokeOrders.experience;
        showPendingStatus(orderId, 'accepted');
        var acceptTask = acceptExperience && typeof acceptExperience.mutateStatus === 'function'
          ? acceptExperience.mutateStatus({ orderId: orderId, action: 'accept', args: [acceptOptions], card: acceptButton.closest('.order-card') })
          : Doke.services.orders.accept(orderId, acceptOptions);

        acceptTask.then(function (saved) {
          if (acceptAuthority !== presentationAuthority(getCurrentUser())) return;
          settlePendingStatus(orderId, 'accepted');
          scheduleRender({ force: true });
          var target = window.DokeOrders.data.getMessagesHref(saved && saved.id ? saved : order);
          var navigate = Doke.navigation && Doke.navigation.go || window.DokeNavigate;
          if (typeof navigate === 'function') navigate(target, { source: 'orders-open-conversation' });
          else window.location.assign(target);
        }).catch(function (error) {
          if (acceptAuthority !== presentationAuthority(getCurrentUser())) return;
          if (error && error.code === 'DOKE_ORDER_ACCEPTED_CONVERSATION_PENDING') {
            settlePendingStatus(orderId, 'accepted');
            scheduleRender({ force: true });
            window.DokeDialog.alert(error.message);
            return;
          }
          settlePendingStatus(orderId, '');
          window.DokeDialog.alert(error && error.message ? error.message : 'Não foi possível aceitar o pedido.');
        });
        return;
      }

      requestDeclineReason('decline').then(function (reason) {
        if (!reason || !reason.trim()) return;
        return getOrderForTransition(orderId).then(function (currentOrder) {
          if (!currentOrder || !canTransitionOrder(currentOrder, 'cancelled')) {
            scheduleRender({ force: true });
            window.DokeDialog.alert('Este pedido já não pode ser recusado.');
            return;
          }

          var declineExperience = window.DokeOrders && window.DokeOrders.experience;
          showPendingStatus(orderId, 'cancelled');
          var declineTask = declineExperience && typeof declineExperience.mutateStatus === 'function'
            ? declineExperience.mutateStatus({ orderId: orderId, action: 'decline', args: [reason.trim()], card: declineButton.closest('.order-card') })
            : Doke.services.orders.decline(orderId, reason.trim());

          return declineTask.then(function () {
            settlePendingStatus(orderId, 'cancelled');
            scheduleRender({ force: true });
          }).catch(function (error) {
            settlePendingStatus(orderId, '');
            window.DokeDialog.alert(error && error.message ? error.message : 'Não foi possível recusar o pedido.');
          });
        });
      });
    }).catch(function (error) {
      scheduleRender({ force: true });
      window.DokeDialog.alert(error && error.message ? error.message : 'Não foi possível validar o estado do pedido.');
    });
  });


  function scheduleRender(options) {
    window.requestAnimationFrame(function () { render(options); });
  }

  window.DokeHydrateLocalOrders = function DokeHydrateLocalOrders(options) {
    options = options || {};
    if (options.accessGranted === true) accessGranted = true;
    return render(Object.assign({ force: true }, options));
  };
  window.DokeLockLocalOrders = lockOrders;

  var orderPollBusy = false;
  function pollActiveOrders() {
    if (orderPollBusy || !accessGranted || document.body?.dataset.page !== 'pedidos') return;
    if (!Doke.services?.orders?.getOrdersProviderStatus?.()?.ordersApiActive) return;
    if (!loadedOrders.some(function (order) { return ['in_progress', 'disputed'].includes(order.status); })) return;
    orderPollBusy = true;
    render({ background: true }).catch(function () {
      // Keep the last confirmed list during a temporary connection loss.
    }).finally(function () { orderPollBusy = false; });
  }
  window.setInterval(pollActiveOrders, 8000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) pollActiveOrders(); });

  document.addEventListener('doke:route-ready', function () {
    if (accessGranted) scheduleRender({ force: true });
  });
  document.addEventListener('doke:stable-route-ready', function () {
    if (accessGranted) scheduleRender({ force: true });
  });
  document.addEventListener('doke:auth-session-change', function () {
    if (!getCurrentUser()) writeSnapshot('', []);
    lockOrders();
  });
  document.addEventListener('doke:route-leaving', function (event) {
    if (event.detail && event.detail.from === '/pedidos.html') accessGranted = false;
  });
  document.addEventListener('doke:order-created', function () { scheduleRender({ force: true }); });
  document.addEventListener('kontrat:order-visit-changed', function () { scheduleRender({ force: true }); });
  document.addEventListener('kontrat:order-showcase-changed', function () { scheduleRender({ force: true }); });
  document.addEventListener('doke:order-status-changed', function () { scheduleRender({ force: true }); });
  document.addEventListener('doke:orders-experience-updated', function () { scheduleRender(); });
  document.addEventListener('doke:wallet-receivable-created', function () { scheduleRender({ force: true }); });
  document.addEventListener('doke:wallet-receivable-updated', function () { scheduleRender({ force: true }); });
  document.addEventListener('doke:wallet-dispute-opened', function () { scheduleRender({ force: true }); });
  document.addEventListener('doke:wallet-dispute-resolved', function () { scheduleRender({ force: true }); });
  document.addEventListener('doke:wallet-dispute-responded', function () { scheduleRender({ force: true }); });
  document.addEventListener('doke:order-dispute-synced', function () { scheduleRender({ force: true }); });
})();
