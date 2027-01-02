
/* Pedidos Detail Drawer v2 */
(function () {
  if (window.__dokeOrdersDetailsInitialized) return;
  window.__dokeOrdersDetailsInitialized = true;
  const ns = (window.DokeOrders = window.DokeOrders || {});

  const ICONS = {
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg>',
    action: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.5h16v10H8.2L4 20V6.5Z"></path><path d="M8 10h8"></path><path d="M8 13h5"></path></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"></path></svg>',
    chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.5h16v10H8.2L4 20V6.5Z"></path><path d="M8 10h8"></path><path d="M8 13h5"></path></svg>',
  };

  let activeTrigger = null;
  let activeCard = null;
  let activeOrder = null;
  let pageOverlay = null;
  const TRANSITION_MS = 180;

  const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();
  const getCurrentUser = () => {
    try {
      const sessionUser = window.Doke?.session?.getCurrentUser?.() || window.DokeAuth?.service?.getCurrentUser?.();
      if (sessionUser) return sessionUser;
    } catch (error) {
      // fallback below
    }

    try {
      const raw = window.localStorage.getItem('doke.auth.session.v1');
      const session = raw ? JSON.parse(raw) : null;
      return session?.user || null;
    } catch (error) {
      return null;
    }
  };

  const canUseSupportDisputeActions = (user = getCurrentUser()) => {
    const role = clean(user?.role || user?.type).toLowerCase();
    if (role === 'admin' || role === 'support') return true;
    if (user?.isMockSupport === true || user?.mockSupport === true) return true;
    const permissions = window.Doke?.permissions;
    return Boolean(role && permissions?.has?.('*', role));
  };

  const escapeHtml = (value) => clean(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const createLayer = (page = false) => {
    let layer = document.querySelector(page ? '[data-orders-detail-page]' : '[data-orders-detail-layer]:not([data-orders-detail-page])');
    if (layer) return layer;

    layer = document.createElement(page ? 'dialog' : 'aside');
    layer.className = page ? 'doke-system-dialog' : 'orders-detail-layer';
    if (page) layer.dataset.ordersDetailPage = '';
    layer.dataset.ordersDetailLayer = 'true';
    layer.hidden = true;
    layer.setAttribute('aria-hidden', 'true');
    if (page) {
      layer.setAttribute('aria-labelledby', 'orders-detail-title');
      layer.addEventListener('cancel', (event) => {
        event.preventDefault();
        close();
      });
      let pressedBackdrop = false;
      layer.addEventListener('pointerdown', (event) => {
        pressedBackdrop = event.target === layer;
      });
      layer.addEventListener('click', (event) => {
        if (pressedBackdrop && event.target === layer) close();
        pressedBackdrop = false;
      });
    }

    const closeButton = `<button class="doke-close-button doke-icon-btn doke-icon-btn--flat${page ? '' : ' orders-detail-drawer__close'}" type="button" data-orders-detail-close aria-label="${page ? 'Fechar detalhes do pedido' : 'Fechar'}">${ICONS.close}</button>`;

    const actions = `
      <footer class="${page ? 'doke-system-dialog__actions' : 'orders-detail-actions'}" data-detail-actions>
          <button class="${page ? 'doke-btn doke-btn--primary doke-btn--pill' : 'orders-detail-actions__button orders-detail-actions__button--primary doke-btn doke-btn--primary'}" type="button" data-detail-chat>
            ${ICONS.chat}<span>Abrir conversa</span>
          </button>
          <button class="${page ? 'doke-btn doke-btn--outline' : 'orders-detail-actions__button orders-detail-actions__button--secondary doke-btn doke-btn--ghost'}" type="button" data-detail-receipt hidden>Ver comprovante</button>
          ${page ? '' : '<button class="orders-detail-actions__button orders-detail-actions__button--secondary doke-btn doke-btn--ghost" type="button" data-orders-detail-close>Fechar</button>'}
        </footer>
    `;

    layer.innerHTML = `
      ${page ? '' : '<button class="orders-detail-backdrop" type="button" data-orders-detail-close aria-label="Fechar detalhes do pedido"></button>'}
      <section class="${page ? 'doke-system-dialog__surface doke-system-dialog__surface--wide doke-system-dialog__surface--scrollable' : 'orders-detail-drawer'}" ${page ? '' : 'role="dialog" aria-modal="true" aria-labelledby="orders-detail-title" tabindex="-1"'}>
        <header class="${page ? 'doke-system-dialog__header' : 'orders-detail-drawer__header'}">
          ${page ? '' : '<div class="orders-detail-drawer__header-top">' + closeButton + '</div>'}
          <div>
            <h2 class="${page ? 'doke-system-dialog__title' : 'orders-detail-drawer__title'}" id="orders-detail-title" data-detail-title ${page ? 'tabindex="-1"' : ''}></h2>
            <p class="${page ? 'doke-system-dialog__message' : 'orders-detail-drawer__subtitle'}" data-detail-subtitle></p>
          </div>
          ${page ? closeButton : ''}
        </header>

        ${page ? '<p class="doke-system-dialog__message" data-detail-page-feedback role="status" hidden></p>' : ''}
        <div class="${page ? 'doke-system-dialog__body' : 'orders-detail-drawer__body'}" ${page ? 'role="region" aria-label="Informações do pedido" tabindex="0"' : ''}>
          <section class="orders-detail-section orders-detail-glance">
            <p class="orders-detail-glance__value" data-detail-budget></p>
            <p class="orders-detail-glance__status" data-detail-action>
              <span class="orders-detail-glance__spinner" data-detail-action-spinner aria-hidden="true"></span>
              <strong data-detail-action-title></strong>
            </p>
            <ol class="orders-detail-path" data-detail-timeline aria-label="Etapas do pedido"></ol>
          </section>

          <section class="orders-detail-section orders-detail-turn" data-detail-turn hidden>
            <strong data-detail-turn-title>Sua vez</strong>
            <p data-detail-turn-note hidden>O dinheiro fica guardado até você confirmar o serviço.</p>
            <div class="orders-detail-turn__actions" data-detail-turn-actions></div>
          </section>

          <section class="orders-detail-section orders-detail-dispute" data-detail-dispute-section hidden>
            <div class="orders-detail-dispute__header">
              <span class="orders-detail-section__eyebrow">Contestação</span>
              <span class="orders-detail-dispute__status" data-detail-dispute-status></span>
            </div>
            <div class="orders-detail-dispute__body">
              <div class="orders-detail-dispute__item" data-detail-dispute-value-item hidden>
                <span>Valor</span>
                <strong data-detail-dispute-value></strong>
              </div>
              <div class="orders-detail-dispute__item" data-detail-dispute-date-item hidden>
                <span>Decidido em</span>
                <strong data-detail-dispute-date></strong>
              </div>
              <div class="orders-detail-dispute__item orders-detail-dispute__item--wide">
                <span>Motivo</span>
                <strong data-detail-dispute-reason></strong>
              </div>
              <div class="orders-detail-dispute__item orders-detail-dispute__item--wide">
                <span>Relato do cliente</span>
                <p data-detail-dispute-report></p>
              </div>
            </div>
            <div class="orders-detail-dispute__response" data-detail-dispute-response hidden>
              <span>Resposta do profissional</span>
              <p data-detail-dispute-response-text></p>
              <small data-detail-dispute-response-meta></small>
            </div>
            <div class="orders-detail-dispute__analysis" data-detail-dispute-analysis hidden>
              <div>
                <span data-detail-dispute-analysis-kicker>Resultado da análise</span>
                <strong data-detail-dispute-analysis-title>Contestação em análise</strong>
                <p data-detail-dispute-analysis-text>Aguarde a resposta do profissional antes de encerrar a análise.</p>
              </div>
              <div class="orders-detail-dispute__analysis-actions" data-detail-dispute-support-actions aria-label="Decisão do suporte" hidden>
                <span class="orders-detail-dispute__support-label">Decisão do suporte</span>
                <button class="orders-detail-dispute__button orders-detail-dispute__button--release doke-btn doke-btn--ghost" type="button" data-detail-dispute-resolve="profissional" aria-label="Decisão do suporte: liberar repasse ao profissional">Liberar repasse ao profissional</button>
                <button class="orders-detail-dispute__button orders-detail-dispute__button--refund doke-btn doke-btn--ghost" type="button" data-detail-dispute-resolve="cliente" aria-label="Decisão do suporte: reembolsar cliente">Reembolsar cliente</button>
              </div>
              <p class="orders-detail-dispute__analysis-feedback" data-detail-dispute-analysis-feedback hidden></p>
            </div>
            <form class="orders-detail-dispute__reply" data-detail-dispute-reply-form hidden>
              <label>
                <span>Resposta para a contestação</span>
                <textarea data-detail-dispute-reply-input maxlength="420" rows="4" placeholder="Explique de forma objetiva o que aconteceu e qual será o próximo passo."></textarea>
              </label>
              <div class="orders-detail-dispute__reply-actions">
                <button class="orders-detail-dispute__button orders-detail-dispute__button--primary doke-btn doke-btn--primary" type="submit" data-detail-dispute-reply-submit>Salvar resposta</button>
                <button class="orders-detail-dispute__button orders-detail-dispute__button--secondary doke-btn doke-btn--ghost" type="button" data-detail-dispute-reply-cancel>Cancelar</button>
              </div>
              <p class="orders-detail-dispute__reply-feedback" data-detail-dispute-reply-feedback hidden></p>
            </form>
            <div class="orders-detail-dispute__actions" data-detail-dispute-actions hidden>
              <button class="orders-detail-dispute__button orders-detail-dispute__button--primary doke-btn doke-btn--primary" type="button" data-detail-dispute-reply-open>Enviar resposta</button>
            </div>
          </section>

          <section class="orders-detail-section" ${page ? 'data-detail-overview' : ''}>
            <div class="orders-detail-peer">
              <span class="orders-detail-peer__avatar doke-avatar" data-detail-peer-avatar aria-hidden="true"></span>
              <span><strong data-detail-company></strong><small data-detail-peer-label></small></span>
            </div>
            <h3 class="orders-detail-agreed" data-detail-agreed hidden>O que foi combinado</h3>
            <dl class="orders-detail-list">
              <div class="orders-detail-row" data-detail-proposal hidden><dt>Inclui</dt><dd data-detail-included></dd></div>
              <div class="orders-detail-row" data-detail-proposal hidden><dt>Não inclui</dt><dd data-detail-excluded></dd></div>
              <div class="orders-detail-row"><dt>Local</dt><dd data-detail-address></dd></div>
              <div class="orders-detail-row" data-detail-schedule-row hidden><dt data-detail-schedule-label>Agenda do serviço</dt><dd data-detail-schedule></dd></div>
              <div class="orders-detail-row"><dt>Prazo</dt><dd data-detail-deadline></dd></div>
              <div class="orders-detail-row"><dt>O que fazer</dt><dd data-detail-scope></dd></div>
              <div class="orders-detail-row"><dt>Pagamento</dt><dd data-detail-payment></dd></div>
              <div class="orders-detail-row"><dt>Materiais</dt><dd data-detail-materials></dd></div>
            </dl>
          </section>

          <div class="orders-detail-side">
            <section class="orders-detail-section orders-detail-talk" data-detail-talk hidden>
              <h3 class="orders-detail-agreed">Conversa</h3>
              <ol class="orders-detail-talk__list"></ol>
              <form class="orders-detail-talk__form" data-detail-talk-form>
                <input class="doke-system-dialog__input" type="text" maxlength="4000" autocomplete="off" placeholder="Escrever mensagem" aria-label="Escrever mensagem">
                <button class="doke-btn doke-btn--tonal" type="submit">Enviar</button>
              </form>
              <p class="orders-detail-talk__error" role="alert"></p>
            </section>

            <section class="orders-detail-section" data-detail-attachments-section hidden>
              <span class="orders-detail-section__eyebrow">Anexos enviados</span>
              <div class="orders-detail-attachments" data-detail-attachments></div>
            </section>
          </div>

        </div>

        ${actions}
      </section>
    `;

    if (page) {
      document.querySelector('.orders-page').appendChild(layer);
    } else {
      document.body.appendChild(layer);
    }
    return layer;
  };

  const setText = (root, selector, value, fallback = '—') => {
    const el = root.querySelector(selector);
    if (el) el.textContent = clean(value) || fallback;
  };

  const getOrderReceiptUrl = (order) => {
    const explicit = clean(order?.receiptUrl);
    if (explicit) return explicit;
    const transactionId = clean(order?.walletTransactionId);
    if (!transactionId) return '';
    return 'carteira.html?transaction=' + encodeURIComponent(transactionId) + '&receipt=1';
  };

  const openReceiptForActiveOrder = () => {
    const url = getOrderReceiptUrl(activeOrder);
    if (!url) return;
    if (typeof window.DokeNavigate === 'function') {
      window.DokeNavigate(url);
      return;
    }
    window.location.href = url;
  };

  const getOrder = (trigger) => {
    const data = ns.data;
    const intelligence = ns.intelligence;
    const card = trigger.closest('.order-card');
    if (!card || !data || !intelligence) return null;
    activeCard = card;
    return intelligence.classifyOrder(data.readOrderCard(card));
  };


  const FILE_ICON = '<span class="orders-detail-attachment__icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/></svg></span>';

  // A coluna dos anexos existe desde a abertura: a janela não muda de tamanho quando as fotos chegam.
  const renderAttachmentItems = (layer, attachments, emptyText = 'Nenhum anexo enviado.') => {
    const section = layer.querySelector('[data-detail-attachments-section]');
    const target = layer.querySelector('[data-detail-attachments]');
    if (!section || !target) return;

    // Na contestação, coluna de anexos vazia só rouba a largura do resumo.
    section.hidden = !attachments.length && emptyText === 'Nenhum anexo enviado.'
      && !layer.querySelector('[data-detail-dispute-section]')?.hidden;
    if (!attachments.length) {
      target.innerHTML = `<p class="orders-detail-attachments__placeholder">${escapeHtml(emptyText)}</p>`;
      return;
    }

    target.innerHTML = attachments.map((attachment) => {
      const name = escapeHtml(attachment.name || 'Imagem anexada');
      const url = clean(attachment.url || '');
      const status = attachment.tooLarge
        ? '<span class="orders-detail-attachment__status">Arquivo grande demais para prévia local</span>'
        : attachment.error
          ? '<span class="orders-detail-attachment__status">Prévia indisponível</span>'
          : '';

      if (url && /^https:\/\//.test(url)) {
        const image = /^image\//.test(attachment.type || '');
        const preview = image ? `<img src="${escapeHtml(url)}" alt="${name}" loading="lazy">` : FILE_ICON;
        return `
          <a class="orders-detail-attachment orders-detail-attachment--${image ? 'image' : 'file'}" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"${image ? ` data-media-lightbox data-media-src="${escapeHtml(url)}" data-media-alt="${name}"` : ''}>
            ${preview}
            <span>${name}</span>
          </a>
        `;
      }

      if (url && /^data:image\//.test(url)) {
        return `
          <figure class="orders-detail-attachment orders-detail-attachment--image">
            <img src="${escapeHtml(url)}" alt="${name}">
            <figcaption>${name}</figcaption>
          </figure>
        `;
      }

      return `
        <article class="orders-detail-attachment orders-detail-attachment--file">
          ${FILE_ICON}
          <span><strong>${name}</strong>${status}</span>
        </article>
      `;
    }).join('');
  };

  // No servidor a lista não fica no pedido: vem da pasta privada dele.
  const renderAttachments = (layer, order) => {
    const target = layer.querySelector('[data-detail-attachments]');
    if (!target) return;
    const saved = Array.isArray(order.attachments) ? order.attachments : [];
    const orderId = String(order.id || '');
    // A lista atualiza e redesenha o mesmo pedido: as fotos já carregadas ficam, sem piscar.
    if (target.dataset.orderId === orderId && target.querySelector('.orders-detail-attachment')) return;
    target.dataset.orderId = orderId;
    const repository = window.Doke?.repositories?.attachments;
    const loading = !saved.length && Boolean(repository?.listOrderFiles);
    renderAttachmentItems(layer, saved, loading ? 'Carregando anexos…' : undefined);
    if (!loading) return;
    // O painel pode ter passado para outro pedido enquanto a lista carregava.
    const current = () => target.dataset.orderId === orderId;
    repository.listOrderFiles(orderId).then((files) => {
      if (current()) renderAttachmentItems(layer, files);
    }).catch(() => {
      if (!current()) return;
      target.innerHTML = '<p class="orders-detail-attachment__status">Não foi possível carregar os anexos. Feche e abra o pedido de novo.</p>';
    });
  };

  const getFallbackTimeline = (order) => {
    const status = order.status || 'pending';
    const accepted = ['accepted', 'conversation', 'responded', 'quoted', 'in_progress', 'completed'].includes(status);
    const quoted = ['responded', 'quoted', 'in_progress', 'completed'].includes(status);
    const completed = status === 'completed';
    const cancelled = status === 'cancelled';

    if (cancelled) {
      return [
        { label: 'Pedido recebido', date: order.updatedLabel || 'Registrado na Kontrat', done: true, current: false },
        { label: 'Pedido recusado', date: 'Fluxo encerrado', done: false, current: true },
        { label: 'Conversa bloqueada', date: 'Chat indisponível', done: false, current: false }
      ];
    }

    return [
      { label: 'Pedido recebido', date: order.updatedLabel || 'Registrado na Kontrat', done: true, current: false },
      { label: 'Aceite do profissional', date: accepted ? 'Pedido aceito' : 'Aguardando resposta', done: accepted, current: !accepted },
      { label: 'Proposta e pagamento', date: quoted ? 'Proposta enviada' : 'Próxima etapa', done: quoted, current: accepted && !quoted },
      { label: 'Atendimento', date: completed ? 'Concluído' : 'Após confirmação', done: completed, current: quoted && !completed }
    ];
  };

  const renderTimeline = (layer, order) => {
    const target = layer.querySelector('[data-detail-timeline]');
    if (!target) return;
    const current = Number(order.card.dataset.pathStep);
    const labels = String(order.card.dataset.pathLabels || '').split('|').filter(Boolean);
    const dispute = order.dispute;
    const administrative = isResolvedDispute(dispute);
    const contested = order.status === 'disputed' || isActiveDispute(dispute);
    // Pedido fora do fluxo (recusado ou em disputa) não tem caminho: mostra o desfecho.
    const steps = administrative || contested
      ? [
          { label: 'Pedido recebido', done: true },
          { label: 'Pagamento confirmado', done: true },
          { label: 'Contestação aberta', done: administrative, current: !administrative },
          ...(administrative ? [{ label: getDisputeDecisionTitle(dispute), current: true }] : [])
        ]
      : current >= 0 && labels.length
      ? labels.map((label, index) => ({
          label,
          done: index < current || current === labels.length - 1,
          current: index === current && index < labels.length - 1
        }))
      : getFallbackTimeline(order);
    target.innerHTML = steps.map((step) => `
      <li data-step="${step.current ? 'current' : step.done ? 'done' : 'next'}"${step.current ? ' aria-current="step"' : ''}>${escapeHtml(step.label)}</li>
    `).join('');
  };


  const isActiveDispute = (dispute) => {
    const state = clean(dispute?.state);
    const status = clean(dispute?.status);
    return Boolean(state || status) && !['resolvida', 'reembolsado', 'resolvida_profissional', 'resolvida_cliente'].includes(state) && !['resolvida_profissional', 'resolvida_cliente', 'reembolsado'].includes(status);
  };

  const isAnalysisReady = (dispute) => {
    const status = clean(dispute?.status);
    return status === 'em_analise' && Boolean(clean(dispute?.responseText));
  };

  const getResolvedStatusLabel = (dispute) => {
    const status = clean(dispute?.status);
    const resolution = clean(dispute?.resolution);
    if (status === 'reembolsado' || status === 'resolvida_cliente' || resolution === 'cliente') return 'Reembolsado ao cliente';
    if (status === 'resolvida_profissional' || resolution === 'profissional') return 'Encerrado após análise';
    if (status === 'em_analise') return 'Em análise';
    return 'Em contestação';
  };

  const isClientResolution = (dispute) => {
    const status = clean(dispute?.status);
    const resolution = clean(dispute?.resolution);
    return status === 'reembolsado' || status === 'resolvida_cliente' || resolution === 'cliente';
  };

  const isResolvedDispute = (dispute) => {
    const status = clean(dispute?.status);
    const state = clean(dispute?.state);
    const resolution = clean(dispute?.resolution);
    return ['resolvida', 'reembolsado', 'resolvida_profissional', 'resolvida_cliente'].includes(state)
      || ['resolvida_profissional', 'resolvida_cliente', 'reembolsado'].includes(status)
      || ['profissional', 'cliente'].includes(resolution);
  };

  const getDisputeDecisionTitle = (dispute, options = {}) => {
    if (isClientResolution(dispute)) return 'Cliente reembolsado';
    if (isResolvedDispute(dispute)) return 'Repasse liberado ao profissional';
    if (isAnalysisReady(dispute)) return options.canResolve ? 'Pronto para decidir' : 'Aguardando decisão do suporte';
    return 'Contestação em análise';
  };

  const getDisputeResultCopy = (dispute, options = {}) => {
    if (isClientResolution(dispute)) return 'Contestação encerrada. Cliente reembolsado.';
    if (isResolvedDispute(dispute)) return 'Contestação encerrada. Repasse liberado ao profissional.';
    if (isAnalysisReady(dispute)) {
      return options.canResolve
        ? 'Resposta registrada. Decida se o valor vai para o profissional ou volta para o cliente.'
        : 'Resposta registrada. A contestação aguarda decisão do suporte.';
    }
    if (clean(dispute?.status) === 'em_analise') return 'Pedido em análise. Aguarde a decisão do suporte.';
    return 'Contestação aberta. O pagamento fica parado até a resposta e a análise.';
  };

  const getDisputeVisualState = (dispute) => {
    if (isClientResolution(dispute)) return 'reembolsado';
    if (isResolvedDispute(dispute)) return 'resolvida';
    return clean(dispute?.state) || clean(dispute?.status) || 'contestacao';
  };

  const renderDispute = (layer, order) => {
    const section = layer.querySelector('[data-detail-dispute-section]');
    if (!section) return;
    const dispute = order.dispute || {};
    const hasDispute = Boolean(clean(dispute.state) || clean(dispute.status) || clean(dispute.reason) || clean(dispute.reportText));
    section.hidden = !hasDispute;
    // O bloco da contestação é o único resumo: nada de repetir o resultado acima dele.
    const glance = layer.querySelector('.orders-detail-glance');
    if (glance) glance.hidden = hasDispute;
    const paymentRow = layer.querySelector('[data-detail-payment]')?.parentElement;
    if (paymentRow && hasDispute) paymentRow.hidden = true;
    if (!hasDispute) return;

    const responseText = clean(dispute.responseText);
    const responseAt = clean(dispute.responseAt);
    const active = isActiveDispute(dispute);
    const resolved = isResolvedDispute(dispute);
    const status = getResolvedStatusLabel(dispute) || clean(order.statusLabel);
    const readyForDecision = active && isAnalysisReady(dispute);
    const canResolveDispute = readyForDecision && canUseSupportDisputeActions();
    section.dataset.disputeState = getDisputeVisualState(dispute);
    section.dataset.disputeId = clean(dispute.id);
    section.dataset.orderId = clean(order.id);

    setText(layer, '[data-detail-dispute-status]', status);
    const value = clean(order.budget);
    const decidedAt = new Date(dispute.resolvedAt || '');
    const hasDate = resolved && !Number.isNaN(decidedAt.getTime());
    layer.querySelector('[data-detail-dispute-value-item]').hidden = !/R\$/.test(value);
    setText(layer, '[data-detail-dispute-value]', value);
    layer.querySelector('[data-detail-dispute-date-item]').hidden = !hasDate;
    setText(layer, '[data-detail-dispute-date]', hasDate ? decidedAt.toLocaleDateString('pt-BR') : '');
    setText(layer, '[data-detail-dispute-reason]', dispute.reasonLabel || 'Motivo não informado');
    const report = dispute.reportText || (dispute.reason === dispute.reasonLabel ? '' : dispute.reason) || '';
    layer.querySelector('[data-detail-dispute-report]').closest('.orders-detail-dispute__item').hidden = !report;
    setText(layer, '[data-detail-dispute-report]', report);

    const responseBox = layer.querySelector('[data-detail-dispute-response]');
    const responseCopy = layer.querySelector('[data-detail-dispute-response-text]');
    const responseMeta = layer.querySelector('[data-detail-dispute-response-meta]');
    if (responseBox) responseBox.hidden = !responseText;
    if (responseCopy) responseCopy.textContent = responseText;
    if (responseMeta) responseMeta.textContent = responseAt ? `Enviada em ${responseAt}` : 'Resposta registrada no pedido.';

    const replyForm = layer.querySelector('[data-detail-dispute-reply-form]');
    const replyInput = layer.querySelector('[data-detail-dispute-reply-input]');
    const feedback = layer.querySelector('[data-detail-dispute-reply-feedback]');
    if (replyForm) replyForm.hidden = true;
    if (replyInput) replyInput.value = responseText || '';
    if (feedback) {
      feedback.hidden = true;
      feedback.textContent = '';
    }

    const replyButton = layer.querySelector('[data-detail-dispute-reply-open]');
    if (replyButton) {
      replyButton.hidden = order.viewerRole !== 'professional' || !dispute.id || !active || resolved;
      replyButton.textContent = responseText ? 'Atualizar resposta' : 'Enviar resposta';
      layer.querySelector('[data-detail-dispute-actions]').hidden = replyButton.hidden;
    }

    const analysis = layer.querySelector('[data-detail-dispute-analysis]');
    const analysisKicker = layer.querySelector('[data-detail-dispute-analysis-kicker]');
    const analysisTitle = layer.querySelector('[data-detail-dispute-analysis-title]');
    const analysisText = layer.querySelector('[data-detail-dispute-analysis-text]');
    const analysisActions = layer.querySelector('[data-detail-dispute-support-actions]');
    const analysisFeedback = layer.querySelector('[data-detail-dispute-analysis-feedback]');
    if (analysis) analysis.hidden = !canResolveDispute;
    if (analysisKicker) analysisKicker.textContent = canResolveDispute ? 'Decisão do suporte' : 'Resultado da análise';
    if (analysisTitle) analysisTitle.textContent = getDisputeDecisionTitle(dispute, { canResolve: canResolveDispute });
    if (analysisText) analysisText.textContent = getDisputeResultCopy(dispute, { canResolve: canResolveDispute });
    if (analysisActions) analysisActions.hidden = !canResolveDispute;
    if (analysisFeedback) {
      analysisFeedback.hidden = true;
      analysisFeedback.textContent = '';
    }
  };

  // As mesmas ações do cartão, sem criar outro caminho: quem responde ao toque continua o mesmo.
  // Serviço concluído: um lembrete no calendário de quem contratou, com o caminho para contratar de novo.
  const remindButton = (order, rehire) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'doke-btn doke-btn--ghost';
    button.textContent = 'Lembrar de refazer';
    button.addEventListener('click', async () => {
      const months = Number(await window.DokeChatDialog.open({ title: 'Quando quer ser lembrado?',
        bodyHtml: '<p class="doke-chat-dialog__empty">O lembrete vai para o calendário deste aparelho.</p><div class="doke-chat-dialog__list">'
          + [[3, 'Daqui a 3 meses'], [6, 'Daqui a 6 meses'], [12, 'Daqui a 1 ano']].map(([id, label]) =>
            '<button type="button" class="doke-chat-dialog__option" data-dialog-option="' + id + '"><span>' + label + '</span></button>').join('') + '</div>' }));
      if (!months) return;
      const name = clean(order.card.querySelector('h3, .order-card__title')?.textContent) || 'serviço';
      window.KontratDeviceShare.calendar('lembrete-kontrat.ics', [{ id: 'refazer-' + order.card.dataset.remoteOrderId, alarm: true,
        day: window.KontratDeviceShare.monthsAhead(months), title: 'Refazer: ' + name, text: 'Contratar de novo pela Kontrat', href: rehire.getAttribute('href') }]);
    });
    return button;
  };

  const renderTurn = (layer, order) => {
    const block = layer.querySelector('[data-detail-turn]');
    const target = layer.querySelector('[data-detail-turn-actions]');
    const buttons = [...order.card.querySelectorAll('.order-card__actions > .doke-btn:not([data-order-open="details"])')]
      // A conversa sozinha já tem o botão no rodapé.
      .filter((button) => clean(button.textContent) !== 'Conversa')
      .map((button) => {
        const copy = button.cloneNode(true);
        copy.classList.remove('order-card__button', 'order-card__button--primary', 'order-card__button--secondary');
        if (copy.dataset.orderOpen === 'chat') {
          delete copy.dataset.orderOpen;
          copy.setAttribute('data-detail-chat', '');
        } else if (copy.tagName === 'BUTTON') {
          // Quem responde é o botão do cartão: os dados do pedido e da proposta estão lá.
          [...copy.attributes].filter((item) => item.name.startsWith('data-')).forEach((item) => copy.removeAttribute(item.name));
          copy.addEventListener('click', () => button.click());
        }
        if (button.hasAttribute('data-order-pay')) copy.querySelector('span').textContent = `Pagar ${order.card.dataset.detailBudget}`;
        return copy;
      });
    const rehire = order.card.querySelector('[data-order-rehire]');
    if (rehire && window.KontratDeviceShare) buttons.push(remindButton(order, rehire));
    target.replaceChildren(...buttons);
    block.hidden = !buttons.length;
    // Com uma ação na vez, a conversa do rodapé deixa de disputar atenção.
    const chat = layer.querySelector('[data-detail-actions] [data-detail-chat]');
    chat.classList.toggle('doke-btn--primary', !buttons.length);
    chat.classList.toggle('doke-btn--tonal', Boolean(buttons.length));
    layer.querySelector('[data-detail-turn-title]').hidden = order.card.dataset.needsYou !== 'true';
    layer.querySelector('[data-detail-turn-note]').hidden = !order.card.querySelector('.order-card__actions > [data-order-pay]')
      && !buttons.some((button) => clean(button.textContent) === 'Pagar proposta');
  };

  // O que a proposta mais nova diz; o banco só devolve a quem participa do pedido.
  const proposals = new Map();
  const showProposal = (layer, proposal) => {
    const details = proposal?.details || {};
    const days = Number(details.days);
    layer.querySelectorAll('[data-detail-proposal]').forEach((row) => {
      const value = row.querySelector('dd');
      value.textContent = clean(value.hasAttribute('data-detail-included') ? details.included : details.excluded);
      row.hidden = !value.textContent;
    });
    const fill = (selector, text) => {
      if (!text) return;
      const value = layer.querySelector(selector);
      value.textContent = text;
      value.parentElement.hidden = false;
    };
    fill('[data-detail-materials]', details.material && (details.material === 'incluso' ? 'Incluso' : 'Por sua conta'));
    fill('[data-detail-deadline]', days > 0 ? days + (days === 1 ? ' dia' : ' dias') : '');
    layer.querySelector('[data-detail-agreed]').hidden = !proposal;
  };

  const renderProposal = (layer, order) => {
    const id = clean(order.card.dataset.remoteOrderId);
    showProposal(layer, proposals.get(id));
    const api = window.DokeSupabase?.getClient?.();
    if (!api || !id) return;
    api.from('budgets').select('id,amount_cents,details,status,declined_at,created_at').eq('order_id', id)
      .order('created_at', { ascending: false }).then(({ data }) => {
        // A mesma versão que o botão de pagar leva; canceladas e recusadas não contam.
        const open = (data || []).filter((row) => ['sent', 'accepted'].includes(row.status) && !row.declined_at);
        proposals.set(id, open.find((row) => row.id === order.card.dataset.proposalBudgetId) || open[0] || null);
        if (activeOrder === order && layer.isConnected) showProposal(layer, proposals.get(id));
      }, () => {});
  };

  const render = (layer, order) => {
    activeOrder = order;
    setText(layer, '[data-detail-title]', order.title);
    const peerLabel = order.peerRoleLabel || (order.viewerRole === 'professional' ? 'Cliente' : 'Profissional');
    setText(layer, '[data-detail-subtitle]', '', '\u00a0');
    layer.querySelector('[data-detail-subtitle]').hidden = true;
    setText(layer, '[data-detail-action-title]', order.nextAction.title);
    const waiting = order.nextAction.waiting === true;
    const spinner = layer.querySelector('[data-detail-action-spinner]');
    spinner.classList.toggle('doke-loading-spinner', waiting);
    spinner.hidden = !waiting;
    const avatar = layer.querySelector('[data-detail-peer-avatar]');
    avatar.innerHTML = order.card.querySelector('.order-card__avatar')?.innerHTML || '';
    setText(layer, '[data-detail-peer-label]', peerLabel);
    setText(layer, '[data-detail-company]', order.company);
    setText(layer, '[data-detail-address]', order.address);
    const scheduleRow = layer.querySelector('[data-detail-schedule-row]');
    const schedulePresenter = window.Doke?.patterns?.orderSchedulePresentation;
    const fallbackSchedule = Array.isArray(order.serviceSchedule)
      ? order.serviceSchedule.map((slot) => `${clean(slot.label || slot.day || 'Dia')} ${clean(slot.start)}–${clean(slot.end)}`).filter(Boolean).join(' • ')
      : '';
    const schedulePresentation = schedulePresenter?.getPresentation
      ? schedulePresenter.getPresentation(order)
      : {
          authority: order.scheduleAuthority || 'none',
          title: order.schedulePresentationTitle || 'Agenda do serviço',
          value: order.schedulePresentationValue || fallbackSchedule,
          detail: order.schedulePresentationDetail || ''
        };
    const scheduleLabel = clean(schedulePresentation.value || schedulePresentation.label);
    if (scheduleRow) {
      scheduleRow.hidden = !scheduleLabel;
      scheduleRow.dataset.scheduleAuthority = schedulePresentation.authority || 'none';
    }
    setText(layer, '[data-detail-schedule-label]', schedulePresentation.title || 'Agenda do serviço');
    setText(layer, '[data-detail-schedule]', scheduleLabel);
    const scope = layer.querySelector('[data-detail-scope]');
    if (scope) scope.textContent = String(order.scope || '').trim() || '—';
    setText(layer, '[data-detail-budget]', order.budget);
    setText(layer, '[data-detail-payment]', order.payment);
    setText(layer, '[data-detail-deadline]', order.timeline || order.deadlineLabel);
    setText(layer, '[data-detail-materials]', order.materials);
    // Campo sem informação não ocupa linha.
    layer.querySelectorAll('.orders-detail-row dd').forEach((value) => {
      const empty = /^(|—|a definir.*|pagamento a combinar|endereço a confirmar|não informad.*)$/i.test(value.textContent.trim());
      const row = value.parentElement;
      if (empty) row.hidden = true;
      else if (!row.hasAttribute('data-detail-schedule-row')) row.hidden = false;
    });
    renderTurn(layer, order);
    renderProposal(layer, order);
    ns.talk?.render(layer, order);
    renderDispute(layer, order);
    const wallet = window.Doke?.services?.wallet;
    if ((['disputed', 'completed', 'cancelled'].includes(order.status) || order.dispute?.status) && wallet?.getWalletProviderStatus?.()?.walletApiActive) {
      wallet.listDisputes({ orderId: order.id }).then((cases) => {
        if (activeOrder !== order || !layer.isConnected) return;
        const current = cases.find((item) => String(item.orderId) === String(order.id));
        if (!current) return;
        const statuses = {
          open: 'contestacao_aberta', responded: 'em_analise', under_review: 'em_analise',
          released: 'resolvida_profissional', refunded: 'reembolsado'
        };
        // Aberta pela conversa, o servidor guarda "Motivo. Relato" num campo e o código no outro.
        const coded = /^[a-z]+(_[a-z]+)*$/.test(clean(current.description));
        const cut = coded ? clean(current.reason).indexOf('. ') : -1;
        order.dispute = {
          id: current.id,
          status: statuses[current.status] || current.status,
          reason: current.reason,
          reasonLabel: cut > 0 ? clean(current.reason).slice(0, cut) : current.reason,
          reportText: coded ? (cut > 0 ? clean(current.reason).slice(cut + 2) : '') : current.description,
          responseText: current.professionalResponse,
          resolution: current.resolution,
          resolvedAt: current.resolvedAt
        };
        renderDispute(layer, order);
        renderTimeline(layer, order);
      }).catch(() => {});
    }

    const receiptButton = layer.querySelector('[data-detail-receipt]');
    if (receiptButton) {
      const receiptUrl = getOrderReceiptUrl(order);
      receiptButton.hidden = !receiptUrl;
      receiptButton.dataset.detailReceiptUrl = receiptUrl;
    }


    const action = layer.querySelector('[data-detail-action]');
    if (action) {
      action.dataset.risk = order.risk.level;
      action.dataset.status = order.status;
    }

    renderAttachments(layer, order);
    renderTimeline(layer, order);
  };

  let presentedCard = null;

  const presentPage = (card) => {
    const layer = createLayer(true);
    if (!layer.hidden && presentedCard === card) return layer;
    const order = card ? getOrder(card) : null;
    activeCard = card;
    activeOrder = order;
    presentedCard = card;
    const body = layer.querySelector('.doke-system-dialog__body');
    const feedback = layer.querySelector('[data-detail-page-feedback]');
    body.hidden = !order;
    layer.querySelector('[data-detail-actions]').hidden = !order;
    feedback.hidden = Boolean(order);
    layer.querySelectorAll('[data-detail-chat]').forEach((button) => {
      button.hidden = !order;
      button.disabled = !order;
    });
    if (order) {
      render(layer, order);
      window.Doke?.repositories?.notifications?.markAllAsRead?.({ orderId: order.id });
    } else {
      setText(layer, '[data-detail-title]', 'Pedido não disponível');
      layer.querySelector('[data-detail-subtitle]').hidden = false;
      setText(layer, '[data-detail-subtitle]', 'Este pedido não está disponível nesta conta.');
      layer.querySelector('[data-detail-receipt]').hidden = true;
      feedback.textContent = 'Volte aos pedidos para consultar os itens disponíveis.';
    }
    layer.hidden = false;
    layer.removeAttribute('aria-hidden');
    document.body.classList.add('orders-page-detail-mode', 'orders-detail-open');
    if (!layer.open) {
      layer.showModal();
      const title = layer.querySelector('[data-detail-title]');
      const overlay = window.Doke?.overlayExperience;
      pageOverlay = overlay?.open({
        id: 'orders-detail-view',
        root: layer,
        surface: layer.querySelector('.doke-system-dialog__surface'),
        initialFocus: title,
        returnFocus: false,
        onRequestClose: ({ reason }) => {
          if (reason !== overlay.closeReasons.ROUTE_CHANGE) close();
        }
      });
      title?.focus({ preventScroll: true });
    }
    return layer;
  };

  const dismissPage = () => {
    const layer = document.querySelector('[data-orders-detail-page]');
    if (layer) {
      if (layer.open) layer.close();
      layer.hidden = true;
    }
    pageOverlay?.close({ restoreFocus: false });
    pageOverlay = null;
    if (document.body.classList.contains('orders-page-detail-mode')) {
      document.body.classList.remove('orders-page-detail-mode', 'orders-detail-open');
    }
    presentedCard = null;
    activeCard = null;
    activeOrder = null;
  };

  const open = (trigger) => {
    const order = getOrder(trigger);
    if (!order) return;
    if (document.body.dataset.page === 'pedidos' && ns.detailRoute) {
      return ns.detailRoute.open(order.id, trigger);
    }
    const layer = createLayer();
    const drawer = layer.querySelector('.orders-detail-drawer');
    activeTrigger = trigger;
    render(layer, order);
    layer.hidden = false;
    layer.setAttribute('aria-hidden','false');
    document.body.classList.add('orders-detail-open');
    requestAnimationFrame(() => {
      layer.classList.add('is-open');
      drawer?.focus({ preventScroll: true });
    });
  };

  const close = (options = {}) => {
    if (ns.detailRoute?.isActive()) {
      // A janela some na hora; a volta do endereço termina a limpeza logo depois.
      const page = document.querySelector('[data-orders-detail-page]');
      const back = ns.detailRoute.back();
      if (page?.open) page.close();
      presentedCard = null;
      return back;
    }
    const layer = document.querySelector('[data-orders-detail-layer]');
    if (!layer) return Promise.resolve();

    const {
      handoff = false,
      preserveCard = false,
      skipFocusReturn = false
    } = options;

    if (handoff) {
      layer.classList.add('is-handover');
    }

    layer.classList.remove('is-open');
    layer.setAttribute('aria-hidden','true');
    document.body.classList.remove('orders-detail-open');

    return new Promise((resolve) => {
      window.setTimeout(() => {
        if (!layer.classList.contains('is-open')) {
          layer.hidden = true;
        }
        layer.classList.remove('is-handover');

        if (!preserveCard) {
          activeCard = null;
        }

        if (!skipFocusReturn && activeTrigger && typeof activeTrigger.focus === 'function') {
          activeTrigger.focus({ preventScroll: true });
        }

        if (!preserveCard) {
          activeTrigger = null;
          activeOrder = null;
        }

        resolve();
      }, handoff ? TRANSITION_MS : 220);
    });
  };


  const openDisputeReplyForm = (trigger) => {
    const layer = trigger?.closest?.('[data-orders-detail-layer]') || document.querySelector('[data-orders-detail-layer]');
    if (!layer) return;
    const form = layer.querySelector('[data-detail-dispute-reply-form]');
    const input = layer.querySelector('[data-detail-dispute-reply-input]');
    const feedback = layer.querySelector('[data-detail-dispute-reply-feedback]');
    if (!form) return;
    form.hidden = false;
    if (feedback) {
      feedback.hidden = true;
      feedback.textContent = '';
    }
    window.requestAnimationFrame(() => input?.focus?.({ preventScroll: false }));
  };

  const closeDisputeReplyForm = (trigger) => {
    const layer = trigger?.closest?.('[data-orders-detail-layer]') || document.querySelector('[data-orders-detail-layer]');
    const form = layer?.querySelector?.('[data-detail-dispute-reply-form]');
    const feedback = layer?.querySelector?.('[data-detail-dispute-reply-feedback]');
    if (form) form.hidden = true;
    if (feedback) {
      feedback.hidden = true;
      feedback.textContent = '';
    }
  };

  const updateDisputeResponseUi = (layer, responseText, responseAt) => {
    const responseBox = layer.querySelector('[data-detail-dispute-response]');
    const responseCopy = layer.querySelector('[data-detail-dispute-response-text]');
    const responseMeta = layer.querySelector('[data-detail-dispute-response-meta]');
    const replyButton = layer.querySelector('[data-detail-dispute-reply-open]');
    if (responseBox) responseBox.hidden = false;
    if (responseCopy) responseCopy.textContent = responseText;
    if (responseMeta) responseMeta.textContent = responseAt ? `Enviada em ${responseAt}` : 'Resposta registrada no pedido.';
    if (replyButton) replyButton.textContent = 'Atualizar resposta';
    setText(layer, '[data-detail-dispute-status]', 'Em análise');
    const analysis = layer.querySelector('[data-detail-dispute-analysis]');
    const analysisKicker = layer.querySelector('[data-detail-dispute-analysis-kicker]');
    const analysisTitle = layer.querySelector('[data-detail-dispute-analysis-title]');
    const analysisText = layer.querySelector('[data-detail-dispute-analysis-text]');
    const analysisActions = layer.querySelector('[data-detail-dispute-support-actions]');
    const canResolveDispute = canUseSupportDisputeActions();
    if (analysis) analysis.hidden = false;
    if (analysisKicker) analysisKicker.textContent = canResolveDispute ? 'Decisão do suporte' : 'Resultado da análise';
    if (analysisTitle) analysisTitle.textContent = canResolveDispute ? 'Pronto para decidir' : 'Aguardando decisão do suporte';
    if (analysisText) {
      analysisText.textContent = canResolveDispute
        ? 'Resposta registrada. Decida se o valor vai para o profissional ou volta para o cliente.'
        : 'Resposta registrada. A contestação aguarda decisão do suporte.';
    }
    if (analysisActions) analysisActions.hidden = !canResolveDispute;
  };

  const submitDisputeReply = (form) => {
    const layer = form.closest('[data-orders-detail-layer]');
    const input = form.querySelector('[data-detail-dispute-reply-input]');
    const submit = form.querySelector('[data-detail-dispute-reply-submit]');
    const feedback = form.querySelector('[data-detail-dispute-reply-feedback]');
    const responseText = clean(input?.value || '');
    if (!responseText) {
      if (feedback) {
        feedback.hidden = false;
        feedback.textContent = 'Escreva uma resposta antes de salvar.';
      }
      input?.focus?.();
      return;
    }
    const wallet = window.Doke?.services?.wallet || window.Doke?.repositories?.wallet;
    if (!wallet || typeof wallet.respondDispute !== 'function') {
      if (feedback) {
        feedback.hidden = false;
        feedback.textContent = 'Resposta indisponível. Recarregue a página.';
      }
      return;
    }
    const dispute = activeOrder?.dispute || {};
    const payload = {
      disputeId: dispute.id || layer?.querySelector('[data-detail-dispute-section]')?.dataset.disputeId || '',
      orderId: activeOrder?.id || layer?.querySelector('[data-detail-dispute-section]')?.dataset.orderId || '',
      responseText
    };
    if (submit) {
      submit.disabled = true;
      submit.textContent = 'Salvando...';
    }
    if (feedback) {
      feedback.hidden = true;
      feedback.textContent = '';
    }
    wallet.respondDispute(payload).then((result) => {
      const updated = result?.dispute || {};
      const nextResponse = updated.responseText || responseText;
      const responseAt = updated.responseAt || '';
      if (activeOrder) {
        activeOrder.dispute = Object.assign({}, activeOrder.dispute, updated, { responseText: nextResponse, responseAt, status: updated.status || activeOrder.dispute?.status });
        activeOrder.statusLabel = updated.status === 'em_analise' ? 'Em análise' : activeOrder.statusLabel;
      }
      if (activeCard) {
        activeCard.dataset.disputeResponseText = nextResponse;
        activeCard.dataset.disputeResponseAt = responseAt;
        activeCard.dataset.disputeStatus = updated.status || activeCard.dataset.disputeStatus || '';
        activeCard.dataset.detailStatus = updated.status === 'em_analise' ? 'Em análise' : activeCard.dataset.detailStatus || '';
      }
      updateDisputeResponseUi(layer, nextResponse, responseAt);
      form.hidden = true;
      if (feedback) {
        feedback.hidden = false;
        feedback.textContent = 'Resposta registrada para análise.';
      }
      window.DokeHydrateLocalOrders?.({ force: true });
    }).catch((error) => {
      if (feedback) {
        feedback.hidden = false;
        feedback.textContent = window.KontratErrorText(error, 'Não foi possível salvar a resposta.');
      }
    }).finally(() => {
      if (submit) {
        submit.disabled = false;
        submit.textContent = 'Salvar resposta';
      }
    });
  };

  const resolveDisputeFromDetails = (trigger) => {
    const layer = trigger?.closest?.('[data-orders-detail-layer]') || document.querySelector('[data-orders-detail-layer]');
    if (!layer) return;
    const resolution = trigger?.dataset?.detailDisputeResolve || '';
    if (!resolution) return;
    const feedback = layer.querySelector('[data-detail-dispute-analysis-feedback]');
    if (!canUseSupportDisputeActions()) {
      if (feedback) {
        feedback.hidden = false;
        feedback.textContent = 'Só o suporte pode concluir a análise da contestação.';
      }
      return;
    }
    const wallet = window.Doke?.services?.wallet || window.Doke?.repositories?.wallet;
    if (!wallet || typeof wallet.resolveDispute !== 'function') {
      if (feedback) {
        feedback.hidden = false;
        feedback.textContent = 'Resolução indisponível. Recarregue a página.';
      }
      return;
    }
    const dispute = activeOrder?.dispute || {};
    const payload = {
      disputeId: dispute.id || layer.querySelector('[data-detail-dispute-section]')?.dataset.disputeId || '',
      orderId: activeOrder?.id || layer.querySelector('[data-detail-dispute-section]')?.dataset.orderId || '',
      resolution
    };
    const buttons = Array.from(layer.querySelectorAll('[data-detail-dispute-resolve]'));
    buttons.forEach((button) => { button.disabled = true; });
    if (feedback) {
      feedback.hidden = false;
      feedback.textContent = resolution === 'cliente' ? 'Reembolsando cliente...' : 'Liberando repasse...';
    }
    wallet.resolveDispute(payload).then((result) => {
      const updated = result?.dispute || {};
      const statusLabel = getResolvedStatusLabel(updated);
      if (activeOrder) {
        activeOrder.dispute = Object.assign({}, activeOrder.dispute, updated, {
          state: updated.status === 'reembolsado' || updated.status === 'resolvida_cliente' ? 'reembolsado' : 'resolvida',
          status: updated.status
        });
        activeOrder.statusLabel = statusLabel;
      }
      if (activeCard) {
        activeCard.dataset.disputeStatus = updated.status || activeCard.dataset.disputeStatus || '';
        activeCard.dataset.disputeResolution = updated.resolution || '';
        activeCard.dataset.detailStatus = statusLabel;
      }
      setText(layer, '[data-detail-dispute-status]', statusLabel);
      const section = layer.querySelector('[data-detail-dispute-section]');
      if (section) section.dataset.disputeState = getDisputeVisualState(updated);
      const analysis = layer.querySelector('[data-detail-dispute-analysis]');
      const analysisKicker = layer.querySelector('[data-detail-dispute-analysis-kicker]');
      const analysisTitle = layer.querySelector('[data-detail-dispute-analysis-title]');
      const analysisText = layer.querySelector('[data-detail-dispute-analysis-text]');
      const analysisActions = layer.querySelector('[data-detail-dispute-support-actions]');
      if (analysis) analysis.hidden = false;
      if (analysisKicker) analysisKicker.textContent = 'Resultado da análise';
      if (analysisTitle) analysisTitle.textContent = getDisputeDecisionTitle(updated, { canResolve: true });
      if (analysisText) analysisText.textContent = getDisputeResultCopy(updated, { canResolve: true });
      if (analysisActions) analysisActions.hidden = true;
      const replyButton = layer.querySelector('[data-detail-dispute-reply-open]');
      if (replyButton) replyButton.hidden = true;
      if (feedback) {
        feedback.hidden = false;
        feedback.textContent = getDisputeResultCopy(updated, { canResolve: true });
      }
      window.DokeHydrateLocalOrders?.({ force: true });
    }).catch((error) => {
      if (feedback) {
        feedback.hidden = false;
        feedback.textContent = window.KontratErrorText(error, 'Não foi possível concluir a análise.');
      }
    }).finally(() => {
      buttons.forEach((button) => { button.disabled = false; });
    });
  };

  const openChatPanel = () => {
    if (!activeCard || !ns.chat?.openFromCard) return;
    if (ns.detailRoute?.isActive()) return ns.chat.openFromCard(activeCard);
    const card = activeCard;
    close({ handoff: true, preserveCard: true, skipFocusReturn: true }).then(() => {
      window.setTimeout(() => ns.chat.openFromCard(card), 24);
    });
  };

  const bind = () => {
    document.addEventListener('click', (event) => {
      const closeButton = event.target.closest('[data-orders-detail-close]');
      if (closeButton) {
        event.preventDefault();
        close();
        return;
      }

      const receiptButton = event.target.closest('[data-detail-receipt]');
      if (receiptButton) {
        event.preventDefault();
        openReceiptForActiveOrder();
        return;
      }

      const replyOpenButton = event.target.closest('[data-detail-dispute-reply-open]');
      if (replyOpenButton) {
        event.preventDefault();
        openDisputeReplyForm(replyOpenButton);
        return;
      }

      const replyCancelButton = event.target.closest('[data-detail-dispute-reply-cancel]');
      if (replyCancelButton) {
        event.preventDefault();
        closeDisputeReplyForm(replyCancelButton);
        return;
      }

      const resolveButton = event.target.closest('[data-detail-dispute-resolve]');
      if (resolveButton) {
        event.preventDefault();
        resolveDisputeFromDetails(resolveButton);
        return;
      }

      const chatButton = event.target.closest('[data-detail-chat]');
      if (chatButton) {
        event.preventDefault();
        openChatPanel();
        return;
      }

      const detailButton = event.target.closest('[data-order-open="details"]');
      const card = event.target.closest('.order-card');
      const onControl = event.target.closest('a, button, input, label, select, textarea, [role="menu"]');
      // Selecionando, o toque marca o pedido, inclusive no título.
      if (event.target.closest('.orders-is-selecting') || (!detailButton && (!card || onControl))) return;
      if (detailButton && !detailButton.closest('.order-card')) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
      open(detailButton || card);
    }, true);

    document.addEventListener('submit', (event) => {
      const replyForm = event.target.closest?.('[data-detail-dispute-reply-form]');
      if (!replyForm) return;
      event.preventDefault();
      submitDisputeReply(replyForm);
    }, true);

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !ns.detailRoute?.isActive() && !event.target.closest?.('[data-doke-ai-context]')) close();
    }, true);
  };

  ns.details = Object.freeze({ open, close, presentPage, dismissPage });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind, { once: true });
  } else {
    bind();
  }
})();
