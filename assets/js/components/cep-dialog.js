(function () {
  'use strict';

  let activeDialog = null;

  function open({ trigger, signal, lookup, initialValue = '', autoApply = false }) {
    if (activeDialog || signal?.aborted) return Promise.resolve(null);

    const dialog = document.createElement('dialog');
    dialog.className = 'doke-system-dialog';
    dialog.id = 'cep-dialog';
    dialog.dataset.cepDialog = '';
    dialog.setAttribute('aria-labelledby', 'cep-dialog-title');
    dialog.setAttribute('aria-describedby', 'cep-dialog-description');
    dialog.innerHTML = `
      <form class="doke-system-dialog__surface" novalidate>
        <header class="doke-system-dialog__header">
          <h2 class="doke-system-dialog__title" id="cep-dialog-title">Inserir CEP</h2>
          <button class="doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-cep-close aria-label="Fechar">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>
          </button>
        </header>
        <p class="doke-system-dialog__message" id="cep-dialog-description">Digite o CEP para preencher estado, cidade e bairro automaticamente.</p>
        <label class="doke-system-dialog__field doke-field">
          <span>CEP</span>
          <input class="doke-input" name="cep" type="text" inputmode="numeric" autocomplete="postal-code" placeholder="30140-071" maxlength="9" required autofocus aria-describedby="cep-dialog-feedback">
        </label>
        <p class="doke-system-dialog__message" id="cep-dialog-feedback" role="status"></p>
        <footer class="doke-system-dialog__actions">
          <button class="doke-btn doke-btn--outline" type="button" data-cep-close>Cancelar</button>
          <button class="doke-btn doke-btn--primary doke-btn--pill" type="submit">Preencher</button>
        </footer>
      </form>`;
    const form = dialog.querySelector('form');
    const input = form.elements.cep;
    const feedback = dialog.querySelector('#cep-dialog-feedback');
    const submit = form.querySelector('[type="submit"]');
    input.value = initialValue;

    return new Promise((resolve) => {
      const lifecycle = new AbortController();
      let overlay;
      let settled = false;
      let pending = false;
      let pressedBackdrop = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', abort);
        lifecycle.abort();
        if (dialog.open) dialog.close();
        overlay?.close({ restoreFocus: false });
        dialog.remove();
        if (!document.querySelector('.doke-system-dialog[open], .doke-system-dialog:not(dialog):not([hidden])')) {
          document.body.classList.remove('doke-system-dialog-open');
        }
        activeDialog = null;
        if (trigger?.isConnected) {
          trigger.setAttribute('aria-expanded', 'false');
          trigger.removeAttribute('aria-controls');
          if (!signal?.aborted && !leavingRoute) trigger.focus({ preventScroll: true });
        }
        resolve(result);
      };
      let leavingRoute = false;
      const abort = () => finish(null);
      const showError = (message) => {
        feedback.dataset.state = 'error';
        feedback.textContent = message;
        input.setAttribute('aria-invalid', 'true');
        input.focus();
      };
      const apply = async () => {
        if (settled || pending) return;
        const digits = input.value.replace(/\D/g, '');
        if (digits.length !== 8) {
          showError('Digite um CEP válido com 8 números.');
          return;
        }
        pending = true;
        input.readOnly = true;
        submit.disabled = true;
        form.setAttribute('aria-busy', 'true');
        feedback.textContent = 'Consultando CEP…';
        delete feedback.dataset.state;
        try {
          const address = await lookup(digits, lifecycle.signal);
          if (settled) return;
          if (!address) showError('CEP não encontrado. Revise os números e tente novamente.');
          else finish({ postalCode: digits.slice(0, 5) + '-' + digits.slice(5), address });
        } catch {
          if (!settled) showError('Não foi possível consultar o CEP. Tente novamente.');
        } finally {
          if (!settled) {
            pending = false;
            input.readOnly = false;
            submit.disabled = false;
            form.removeAttribute('aria-busy');
          }
        }
      };

      form.addEventListener('submit', (event) => { event.preventDefault(); void apply(); });
      input.addEventListener('input', () => {
        const digits = input.value.replace(/\D/g, '').slice(0, 8);
        input.value = digits.length > 5 ? digits.slice(0, 5) + '-' + digits.slice(5) : digits;
        input.removeAttribute('aria-invalid');
        feedback.textContent = '';
        if (autoApply && digits.length === 8) void apply();
      });
      dialog.querySelectorAll('[data-cep-close]').forEach((button) => button.addEventListener('click', abort));
      dialog.addEventListener('cancel', (event) => { event.preventDefault(); abort(); });
      dialog.addEventListener('pointerdown', (event) => { pressedBackdrop = event.target === dialog; });
      dialog.addEventListener('click', (event) => {
        if (pressedBackdrop && event.target === dialog) abort();
        pressedBackdrop = false;
      });
      signal?.addEventListener('abort', abort, { once: true });
      document.addEventListener('doke:route-leaving', () => {
        leavingRoute = true;
        abort();
      }, { once: true, signal: lifecycle.signal });

      activeDialog = dialog;
      document.body.appendChild(dialog);
      dialog.showModal();
      document.body.classList.add('doke-system-dialog-open');
      trigger?.setAttribute('aria-expanded', 'true');
      trigger?.setAttribute('aria-controls', dialog.id);
      overlay = window.Doke?.overlayExperience?.open({
        id: 'cep-dialog', root: dialog, surface: form, trigger, initialFocus: input,
        onRequestClose: abort, onAfterClose: abort
      });
      if (initialValue) input.select();
    });
  }

  window.DokeCepDialog = Object.freeze({ open });
})();
