(function () {
  'use strict';

  const PAYMENT_CONTROLLER_VERSION = '20261212-charge-checkout-v1';
  const Doke = window.Doke || (window.Doke = {});

  let latestPaymentState = {
    page: 'pagamento',
    route: 'pagamento-profissional',
    initialized: false,
    status: 'idle',
    method: 'Pix',
    total: null,
    orderId: '',
    conversationId: '',
    messageId: '',
    modalOpen: false,
    error: '',
    updatedAt: null
  };

  function getLatest() {
    return Object.assign({}, latestPaymentState);
  }

  function publishLatestPaymentState(patch) {
    latestPaymentState = Object.assign({}, latestPaymentState, patch || {}, {
      updatedAt: new Date().toISOString()
    });

    if (Doke.state && typeof Doke.state.merge === 'function') {
      Doke.state.merge('controllers.pagamento', getLatest());
    }

    return getLatest();
  }

  function initPaymentProfessional() {
    const root = document.querySelector('[data-payment-page]');
    if (!root) return;
    if (root.dataset.paymentControllerInitialized === PAYMENT_CONTROLLER_VERSION) {
      return publishLatestPaymentState({ initialized: true, status: latestPaymentState.status || 'ready' });
    }
    root.dataset.paymentControllerInitialized = PAYMENT_CONTROLLER_VERSION;

  let paymentContextResolved = false;

  const hydration = window.DokePageHydration?.create({
    page: 'pagamento',
    root,
    emptySelectors: ['[data-state-empty]'],
    loadingSelectors: ['[data-state-loading]'],
    errorSelectors: ['[data-state-error]'],
    skeletonSelectors: ['[data-payment-hydration-skeleton]'],
    readySelectors: ['[data-payment-hydration-ready]'],
    skeletonMode: 'hard-load',
    readyPolicy: 'after-skeleton',
    preserveReadyDuringHydration: true,
    revealReadyOnEmpty: false,
    waitFor: ['dom', 'auth', 'payment-context'],
    minDuration: 0,
    maxDuration: 8000,
    hasItems: () => paymentContextResolved
  }) || null;
  hydration?.start();

  let baseTotal = 280;
  const POINTS_DISCOUNT = 23;

  const pageParams = new URLSearchParams(window.location.search || '');
  // Proposta paga em modo de teste: não há cobrança no chat, e o valor vem do orçamento do pedido.
  const isChargeCheckout = pageParams.get('source') === 'charge';
  // Proposta e cobrança extra usam a mesma tela de pagamento de teste.
  const isQuoteCheckout = isChargeCheckout || pageParams.get('source') === 'quote';
  // O pagamento de teste é um cartão só: o que é da cobrança completa sai antes de qualquer leitura da tela.
  if (isQuoteCheckout) {
    root.classList.add('payment-screen--compact');
    root.querySelectorAll('[data-payment-full]').forEach((node) => node.remove());
  }

  const methodButtons = Array.from(root.querySelectorAll('[data-payment-method]'));
  const cardFields = root.querySelector('[data-card-fields]');
  const cardEmpty = root.querySelector('[data-card-empty]');
  const addCardButton = root.querySelector('[data-add-card]');
  const methodTitle = root.querySelector('[data-payment-method-title]');
  const methodCopy = root.querySelector('[data-payment-method-copy]');
  const summaryMethod = root.querySelector('[data-summary-method]');
  const summaryTotal = root.querySelector('[data-summary-total]');
  const pointsInput = root.querySelector('[data-points-input]');
  const pointsRow = root.querySelector('[data-summary-points-row]');
  const pointsDiscount = root.querySelector('[data-summary-points-discount]');
  const submitButton = root.querySelector('[data-payment-submit]');
  const confirmInput = root.querySelector('[data-payment-confirm-input]');
  const errorMessage = root.querySelector('[data-payment-error]');
  const modal = document.querySelector('[data-payment-modal]');
  const modalError = modal ? modal.querySelector('[data-payment-modal-error]') : null;
  const panels = modal ? Array.from(modal.querySelectorAll('[data-modal-panel]')) : [];
  const pixPaidButton = modal ? modal.querySelector('[data-pix-paid]') : null;
  const copyPixButton = modal ? modal.querySelector('[data-copy-pix]') : null;
  const showReceiptButton = modal ? modal.querySelector('[data-show-receipt]') : null;
  const receipt = modal ? modal.querySelector('[data-payment-receipt]') : null;
  const pixCode = modal ? modal.querySelector('[data-pix-code]') : null;
  const modalTotal = modal ? modal.querySelector('[data-modal-total]') : null;
  const receiptTotal = modal ? modal.querySelector('[data-receipt-total]') : null;

  let selectedMethod = 'Pix';
  let cardFormOpen = false;
  let walletBalance = null;
  let walletBalanceLoaded = false;

  const paymentContext = {
    orderId: pageParams.get('order') || pageParams.get('orderId') || '',
    conversationId: pageParams.get('conversation') || pageParams.get('conversationId') || '',
    messageId: pageParams.get('message') || pageParams.get('messageId') || ''
  };
  const hasRequestedPaymentContext = () => Boolean(
    normalizeText(paymentContext.orderId)
    || normalizeText(paymentContext.conversationId)
    || normalizeText(paymentContext.messageId)
  );
  let currentOrder = null;
  let currentConversation = null;
  let currentCharge = null;
  let quoteCents = 0;
  let paymentRegistered = false;
  let paymentTask = null;
  let completionRegistered = false;
  let completionTask = null;

  publishLatestPaymentState({
    initialized: true,
    status: 'initializing',
    method: selectedMethod,
    orderId: paymentContext.orderId,
    conversationId: paymentContext.conversationId,
    messageId: paymentContext.messageId
  });

  function normalizeText(value) {
    return String(value || '').trim();
  }

  function cloneValue(value) {
    if (value == null) return value;
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (error) {
      return value;
    }
  }

  function isActualChargeMessage(conversation, message) {
    if (!message || String(message.type || '').toLowerCase() !== 'charge') return false;
    const explicitKind = normalizeText(message.financialKind || message.kind || '').toLowerCase();
    if (explicitKind === 'proposal') return false;
    if (explicitKind === 'charge' || message.chargeCreatedAt || message.chargeStatus) return true;
    const chargeMessageId = normalizeText(conversation?.order?.chargeMessageId || '');
    return Boolean(chargeMessageId) && String(message.id || message.messageId || '') === chargeMessageId;
  }

  function setPaymentOperationState(state, detail) {
    const nextState = normalizeText(state || 'idle') || 'idle';
    root.dataset.paymentOperationState = nextState;
    document.body.dataset.paymentOperationState = nextState;
    document.dispatchEvent(new CustomEvent('doke:payment-operation-state', {
      detail: Object.assign({ state: nextState }, detail || {})
    }));
  }

  function setPaymentActionPending(isPending) {
    if (!submitButton) return;
    submitButton.dataset.actionState = isPending ? 'loading' : 'idle';
    submitButton.setAttribute('aria-busy', String(Boolean(isPending)));
    submitButton.disabled = Boolean(isPending) || !(confirmInput && confirmInput.checked);
    submitButton.setAttribute('aria-disabled', String(submitButton.disabled));
    submitButton.textContent = isPending ? 'Confirmando pagamento…' : 'Confirmar pagamento';
    if (!isPending) updateSubmitState();
  }

  function invalidatePaymentDomains() {
    const experience = window.Doke?.experience;
    if (experience?.cache?.invalidate) {
      ['orders:', 'messages:', 'notifications:', 'wallet:'].forEach((prefix) => {
        experience.cache.invalidate(prefix, { prefix: true });
      });
    }

    const router = window.Doke?.stableShellRouter;
    if (router?.invalidate) {
      ['pagamento-profissional.html', 'pedidos.html', 'mensagens.html', 'notificacoes.html', 'carteira.html'].forEach((href) => router.invalidate(href));
    }
  }

  function getOrderCode(order) {
    const raw = normalizeText(order && order.id || paymentContext.orderId || 'DK-2048');
    if (!raw) return '#DK-2048';
    if (raw.charAt(0) === '#') return raw;
    return raw.indexOf('order_') === 0 ? `#${raw.replace(/^order_/, 'DK-')}` : `#${raw}`;
  }

  function currencyToNumber(value) {
    const normalized = normalizeText(value).replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
    const parsed = Number(normalized);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 280;
  }

  function getOrderRepository() {
    return window.Doke?.repositories?.orders || null;
  }

  function getMessagesRepository() {
    return window.Doke?.repositories?.messages || null;
  }

  function getOrdersService() {
    return window.Doke?.services?.orders || null;
  }

  function getWalletService() {
    return window.Doke?.services?.wallet || null;
  }

  function getPaymentService() {
    return window.Doke?.services?.payments || null;
  }

  function setTextAll(selector, value) {
    const text = normalizeText(value);
    if (!text) return;
    document.querySelectorAll(selector).forEach((node) => {
      node.textContent = text;
    });
  }

  function setHrefAll(selector, value) {
    if (!value) return;
    document.querySelectorAll(selector).forEach((node) => {
      node.setAttribute('href', value);
    });
  }

  function resolveCharge(conversation) {
    const messages = Array.isArray(conversation?.messages) ? conversation.messages : [];
    if (paymentContext.messageId) {
      const byId = messages.find((message) => String(message.id || '') === String(paymentContext.messageId));
      if (isActualChargeMessage(conversation, byId)) return byId;
    }
    return messages.slice().reverse().find((message) => isActualChargeMessage(conversation, message)) || null;
  }

  function getMessageTimeValue(message) {
    const raw = message?.createdAt || message?.creatédAt || message?.updatedAt || '';
    const date = raw ? new Date(raw) : null;
    return date && !Number.isNaN(date.getTime()) ? date.getTime() : 0;
  }

  function findLatestChargeConversation(conversations) {
    return (Array.isArray(conversations) ? conversations : []).reduce((best, conversation) => {
      const charge = resolveCharge(conversation);
      if (!charge) return best;
      const orderId = normalizeText(conversation.orderId || conversation.order?.id || '');
      if (paymentContext.orderId && orderId && String(orderId) !== String(paymentContext.orderId)) return best;
      const score = getMessageTimeValue(charge) || getMessageTimeValue(conversation) || 0;
      if (!best || score >= best.score) return { conversation, charge, score };
      return best;
    }, null);
  }

  function resolveFallbackPaymentContext() {
    const messagesRepository = getMessagesRepository();
    if (!messagesRepository?.list) return Promise.resolve(null);
    return messagesRepository.list({
      currentUser: true,
      orderId: paymentContext.orderId || undefined
    }).then((conversations) => {
      const match = findLatestChargeConversation(conversations);
      if (!match) return null;
      currentConversation = match.conversation || currentConversation;
      currentCharge = match.charge || currentCharge;
      if (!paymentContext.conversationId && currentConversation?.id) paymentContext.conversationId = currentConversation.id;
      if (!paymentContext.messageId && currentCharge?.id) paymentContext.messageId = currentCharge.id;
      if (!paymentContext.orderId && (currentConversation?.orderId || currentConversation?.order?.id)) {
        paymentContext.orderId = currentConversation.orderId || currentConversation.order.id;
      }
      if (!currentOrder && currentConversation?.order) currentOrder = currentConversation.order;
      return match;
    });
  }

  function buildConversationUrl(extraParams) {
    const params = new URLSearchParams();
    if (paymentContext.orderId) params.set('order', paymentContext.orderId);
    if (paymentContext.conversationId) params.set('conversation', paymentContext.conversationId);
    Object.entries(extraParams || {}).forEach(([key, value]) => {
      if (value != null && value !== '') params.set(key, value);
    });
    const query = params.toString();
    return query ? `mensagens.html?${query}` : 'mensagens.html';
  }

  function buildOrderUrl() {
    return paymentContext.orderId ? `pedidos.html?order=${encodeURIComponent(paymentContext.orderId)}` : 'pedidos.html';
  }

  function applyPaymentContext() {
    const order = currentOrder || {};
    const conversation = currentConversation || {};
    const charge = currentCharge || {};
    const providerName = order.providerName || order.professionalName || conversation.peerName || conversation.name || 'Profissional Doke';
    const serviceTitle = order.serviceTitle || order.title || conversation.order?.title || 'Pedido de serviço';
    const amount = charge.amount || order.proposalAmount || order.budget || 'R$ 280,00';
    const installments = charge.installments || order.proposalInstallments || order.payment || 'À vista';
    const orderCode = getOrderCode(order);

    baseTotal = currencyToNumber(amount);
    setTextAll('[data-payment-provider-name]', providerName);
    setTextAll('[data-payment-service-title]', serviceTitle);
    setTextAll('[data-payment-order-code]', orderCode);
    setTextAll('[data-payment-amount]', amount);
    setTextAll('[data-payment-installments]', installments);
    setTextAll('[data-payment-status-text]', charge.paid ? 'Pagamento confirmado' : 'Aguardando pagamento');
    setTextAll('[data-payment-date]', charge.time || 'Hoje');
    setTextAll('[data-modal-total], [data-receipt-total], [data-summary-total], [data-summary-subtotal]', amount);
    setTextAll('[data-payment-modal-description]', 'Está quase lá...');
    setTextAll('[data-payment-success-copy]', `Seu pagamento de ${amount} para ${providerName} foi registrado. O pedido agora está em andamento.`);
    setTextAll('[data-finish-provider-name]', providerName);
    setTextAll('[data-finish-service-title]', serviceTitle);
    setTextAll('[data-finish-amount]', amount);
    setTextAll('[data-finish-order-code]', orderCode);
    setHrefAll('[data-payment-order-link]', buildOrderUrl());
    setHrefAll('[data-payment-conversation-link]', buildConversationUrl());
    setHrefAll('[data-payment-issue-link]', buildConversationUrl({ issue: '1' }));
    setHrefAll('[data-payment-success-conversation-link]', buildConversationUrl({ payment: 'success' }));
    updateTotals();
    publishLatestPaymentState({
      status: charge.paid ? 'paid' : 'ready',
      method: selectedMethod,
      total: formatCurrency(getCurrentTotal()),
      orderId: paymentContext.orderId || order.id || '',
      conversationId: paymentContext.conversationId || conversation.id || '',
      messageId: paymentContext.messageId || charge.id || '',
      providerName: providerName,
      serviceTitle: serviceTitle
    });
  }

  function resolvePaymentContextValidation() {
    if (!currentConversation || !currentCharge || !isActualChargeMessage(currentConversation, currentCharge)) {
      return Object.freeze({ valid: false, reason: 'charge_not_found' });
    }
    const orderId = paymentContext.orderId || currentOrder?.id || currentConversation?.orderId || currentConversation?.order?.id || '';
    if (!orderId) return Object.freeze({ valid: false, reason: 'order_not_found' });
    const amount = normalizeText(currentCharge.amount || currentOrder?.proposalAmount || currentOrder?.budget || '');
    if (!amount) return Object.freeze({ valid: false, reason: 'amount_not_found' });
    paymentContext.orderId = orderId;
    paymentContext.conversationId = paymentContext.conversationId || currentConversation.id || '';
    paymentContext.messageId = paymentContext.messageId || currentCharge.id || currentCharge.messageId || '';
    return Object.freeze({ valid: true, reason: 'ready' });
  }

  function chosenTestMethod() {
    return root.querySelector('[data-payment-test-methods] input:checked')?.value || 'pix';
  }

  function applyQuoteRestrictions() {
    // O comprovante da página é de demonstração; a proposta paga não mostra comprovante inventado.
    modal?.querySelector('[data-payment-receipt]')?.remove();
    modal?.querySelector('[data-modal-panel="success"] .payment-badge')?.remove();
    const avatar = root.querySelector('.payment-avatar');
    const provider = normalizeText(currentOrder?.providerName || currentOrder?.professionalName).replace(/^@/, '');
    if (avatar && provider) avatar.textContent = provider.slice(0, 2).toUpperCase();
    const note = root.querySelector('[data-payment-test-note]');
    const methods = root.querySelector('[data-payment-test-methods]');
    if (methods) methods.hidden = Boolean(currentCharge?.paid);
    const points = root.querySelector('[data-payment-test-points]');
    if (points) points.hidden = Boolean(currentCharge?.paid);
    const installments = chosenTestMethod() === 'credit_card' ? Number(currentCharge?.installmentCount) || 1 : 1;
    if (note) {
      note.textContent = installments > 1 ? `Teste em ${installments}x sem juros, nada é cobrado` : 'Pagamento de teste, nada é cobrado';
      note.hidden = false;
    }
  }

  function loadQuoteContext() {
    const ordersService = getOrdersService();
    const finance = window.Doke?.financeRepository;
    if (!paymentContext.orderId || !ordersService?.getById || !finance?.payQuoteSandbox || !finance?.payChargeSandbox) {
      return Promise.resolve(settleEmptyPaymentContext('quote_unavailable'));
    }
    return Promise.all([
      ordersService.getById(paymentContext.orderId),
      isChargeCheckout ? finance.loadCharges([paymentContext.messageId]) : finance.loadPayments({ fresh: true })
    ]).then(([order, rows]) => {
      const charge = isChargeCheckout ? (rows || [])[0] : null;
      const paid = isChargeCheckout ? charge?.status === 'paid' : (rows || []).some((payment) => (
        String(payment.orderId) === String(paymentContext.orderId) && payment.syncStatus === 'synced'
        && ['held', 'released'].includes(normalizeText(payment.status))
      ));
      const cents = Number(isChargeCheckout ? charge?.amount_cents : order?.amountCents) || 0;
      const payableStatus = isChargeCheckout ? 'in_progress' : 'quoted';
      if (!order || !(cents > 0) || !(paid || normalizeText(order.status) === payableStatus)) {
        return settleEmptyPaymentContext('quote_not_payable');
      }
      currentOrder = order;
      quoteCents = cents;
      currentCharge = {
        amount: formatCurrency(cents / 100),
        installmentCount: charge?.installments || 1,
        paid
      };
      paymentContextResolved = true;
      applyPaymentContext();
      applyQuoteRestrictions();
      updateSubmitState();
      return Object.freeze({ empty: false, reason: 'ready' });
    });
  }

  function settleEmptyPaymentContext(reason) {
    paymentContextResolved = false;
    currentOrder = null;
    currentConversation = null;
    currentCharge = null;
    publishLatestPaymentState({
      status: 'empty-context',
      emptyReason: reason || 'payment_context_missing',
      error: ''
    });
    return Object.freeze({ empty: true, reason: reason || 'payment_context_missing' });
  }

  function loadPaymentContext() {
    publishLatestPaymentState({ status: 'loading-context', error: '' });
    if (!hasRequestedPaymentContext()) {
      return Promise.resolve(settleEmptyPaymentContext('route_context_missing'));
    }
    if (isQuoteCheckout) {
      return loadQuoteContext().catch((error) => {
        paymentContextResolved = false;
        publishLatestPaymentState({
          status: 'context-error',
          error: error && error.message ? error.message : 'Não foi possível carregar a proposta.'
        });
        throw error;
      });
    }
    const orderRepository = getOrderRepository();
    const messagesRepository = getMessagesRepository();
    const orderTask = paymentContext.orderId && orderRepository?.getById
      ? orderRepository.getById(paymentContext.orderId)
      : Promise.resolve(null);
    const conversationTask = paymentContext.conversationId && messagesRepository?.getById
      ? messagesRepository.getById(paymentContext.conversationId)
      : Promise.resolve(null);

    return Promise.all([orderTask, conversationTask]).then(([order, conversation]) => {
      currentOrder = order || null;
      currentConversation = conversation || null;
      currentCharge = resolveCharge(conversation);
      if (!paymentContext.orderId && currentConversation?.orderId) paymentContext.orderId = currentConversation.orderId;
      if (!currentOrder && currentConversation?.order) currentOrder = currentConversation.order;
      if (currentCharge) return null;
      return resolveFallbackPaymentContext();
    }).then(() => {
      if (paymentContext.orderId && !currentOrder && orderRepository?.getById) {
        return orderRepository.getById(paymentContext.orderId).then((order) => {
          currentOrder = order || currentOrder;
        });
      }
      return null;
    }).then(() => {
      const validation = resolvePaymentContextValidation();
      if (!validation.valid) return settleEmptyPaymentContext(validation.reason);
      paymentContextResolved = true;
      applyPaymentContext();
      return loadWalletBalance().then(() => Object.freeze({ empty: false, reason: 'ready' }));
    }).catch((error) => {
      paymentContextResolved = false;
      publishLatestPaymentState({
        status: 'context-error',
        error: error && error.message ? error.message : 'Não foi possível carregar a cobrança.'
      });
      throw error;
    });
  }


  function registerQuotePayment() {
    const finance = window.Doke?.financeRepository;
    const orderId = paymentContext.orderId;
    if (!orderId || !(quoteCents > 0) || currentCharge?.paid || !finance?.payQuoteSandbox) {
      return Promise.reject(new Error('Esta proposta não está disponível para pagamento.'));
    }
    paymentRegistered = true;
    setPaymentOperationState('submitting', { action: 'confirm-payment' });
    setPaymentActionPending(true);
    const payment = isChargeCheckout
      ? finance.payChargeSandbox(paymentContext.messageId, quoteCents, chosenTestMethod())
      : finance.payQuoteSandbox(orderId, quoteCents, chosenTestMethod());
    paymentTask = payment.then(() => {
      currentCharge = Object.assign({}, currentCharge, { paid: true });
      invalidatePaymentDomains();
      applyPaymentContext();
      applyQuoteRestrictions();
      setPaymentOperationState('success', { action: 'confirm-payment' });
      return currentOrder;
    }).catch((error) => {
      console.warn('[DokePayment:quote]', error);
      setPaymentOperationState(navigator.onLine === false ? 'offline' : 'error', { action: 'confirm-payment' });
      throw new Error('Não foi possível pagar. Volte à conversa, recarregue e tente novamente.');
    }).finally(() => {
      paymentRegistered = false;
      paymentTask = null;
      setPaymentActionPending(false);
    });
    return paymentTask;
  }

  function registerPayment() {
    if (paymentTask) return paymentTask;
    if (isQuoteCheckout) return registerQuotePayment();

    const paymentService = getPaymentService();
    const orderId = paymentContext.orderId || currentOrder?.id || currentConversation?.orderId;
    if (!orderId || !paymentService?.confirmChargePayment) {
      return Promise.reject(new Error('Comando canônico de pagamento indisponível.'));
    }
    if (!isActualChargeMessage(currentConversation, currentCharge)) {
      return Promise.reject(new Error('O pagamento só pode ser iniciado a partir de uma cobrança válida.'));
    }

    publishLatestPaymentState({ status: 'registering-payment', error: '' });
    paymentRegistered = true;
    setPaymentOperationState('submitting', { action: 'confirm-payment' });
    setPaymentActionPending(true);

    const usesPoints = Boolean(pointsInput && pointsInput.checked);
    const discountAmount = usesPoints ? POINTS_DISCOUNT : 0;

    paymentTask = paymentService.confirmChargePayment(orderId, {
      conversationId: paymentContext.conversationId || currentConversation?.id || '',
      messageId: paymentContext.messageId || currentCharge?.id || '',
      chargeMessageId: paymentContext.messageId || currentCharge?.id || '',
      method: selectedMethod,
      amount: getCurrentTotal(),
      chargedAmount: getCurrentTotal(),
      grossAmount: baseTotal,
      discountAmount
    }).then((result) => {
      if (!result || !result.payment || result.payment.status !== 'held') {
        throw new Error('O pagamento não foi confirmado em garantia.');
      }
      currentOrder = result.order || currentOrder;
      currentConversation = result.conversation || currentConversation;
      currentCharge = result.charge || resolveCharge(currentConversation) || currentCharge;
      paymentContext.orderId = currentOrder?.id || paymentContext.orderId;
      paymentContext.conversationId = currentConversation?.id || paymentContext.conversationId;
      paymentContext.messageId = currentCharge?.id || paymentContext.messageId;
      invalidatePaymentDomains();
      applyPaymentContext();
      setPaymentOperationState('success', { action: 'confirm-payment' });
      publishLatestPaymentState({ status: 'paid', error: '' });
      return currentOrder;
    }).catch((error) => {
      setPaymentOperationState(navigator.onLine === false ? 'offline' : 'error', { action: 'confirm-payment' });
      publishLatestPaymentState({
        status: 'payment-error',
        error: error && error.message ? error.message : 'Não foi possível registrar o pagamento.'
      });
      throw error;
    }).finally(() => {
      paymentRegistered = false;
      paymentTask = null;
      setPaymentActionPending(false);
    });

    return paymentTask;
  }

  function setCompletionActionPending(isPending) {
    if (!finishOrderSubmit) return;
    finishOrderSubmit.dataset.actionState = isPending ? 'loading' : 'idle';
    finishOrderSubmit.setAttribute('aria-busy', String(Boolean(isPending)));
    finishOrderSubmit.disabled = Boolean(isPending);
    finishOrderSubmit.setAttribute('aria-disabled', String(Boolean(isPending)));
    finishOrderSubmit.textContent = isPending ? 'Finalizando pedido…' : 'Finalizar pedido';
  }

  function registerCompletion() {
    if (completionTask) return completionTask;

    const paymentService = getPaymentService();
    const orderId = paymentContext.orderId || currentOrder?.id || currentConversation?.orderId;
    if (!orderId || !paymentService?.confirmCompletion) {
      return Promise.reject(new Error('Comando canônico de confirmação da conclusão indisponível.'));
    }

    publishLatestPaymentState({ status: 'registering-completion', error: '' });
    completionRegistered = true;
    setPaymentOperationState('submitting', { action: 'complete-order' });
    setCompletionActionPending(true);

    completionTask = paymentService.confirmCompletion(orderId, {
      conversationId: paymentContext.conversationId || currentConversation?.id || '',
      messageId: paymentContext.messageId || currentCharge?.id || '',
      chargeMessageId: paymentContext.messageId || currentCharge?.id || ''
    }).then((result) => {
      if (!result?.order || result.order.status !== 'completed') {
        throw new Error('A conclusão não foi confirmada pelo domínio.');
      }
      if (!result?.payment || result.payment.status !== 'released') {
        throw new Error('O pagamento em garantia não foi liberado.');
      }
      currentOrder = result.order || currentOrder;
      currentConversation = result.conversation || currentConversation;
      currentCharge = result.charge || resolveCharge(currentConversation) || currentCharge;
      paymentContext.orderId = currentOrder?.id || paymentContext.orderId;
      paymentContext.conversationId = currentConversation?.id || paymentContext.conversationId;
      paymentContext.messageId = currentCharge?.id || paymentContext.messageId;
      invalidatePaymentDomains();
      applyPaymentContext();
      setPaymentOperationState('success', { action: 'complete-order' });
      publishLatestPaymentState({ status: 'completed', error: '' });
      return currentOrder;
    }).catch((error) => {
      completionRegistered = false;
      setPaymentOperationState(navigator.onLine === false ? 'offline' : 'error', { action: 'complete-order' });
      publishLatestPaymentState({
        status: 'completion-error',
        error: error && error.message ? error.message : 'Não foi possível finalizar o pedido.'
      });
      throw error;
    }).finally(() => {
      completionTask = null;
      setCompletionActionPending(false);
    });

    return completionTask;
  }

  function formatCurrency(value) {
    return value.toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    });
  }

  function getCurrentTotal() {
    const usesPoints = Boolean(pointsInput && pointsInput.checked);
    return Math.max(baseTotal - (usesPoints ? POINTS_DISCOUNT : 0), 0);
  }

  function updateTotals() {
    const usesPoints = Boolean(pointsInput && pointsInput.checked);
    const total = getCurrentTotal();
    const formattedTotal = formatCurrency(total);

    if (pointsRow) pointsRow.hidden = !usesPoints;
    if (pointsDiscount) pointsDiscount.textContent = `-${formatCurrency(POINTS_DISCOUNT)}`;
    if (summaryTotal) summaryTotal.textContent = formattedTotal;
    if (modalTotal) modalTotal.textContent = formattedTotal;
    if (receiptTotal) receiptTotal.textContent = formattedTotal;
    if (pixCode) {
      const orderCode = getOrderCode(currentOrder || {}).replace(/[^A-Z0-9]/gi, '').toUpperCase() || 'DOKE';
      pixCode.textContent = `DOKE-PIX-${orderCode}-${total.toFixed(2)}`;
    }
    updateWalletMethodCopy();
    publishLatestPaymentState({
      method: selectedMethod,
      total: formattedTotal
    });

  }

  function setSelectedMethod(method) {
    selectedMethod = method;

    methodButtons.forEach((button) => {
      const isSelected = button.dataset.paymentMethod === method;
      const input = button.querySelector('input[type="radio"]');
      button.classList.toggle('is-selected', isSelected);
      if (input) input.checked = isSelected;
    });

    if (summaryMethod) summaryMethod.textContent = method;
    const methodDetails = {
      Pix: {
        title: 'Pagamento rápido e protegido',
        copy: 'O QR Code e o código Pix serão gerados após a confirmação.'
      },
      'Cartão de crédito': {
        title: 'Pagamento protegido no cartão',
        copy: 'Adicione um cartão para concluir o pagamento com crédito.'
      },
      'Cartão de débito': {
        title: 'Débito em uma única cobrança',
        copy: 'Adicione um cartão para concluir o pagamento à vista.'
      },
      'Saldo Doke': {
        title: 'Use o saldo da sua carteira',
        copy: 'O valor será debitado do seu saldo Doke após a confirmação.'
      }
    };
    const detail = methodDetails[method] || methodDetails.Pix;
    if (methodTitle) methodTitle.textContent = detail.title;
    if (methodCopy) methodCopy.textContent = detail.copy;
    updateCardPaymentState();
    updateWalletMethodCopy();
    publishLatestPaymentState({ method: selectedMethod });
  }

  function isCardMethod(method) {
    return method === 'Cartão de crédito' || method === 'Cartão de débito';
  }

  function updateCardPaymentState() {
    const needsCard = isCardMethod(selectedMethod);

    if (cardEmpty) cardEmpty.hidden = !needsCard || cardFormOpen;
    if (cardFields) cardFields.hidden = !needsCard || !cardFormOpen;
  }

  function updateWalletMethodCopy() {
    if (selectedMethod !== 'Saldo Doke' || !methodCopy) return;
    const total = getCurrentTotal();
    if (!walletBalanceLoaded) {
      methodCopy.textContent = 'Validando saldo disponível na sua carteira.';
      return;
    }
    if (walletBalance >= total) {
      methodCopy.textContent = `Saldo disponível: ${formatCurrency(walletBalance)}. O valor será debitado após a confirmação.`;
      return;
    }
    methodCopy.textContent = `Saldo disponível: ${formatCurrency(walletBalance || 0)}. Saldo insuficiente para este pagamento.`;
  }

  function loadWalletBalance() {
    const walletService = getWalletService();
    if (!walletService?.getWallet) {
      walletBalance = 0;
      walletBalanceLoaded = true;
      updateWalletMethodCopy();
      return Promise.resolve(0);
    }
    return walletService.getWallet({ currentUser: true }).then((wallet) => {
      walletBalance = Number(wallet?.availableBalance || 0);
      if (!Number.isFinite(walletBalance)) walletBalance = 0;
      walletBalanceLoaded = true;
      updateWalletMethodCopy();
      return walletBalance;
    }).catch(() => {
      walletBalance = 0;
      walletBalanceLoaded = true;
      updateWalletMethodCopy();
      return 0;
    });
  }

  function validateSelectedMethod() {
    if (!isCardMethod(selectedMethod) && selectedMethod !== 'Saldo Doke') return true;

    if (isCardMethod(selectedMethod) && !cardFormOpen) {
      showError('Adicione um cartão para continuar com essa forma de pagamento.');
      if (addCardButton) addCardButton.focus();
      return false;
    }

    if (selectedMethod === 'Saldo Doke') {
      const total = getCurrentTotal();
      if (!walletBalanceLoaded) {
        showError('Ainda estamos validando seu saldo Doke. Tente novamente em alguns segundos.');
        loadWalletBalance();
        return false;
      }
      if (walletBalance < total) {
        showError(`Saldo Doke insuficiente. Disponível: ${formatCurrency(walletBalance || 0)}. Total: ${formatCurrency(total)}.`);
        return false;
      }
    }

    return true;
  }

  function showPanel(name) {
    if (modal) modal.dataset.paymentPanel = name;
    panels.forEach((panel) => {
      const isActive = panel.dataset.modalPanel === name;
      panel.hidden = !isActive;
      panel.classList.toggle('is-active', isActive);
      panel.style.display = isActive ? '' : 'none';
      if (isActive) {
        const dialog = modal?.querySelector('[role="dialog"]');
        const title = panel.querySelector('.doke-modal-title[id]');
        const description = panel.querySelector('.doke-modal-description[id]');
        if (title) dialog?.setAttribute('aria-labelledby', title.id);
        if (description) dialog?.setAttribute('aria-describedby', description.id);
      }
    });
  }

  function showModalError(message) {
    if (!modalError) {
      showError(message);
      return;
    }
    modalError.textContent = message;
    modalError.hidden = false;
  }

  function clearModalError() {
    if (modalError) modalError.hidden = true;
  }

  function confirmPaymentFlow() {
    if (!modal) return Promise.resolve(null);
    showPanel('processing');
    clearModalError();
    return registerPayment()
      .then((result) => {
        showPanel('success');
        return result;
      })
      .catch((error) => {
        paymentRegistered = false;
        showPanel('error');
        showModalError(error?.message || 'Não foi possível registrar o pagamento no pedido.');
        return null;
      });
  }

  function openModal() {
    if (!modal) return;
    publishLatestPaymentState({ modalOpen: true, status: 'modal-open', error: '' });
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('payment-modal-open');
    clearModalError();

    // A proposta não tem Pix de verdade, então não mostra QR Code nem "Já paguei".
    if (selectedMethod === 'Pix' && !isQuoteCheckout) {
      showPanel('pix');
      return;
    }

    confirmPaymentFlow();
  }

  function closeModal() {
    if (!modal || paymentTask) return;
    publishLatestPaymentState({ modalOpen: false });
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('payment-modal-open');
  }

  function showError(message) {
    publishLatestPaymentState({ error: message || 'Erro de pagamento.' });
    if (!errorMessage) return;
    errorMessage.textContent = message;
    errorMessage.hidden = false;
  }

  function clearError() {
    publishLatestPaymentState({ error: '' });
    if (errorMessage) errorMessage.hidden = true;
  }

  function updateSubmitState() {
    if (!submitButton) return;
    const canSubmit = (confirmInput ? confirmInput.checked : isQuoteCheckout)
      && !(isQuoteCheckout && (!(quoteCents > 0) || currentCharge?.paid));
    if (isQuoteCheckout && currentCharge?.paid) submitButton.textContent = 'Pagamento já feito';
    submitButton.disabled = !canSubmit;
    submitButton.setAttribute('aria-disabled', String(!canSubmit));
  }

  methodButtons.forEach((button) => {
    const input = button.querySelector('input[type="radio"]');
    if (!input) return;
    input.addEventListener('change', () => {
      if (!input.checked) return;
      setSelectedMethod(button.dataset.paymentMethod || input.value || 'Pix');
      clearError();
    });
  });


  if (addCardButton) {
    addCardButton.addEventListener('click', () => {
      cardFormOpen = true;
      updateCardPaymentState();
      clearError();

      const firstInput = cardFields ? cardFields.querySelector('input') : null;
      if (firstInput) firstInput.focus();
    });
  }

  if (pointsInput) {
    pointsInput.addEventListener('change', () => {
      updateTotals();
      clearError();
    });
  }

  root.querySelector('[data-payment-test-methods]')?.addEventListener('change', () => {
    applyQuoteRestrictions();
    clearError();
  });

  if (confirmInput) {
    confirmInput.addEventListener('change', () => {
      updateSubmitState();
      clearError();
    });
  }

  if (submitButton) {
    submitButton.addEventListener('click', () => {
      if (!validateSelectedMethod()) return;

      if (confirmInput && !confirmInput.checked) {
        showError('Confirme que revisou a cobrança antes de continuar.');
        confirmInput.focus();
        return;
      }

      clearError();
      clearModalError();
      openModal();
    });
  }

  if (pixPaidButton) {
    pixPaidButton.addEventListener('click', () => {
      confirmPaymentFlow();
    });
  }

  if (copyPixButton) {
    copyPixButton.addEventListener('click', async () => {
      clearModalError();
      const code = pixCode ? pixCode.textContent.trim() : '';
      try {
        if (navigator.clipboard && code) {
          await navigator.clipboard.writeText(code);
        }
        copyPixButton.textContent = 'Código copiado';
      } catch (error) {
        copyPixButton.textContent = 'Código disponível acima';
      }

      window.setTimeout(() => {
        copyPixButton.textContent = 'Copiar código Pix';
      }, 1400);
    });
  }

  if (showReceiptButton && receipt) {
    showReceiptButton.addEventListener('click', () => {
      receipt.hidden = false;
      showReceiptButton.textContent = 'Comprovante aberto';
    });
  }

  if (modal) {
    modal.addEventListener('click', (event) => {
      const closeTrigger = event.target.closest('[data-payment-close]');
      if (closeTrigger) closeModal();
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && modal && !modal.hidden) {
      closeModal();
    }
  });

  setPaymentOperationState('idle');
  setSelectedMethod(selectedMethod);
  updateTotals();
  updateSubmitState();
  hydration?.mark('dom');

  const accountAccess = window.Doke?.services?.accountAccess;
  let accessTask = Promise.resolve(null);

  // Opening the checkout URL without a charge is a valid contextual empty
  // state, not an authentication or repository failure. Settle it
  // synchronously so internal navigation never exposes a blank workspace.
  if (!hasRequestedPaymentContext()) {
    settleEmptyPaymentContext('route_context_missing');
    hydration?.mark('auth');
    hydration?.mark('payment-context');
    accessTask = Promise.resolve({ allowed: true, empty: true });
  } else if (!accountAccess?.guardPage) {
    hydration?.error(new Error('A autoridade de acesso da conta não está disponível.'), {
      source: 'payment-account-guard'
    });
  } else {
    accessTask = accountAccess.guardPage({
      name: 'payment-account-access',
      source: 'pagamento-profissional.html',
      next: window.location.pathname + window.location.search
    }).then((result) => {
      if (!result?.allowed) return result;
      hydration?.mark('auth');
      return loadPaymentContext().then(() => {
        hydration?.mark('payment-context');
        return result;
      });
    }).catch((error) => {
      hydration?.error(error, { source: 'payment-context' });
      return null;
    });
  }

  const finishOrderModal = document.querySelector('[data-finish-order-modal]');
  const finishOrderOpenButtons = Array.from(document.querySelectorAll('[data-finish-order-open]'));
  const finishOrderConfirm = document.querySelector('[data-finish-order-confirm]');
  const finishOrderSubmit = document.querySelector('[data-finish-order-submit]');
  const finishOrderError = document.querySelector('[data-finish-order-error]');
  const finishOrderPanels = Array.from(document.querySelectorAll('[data-finish-order-panel]'));

  function setFinishOrderPanel(panelName) {
    finishOrderPanels.forEach((panel) => {
      const active = panel.dataset.finishOrderPanel === panelName;
      panel.hidden = !active;
      panel.classList.toggle('is-active', active);
    });
  }

  function openFinishOrderModal() {
    if (!finishOrderModal) return;
    setFinishOrderPanel('confirm');
    if (finishOrderError) finishOrderError.hidden = true;
    finishOrderModal.hidden = false;
    finishOrderModal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('payment-finish-modal-open');
  }

  function closeFinishOrderModal() {
    if (!finishOrderModal) return;
    finishOrderModal.hidden = true;
    finishOrderModal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('payment-finish-modal-open');
  }

  finishOrderOpenButtons.forEach((button) => {
    button.addEventListener('click', openFinishOrderModal);
  });

  if (finishOrderConfirm) {
    finishOrderConfirm.addEventListener('change', () => {
      if (finishOrderError) finishOrderError.hidden = true;
    });
  }

  if (finishOrderSubmit) {
    finishOrderSubmit.addEventListener('click', () => {
      if (finishOrderConfirm && !finishOrderConfirm.checked) {
        if (finishOrderError) finishOrderError.hidden = false;
        finishOrderConfirm.focus();
        return;
      }
      if (finishOrderError) finishOrderError.hidden = true;
      registerCompletion()
        .then(() => setFinishOrderPanel('success'))
        .catch((error) => {
          if (finishOrderError) {
            finishOrderError.textContent = error?.message || 'Não foi possível finalizar o pedido.';
            finishOrderError.hidden = false;
          }
        });
    });
  }

  if (finishOrderModal) {
    finishOrderModal.addEventListener('click', (event) => {
      if (event.target.closest('[data-finish-order-close]')) closeFinishOrderModal();
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && finishOrderModal && !finishOrderModal.hidden) {
      closeFinishOrderModal();
    }
  });

  return accessTask;
  }

  window.DokeInitPayment = initPaymentProfessional;
  Doke.paymentController = Object.freeze({
    version: PAYMENT_CONTROLLER_VERSION,
    page: 'pagamento',
    route: 'pagamento-profissional',
    init: initPaymentProfessional,
    getLatest: getLatest
  });

  if (Doke.controllers) {
    Doke.controllers.register('pagamento-profissional', { init: initPaymentProfessional });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPaymentProfessional, { once: true });
  } else {
    initPaymentProfessional();
  }
})();
