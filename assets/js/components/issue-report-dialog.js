/* Shared prompt for client-side service problem reports. */
(() => {
  'use strict';

  const DIALOG_ID = 'doke-issue-report-dialog';
  const REASONS = [
    ['service_not_completed', 'Serviço não foi concluído'],
    ['different_result', 'Resultado diferente do combinado'],
    ['professional_unresponsive', 'Profissional não respondeu'],
    ['other', 'Outro motivo']
  ];
  const BEFORE_COMPLETION = [
    ['professional_absent', 'O profissional não apareceu'],
    ['professional_unresponsive', 'O profissional não responde'],
    ['service_delayed', 'O serviço está atrasado'],
    ['service_abandoned', 'O profissional abandonou o serviço'],
    ['agreement_changed', 'Mudaram o que foi combinado'],
    ['cancellation_requested', 'Quero cancelar a contratação'],
    ['other', 'Outro problema']
  ];

  const PROFESSIONAL = [
    ['client_unresponsive', 'O cliente não responde'],
    ['client_not_confirming', 'O cliente não confirma a conclusão'],
    ['no_access', 'Não consigo acesso ao local'],
    ['agreement_changed', 'Mudaram o que foi combinado'],
    ['other', 'Outro problema']
  ];

  // Primeiro passo, em palavras simples. Cada caminho diz o que acontece depois.
  const PATHS = {
    client: [
      ['talk', 'Conversar com o profissional', 'Muitas vezes uma mensagem resolve.'],
      ['adjust', 'Pedir um ajuste no serviço', 'Abrimos a conversa com o pedido já começado. Você completa e envia.'],
      ['help', 'Pedir ajuda à Kontrat', 'Nossa equipe analisa e o pagamento fica protegido até a decisão.']
    ],
    professional: [
      ['talk', 'Conversar com o cliente', 'Muitas vezes uma mensagem resolve.'],
      ['help', 'Pedir ajuda à Kontrat', 'Nossa equipe responde pela página de Ajuda. O pagamento não muda.']
    ]
  };

  async function request(options = {}) {
    const { signal, trigger = document.activeElement, onSubmit } = options;
    const professional = options.role === 'professional';
    const reasons = professional ? PROFESSIONAL : options.beforeCompletion ? BEFORE_COMPLETION : REASONS;
    if (signal?.aborted || document.getElementById(DIALOG_ID)) return null;

    const dialog = document.createElement('dialog');
    dialog.id = DIALOG_ID;
    dialog.className = 'doke-system-dialog';
    dialog.dataset.issueReportDialog = 'true';
    dialog.setAttribute('aria-labelledby', 'issue-report-title');
    dialog.setAttribute('aria-describedby', 'issue-report-text');
    dialog.innerHTML = `
      <form class="doke-system-dialog__surface" data-issue-report-form novalidate>
        <header class="doke-system-dialog__header">
          <h2 class="doke-system-dialog__title" id="issue-report-title" data-issue-report-title></h2>
          <button class="doke-close-button" type="button" data-issue-report-cancel aria-label="Fechar">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>
          </button>
        </header>
        <p class="doke-system-dialog__message" id="issue-report-text" data-issue-report-text></p>
        <div class="doke-system-dialog__field doke-field">
          <label id="issue-report-reason-label" for="issue-report-reason">O que aconteceu?</label>
          <select id="issue-report-reason" data-doke-select data-issue-report-reason required>
            <option value="">Selecione um motivo</option>
          </select>
        </div>
        <label class="doke-system-dialog__field doke-field">
          <span>Descrição curta</span>
          <textarea class="doke-system-dialog__input doke-textarea" data-issue-report-input rows="4" maxlength="360" required placeholder="Ex.: o serviço foi pago, mas ainda não foi concluído conforme combinado."></textarea>
        </label>
        <p class="doke-system-dialog__message" data-issue-report-summary hidden><strong>Pedido selecionado</strong><br><span></span></p>
        <p class="doke-system-dialog__message" id="issue-report-error" data-state="error" role="alert"></p>
        <footer class="doke-system-dialog__actions">
          <button class="doke-btn doke-btn--outline" type="button" data-issue-report-cancel>Cancelar</button>
          <button class="doke-btn doke-btn--primary doke-btn--pill" type="submit" data-issue-report-submit></button>
        </footer>
      </form>`;

    const form = dialog.querySelector('form');
    const reasonSelect = form.querySelector('[data-issue-report-reason]');
    const detailsInput = form.querySelector('[data-issue-report-input]');
    const error = form.querySelector('#issue-report-error');
    const submit = form.querySelector('[data-issue-report-submit]');
    const submitLabel = options.submitLabel || 'Enviar relato';
    const summary = form.querySelector('[data-issue-report-summary]');
    const orderTitle = String(options.orderTitle || '').trim();
    form.querySelector('[data-issue-report-title]').textContent = options.title || 'Relatar problema';
    form.querySelector('[data-issue-report-text]').textContent = options.text || 'Conte o que aconteceu. O repasse ficará pausado enquanto o pedido é analisado.';
    submit.textContent = submitLabel;
    summary.hidden = !orderTitle;
    summary.querySelector('span').textContent = orderTitle;
    reasons.forEach(([value, label]) => reasonSelect.add(new Option(label, value)));

    // Com atalhos de conversa, a pessoa escolhe o caminho antes de ver o formulário.
    const title = form.querySelector('[data-issue-report-title]');
    const text = form.querySelector('[data-issue-report-text]');
    const formParts = [reasonSelect.closest('.doke-system-dialog__field'), detailsInput.closest('.doke-system-dialog__field'), submit];
    let paths = null;
    if (options.paths) {
      // Cada botão forma um grupo com a sua explicação.
      const groups = PATHS[professional ? 'professional' : 'client'].map(([path, label, hint]) => {
        const group = document.createElement('div');
        group.className = 'doke-system-dialog__field';
        const choice = document.createElement('button');
        choice.type = 'button';
        choice.className = 'doke-btn doke-btn--secondary';
        choice.dataset.issueReportPath = path;
        choice.textContent = label;
        const note = document.createElement('p');
        note.className = 'doke-system-dialog__message';
        note.textContent = hint;
        group.append(choice, note);
        return group;
      });
      const finalTitle = title.textContent;
      const finalText = text.textContent;
      title.textContent = 'Como podemos ajudar?';
      text.textContent = 'Escolha o que você quer fazer.';
      const choices = document.createElement('div');
      choices.className = 'doke-system-dialog__choices';
      choices.append(...groups);
      text.after(choices);
      formParts.forEach((part) => { part.hidden = true; });
      paths = {
        first: groups[0].querySelector('button'),
        showForm: () => {
        choices.hidden = true;
        title.textContent = finalTitle;
        text.textContent = finalText;
        formParts.forEach((part) => { part.hidden = false; });
        }
      };
    }

    document.body.appendChild(dialog);
    const liteSelect = window.DokeLiteSelect;
    liteSelect?.enhance(reasonSelect);
    const reasonControl = reasonSelect.closest('[data-doke-select-root]')?.querySelector('.doke-select__trigger') || reasonSelect;
    if (reasonControl !== reasonSelect) {
      reasonSelect.tabIndex = -1;
      reasonSelect.setAttribute('aria-hidden', 'true');
      reasonControl.id = 'issue-report-reason-trigger';
      form.querySelector('#issue-report-reason-label').htmlFor = reasonControl.id;
      const value = reasonControl.querySelector('[data-doke-select-label]');
      value.id = 'issue-report-reason-value';
      reasonControl.setAttribute('aria-labelledby', 'issue-report-reason-label issue-report-reason-value');
    }

    const overlay = window.Doke?.overlayExperience;
    let overlayHandle;
    let busy = false;
    let invalidControl;
    let backdropPressed = false;

    function clearError() {
      invalidControl?.removeAttribute('aria-invalid');
      invalidControl?.removeAttribute('aria-describedby');
      reasonSelect.removeAttribute('aria-invalid');
      invalidControl = null;
      error.textContent = '';
    }

    function showFieldError(control, message) {
      invalidControl = control;
      if (control === reasonControl) reasonSelect.setAttribute('aria-invalid', 'true');
      control.setAttribute('aria-invalid', 'true');
      control.setAttribute('aria-describedby', error.id);
      error.textContent = message;
      control.focus();
    }

    return new Promise((resolve) => {
      function finish(report, restoreFocus = true) {
        if (!dialog.isConnected) return;
        if (reasonControl.getAttribute('aria-expanded') === 'true') liteSelect.closeMenu();
        dialog.close();
        if (overlayHandle) overlayHandle.close({ restoreFocus });
        else if (restoreFocus && trigger?.isConnected) trigger.focus({ preventScroll: true });
        dialog.remove();
        signal?.removeEventListener('abort', abort);
        resolve(report);
      }

      function abort() {
        finish(null, false);
      }

      function cancel() {
        if (!busy) finish(null);
      }

      signal?.addEventListener('abort', abort, { once: true });
      dialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        cancel();
      });
      dialog.addEventListener('pointerdown', (event) => {
        backdropPressed = event.target === dialog;
      });
      dialog.addEventListener('click', (event) => {
        if (event.target.closest('[data-issue-report-cancel]') || (backdropPressed && event.target === dialog)) cancel();
        backdropPressed = false;
        const path = event.target.closest('[data-issue-report-path]')?.dataset.issueReportPath;
        if (path === 'help') {
          paths.showForm();
          reasonControl.focus();
        } else if (path) {
          finish(null, false);
          options.paths[path]?.();
        }
      });
      reasonSelect.addEventListener('change', () => {
        if (invalidControl === reasonControl) clearError();
      });
      detailsInput.addEventListener('input', () => {
        if (invalidControl === detailsInput) clearError();
      });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (busy) return;
        clearError();
        const reasonCode = reasonSelect.value;
        const reasonLabel = reasons.find(([value]) => value === reasonCode)?.[1];
        if (!reasonLabel) {
          showFieldError(reasonControl, 'Selecione um motivo para o relato.');
          return;
        }
        const details = detailsInput.value.trim();
        if (!details || details.length > detailsInput.maxLength) {
          showFieldError(detailsInput, 'Descreva o problema em até 360 caracteres.');
          return;
        }

        const report = { reasonCode, reasonLabel, details, reason: reasonLabel + '. ' + details };
        if (onSubmit) {
          busy = true;
          submit.disabled = true;
          submit.textContent = 'Enviando…';
          try {
            await onSubmit(report);
          } catch (failure) {
            if (!dialog.isConnected) return;
            busy = false;
            submit.disabled = false;
            submit.textContent = submitLabel;
            error.textContent = failure?.message || 'Não foi possível enviar o relato.';
            submit.focus();
            return;
          }
        }
        finish(report);
      });

      dialog.showModal();
      if (!dialog.isConnected) return;
      overlayHandle = overlay?.open({
        id: DIALOG_ID,
        root: dialog,
        surface: dialog,
        trigger,
        initialFocus: paths?.first || reasonControl,
        closeOnEscape: false,
        onRequestClose: ({ reason }) => {
          if (reason === overlay.closeReasons.ROUTE_CHANGE) abort();
          else cancel();
        }
      });
      (paths?.first || reasonControl).focus();
    });
  }

  window.DokeIssueReportDialog = Object.freeze({ request });
})();
