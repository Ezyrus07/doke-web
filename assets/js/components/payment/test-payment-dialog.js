// Pagamento de teste da proposta e da cobrança, num modal sobre a conversa.
// Valor, situação e permissão vêm do servidor; a tela só mostra e envia a forma escolhida.
(function () {
  'use strict';

  var METHODS = [['pix', 'Pix'], ['credit_card', 'Crédito']];
  var current = null;

  function money(cents) {
    return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function errorText(error) {
    var code = String(error && (error.serverCode || error.code || '') + ' ' + (error && error.message || ''));
    if (code.indexOf('CPF_REQUIRED') >= 0) return 'Para continuar, informe seu CPF.';
    if (code.indexOf('PROPOSAL_CHANGED') >= 0) return 'A proposta mudou. Feche e confira o novo valor.';
    if (code.indexOf('RENTAL_EXPIRED') >= 0) return 'O prazo para pagar acabou.';
    if (code.indexOf('RENTAL_CHANGED') >= 0 || code.indexOf('RENTAL_NOT_AVAILABLE') >= 0) return 'O pedido mudou. Feche e confira de novo.';
    if (code.indexOf('ORDER_OUT_OF_STOCK') >= 0) return 'O produto acabou antes do pagamento.';
    if (code.indexOf('ORDER_CHANGED') >= 0 || code.indexOf('ORDER_NOT_PAYABLE') >= 0) return 'O pedido mudou. Feche e confira de novo.';
    if (code.indexOf('CLIENT_REQUIRED') >= 0) return 'Só o cliente deste pedido pode pagar.';
    if (code.indexOf('QUOTE_CHANGED') >= 0) return 'O valor mudou. Feche e abra o pagamento de novo.';
    if (code.indexOf('QUOTE_EXPIRED') >= 0) return 'Esta proposta venceu.';
    if (navigator.onLine === false) return 'Sem conexão. Tente de novo quando voltar.';
    return 'Não foi possível concluir. Tente de novo.';
  }

  function markup() {
    var close = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg>';
    var methods = METHODS.map(function (method, index) {
      return '<label><input class="doke-radio" type="radio" name="test-payment-method" value="' + method[0] + '"' + (index ? '' : ' checked') + '><span>' + method[1] + '</span></label>';
    }).join('');
    return [
      '<div class="doke-system-dialog__backdrop doke-overlay__backdrop" data-payment-dialog-close aria-hidden="true"></div>',
      '<section class="doke-system-dialog__surface" role="dialog" aria-modal="true" aria-labelledby="test-payment-title" tabindex="-1">',
      '<header class="doke-system-dialog__header"><h2 class="doke-system-dialog__title" id="test-payment-title">Pagamento</h2>',
      '<button class="doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-payment-dialog-close aria-label="Fechar">' + close + '</button></header>',
      '<p class="doke-system-dialog__message" data-payment-dialog-service></p>',
      '<div data-payment-dialog-ready hidden>',
      '<div class="doke-test-payment__total"><span class="doke-system-dialog__message">Você vai pagar</span>',
      '<strong class="doke-test-payment__amount" data-payment-dialog-amount></strong>',
      '<p class="doke-system-dialog__message" data-payment-dialog-note></p></div>',
      '<fieldset class="doke-test-payment__methods" data-payment-dialog-methods><legend class="sr-only">Forma de pagamento</legend>' + methods + '</fieldset>',
      '<div class="doke-test-payment__points" data-payment-dialog-points><span><strong id="test-payment-points">Usar pontos Kontrat</strong><small id="test-payment-points-note">Em breve</small></span>',
      '<label class="doke-switch"><input class="doke-switch__input" type="checkbox" disabled aria-labelledby="test-payment-points" aria-describedby="test-payment-points-note"><span class="doke-switch__track" aria-hidden="true"></span></label></div>',
      '</div>',
      '<div class="doke-test-payment__done" data-payment-dialog-done hidden>',
      '<svg class="doke-success-check" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" pathLength="1"></circle><path d="M20 33l8 8 17-18" pathLength="1"></path></svg>',
      '<strong data-payment-dialog-done-title></strong>',
      '<span class="doke-test-payment__amount" data-payment-dialog-done-amount></span>',
      '<p class="doke-system-dialog__message" data-payment-dialog-done-detail></p>',
      '<p class="doke-system-dialog__message" data-payment-dialog-held>O valor fica protegido até você aprovar o serviço.</p>',
      '</div>',
      '<p class="doke-test-payment__status" data-payment-dialog-status role="status"></p>',
      '<p class="doke-test-payment__safe" data-payment-dialog-terms><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path></svg><span>O valor fica protegido até você aprovar o serviço. Ao confirmar, você aceita os termos de pagamento.</span></p>',
      '<footer class="doke-system-dialog__actions"><button class="doke-btn doke-btn--primary" type="button" data-payment-dialog-action></button></footer>',
      '</section>'
    ].join('');
  }

  // request: { kind: 'quote' | 'charge', orderId, chargeId, provider, service, onPaid }
  // Com approveOnPay, a proposta só é aprovada no toque que paga: desistir não aprova nada.
  // ou, para produto e aluguel: { kind: 'product' | 'rental', cents, provider, service, pay(method, cents), onPaid }
  function open(request) {
    if (current) current.close(true);
    var isCharge = request.kind === 'charge';
    var isProduct = request.kind === 'product' || request.kind === 'rental';
    var root = document.createElement('div');
    root.className = 'doke-system-dialog doke-test-payment';
    root.dataset.testPaymentDialog = '';
    root.innerHTML = markup();
    var find = function (name) { return root.querySelector('[data-payment-dialog-' + name + ']'); };
    var surface = root.querySelector('.doke-system-dialog__surface');
    var button = find('action');
    var status = find('status');
    var previousFocus = document.activeElement;
    var cents = 0;
    var budgetId = '';
    var installments = 1;
    var state = 'loading';
    var paidNow = false;

    function method() {
      return root.querySelector('[name="test-payment-method"]:checked').value;
    }

    function note() {
      var split = method() === 'credit_card' && installments > 1;
      find('note').textContent = split ? 'Teste em ' + installments + 'x sem juros, nada é cobrado' : 'Pagamento de teste, nada é cobrado';
    }

    function render(next, message) {
      state = next;
      var ready = next === 'ready' || next === 'paying';
      var done = next === 'paid';
      root.classList.toggle('is-paid', done);
      find('ready').hidden = !ready;
      find('done').hidden = !done;
      // Na confirmação o desenho já diz tudo; o texto fica só para o leitor de tela.
      status.classList.toggle('sr-only', done);
      if (done) {
        find('done-title').textContent = paidNow ? 'Pagamento confirmado' : 'Pagamento já feito';
        find('done-amount').textContent = money(cents);
        var chosen = METHODS.filter(function (item) { return item[0] === method(); })[0][1];
        find('done-detail').textContent = [request.provider && 'Para ' + request.provider, paidNow && chosen + ' de teste'].filter(Boolean).join(' · ');
      }
      find('methods').hidden = !ready;
      if (find('points')) find('points').hidden = !ready;
      find('terms').hidden = !ready;
      root.querySelectorAll('[name="test-payment-method"]').forEach(function (input) { input.disabled = next !== 'ready'; });
      status.textContent = message || (next === 'loading' ? 'Carregando...' : '');
      button.disabled = next === 'loading' || next === 'paying';
      button.setAttribute('aria-busy', String(next === 'paying'));
      button.textContent = next === 'paying' ? 'Confirmando pagamento…'
        : next === 'paid' ? (isProduct ? 'Voltar ao pedido' : 'Voltar para a conversa')
          : next === 'failed' ? 'Tentar novamente'
            : next === 'blocked' ? 'Fechar' : 'Confirmar pagamento';
    }

    function close(force) {
      // Enquanto o pagamento está no ar, fechar deixaria a pessoa sem saber o resultado.
      if (!force && state === 'paying') return;
      document.removeEventListener('keydown', onKeydown, true);
      root.remove();
      document.body.classList.remove('doke-system-dialog-open');
      if (current && current.root === root) current = null;
      if (previousFocus && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    }

    function load() {
      // Produto: o valor vem do pedido já gravado, e o banco confere de novo ao pagar.
      if (isProduct) {
        cents = request.cents;
        find('amount').textContent = money(cents);
        note();
        return Promise.resolve(render('ready'));
      }
      var finance = window.Doke && window.Doke.financeRepository;
      var orders = window.Doke && window.Doke.services && window.Doke.services.orders;
      render('loading');
      if (!finance || !orders) return Promise.resolve(render('failed', 'Não foi possível carregar o pagamento.'));
      return Promise.all([
        orders.getById(request.orderId),
        isCharge ? finance.loadCharges([request.chargeId]) : finance.loadPayments({ fresh: true })
      ]).then(function (results) {
        var order = results[0];
        var rows = results[1] || [];
        var charge = isCharge ? rows[0] : null;
        var paid = isCharge ? Boolean(charge && charge.status === 'paid') : rows.some(function (payment) {
          return String(payment.orderId) === String(request.orderId) && payment.syncStatus === 'synced'
            && ['held', 'released'].indexOf(String(payment.status || '').trim()) >= 0;
        });
        cents = Number(isCharge ? charge && charge.amount_cents : order && order.amountCents) || 0;
        budgetId = isCharge ? '' : order?.budgetId || order?.budget?.id || '';
        if (!isCharge && request.budgetId && budgetId !== request.budgetId) {
          return render('blocked', 'A proposta mudou. Confira a versão atual antes de pagar.');
        }
        if (!isCharge && !paid && (!budgetId || (!request.approveOnPay && order?.proposalDecision?.budgetId !== budgetId))) {
          return render('blocked', 'Aprove a versão vigente da proposta antes de pagar.');
        }
        installments = Number(charge && charge.installments) || 1;
        var payable = order && cents > 0 && String(order.status || '') === (isCharge ? 'in_progress' : 'quoted');
        if (!paid && !payable) return render('blocked', 'Não há nada a pagar aqui.');
        find('amount').textContent = money(cents);
        note();
        render(paid ? 'paid' : 'ready', paid ? 'Este pagamento já foi feito.' : '');
      }).catch(function (error) {
        console.warn('[DokeTestPayment:load]', error);
        render('failed', 'Não foi possível carregar o pagamento.');
      });
    }

    function payQuote(finance, chosen) {
      var send = function () { return finance.payQuoteSandbox(request.orderId, cents, chosen, budgetId); };
      if (!request.approveOnPay) return send();
      return window.Doke.services.orders.approveProposal(request.orderId, { budgetId: budgetId }).then(function (result) {
        if (result?.decision?.budgetId !== budgetId) throw Object.assign(new Error('versão'), { code: 'DOKE_PROPOSAL_CHANGED' });
        return send();
      });
    }

    function pay() {
      var finance = window.Doke && window.Doke.financeRepository;
      var chosen = method();
      render('paying');
      // Serviço pede o CPF antes de cobrar; produto e aluguel já pediram ao fazer o pedido.
      var ready = !isProduct && window.KontratCpf ? window.KontratCpf.ensure() : Promise.resolve(true);
      var command = ready.then(function (ok) {
        if (!ok) throw Object.assign(new Error('CPF'), { code: 'DOKE_CPF_REQUIRED' });
        return isProduct ? request.pay(chosen, cents) : isCharge
          ? finance.payChargeSandbox(request.chargeId, cents, chosen)
          : payQuote(finance, chosen);
      });
      return command.then(function () {
        paidNow = true;
        render('paid', 'Pagamento confirmado.');
        button.focus();
        if (request.onPaid) request.onPaid();
      }).catch(function (error) {
        console.warn('[DokeTestPayment:pay]', error);
        var message = errorText(error);
        // Outra versão não se paga por cima: a pessoa precisa ver o valor novo.
        render(message.indexOf('A proposta mudou') === 0 ? 'blocked' : 'ready', message);
      });
    }

    function onKeydown(event) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (event.key !== 'Tab') return;
      var controls = Array.from(surface.querySelectorAll('button, input')).filter(function (control) {
        return !control.disabled && !control.closest('[hidden]');
      });
      if (!controls.length) return;
      var first = controls[0];
      var last = controls[controls.length - 1];
      if (!surface.contains(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }

    // No produto não há retenção de dinheiro: a janela não promete isso.
    if (isProduct) {
      find('held').textContent = 'Pagamento de teste: nenhum valor foi cobrado.';
      find('terms').querySelector('span').textContent = 'Pagamento de teste: nenhum valor é cobrado.';
      find('points').remove();
    }
    find('service').textContent = [request.provider, request.service].filter(Boolean).join('\n');
    root.addEventListener('click', function (event) {
      if (event.target.closest('[data-payment-dialog-close]')) close();
    });
    find('methods').addEventListener('change', function () { note(); status.textContent = ''; });
    button.addEventListener('click', function () {
      if (state === 'ready') pay();
      else if (state === 'failed') load();
      else if (state === 'paid' || state === 'blocked') close();
    });
    document.addEventListener('keydown', onKeydown, true);
    var modals = document.querySelectorAll('dialog:modal');
    (modals[modals.length - 1] || document.body).appendChild(root);
    document.body.classList.add('doke-system-dialog-open');
    current = { root: root, close: close };
    surface.focus({ preventScroll: true });
    return load();
  }

  window.DokeTestPayment = Object.freeze({
    open: open,
    close: function () { if (current) current.close(); }
  });
})();
