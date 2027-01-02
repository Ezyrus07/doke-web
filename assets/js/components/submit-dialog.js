// Envio para análise: a janela gira enquanto envia e termina no visto que se desenha.
(function (root) {
  'use strict';
  if (root.KontratSubmitDialog) return;

  const CHECK = '<svg class="doke-success-check" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" pathLength="1"></circle><path d="M20 33l8 8 17-18" pathLength="1"></path></svg>';

  // `onClose` roda quando a pessoa fecha depois do envio; enquanto envia, não fecha.
  function create(host, { href, onClose, action = 'Acompanhar no perfil', onAction }) {
    const dialog = document.createElement('dialog');
    dialog.className = 'doke-system-dialog';
    dialog.dataset.submitState = '';
    dialog.setAttribute('aria-labelledby', 'kontrat-submit-title');
    dialog.innerHTML = '<div class="doke-system-dialog__surface">'
      + '<header class="doke-system-dialog__header"><h2 class="doke-system-dialog__title" id="kontrat-submit-title" tabindex="-1"></h2>'
      + '<button class="doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" aria-label="Fechar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg></button></header>'
      + '<span class="doke-loading-spinner" aria-hidden="true"></span><p class="doke-system-dialog__message" role="status"></p>'
      + '<footer class="doke-system-dialog__actions"><a class="doke-btn doke-btn--primary doke-btn--pill"></a></footer></div>';
    host.append(dialog);

    const find = (selector) => dialog.querySelector(selector);
    const link = find('a');
    link.href = href;
    link.textContent = action;
    // Quem troca de página por dentro do site fecha a janela antes.
    if (onAction) link.addEventListener('click', (event) => { event.preventDefault(); if (dialog.open) dialog.close(); onAction(); });

    function show(phase, title, message) {
      const pending = phase === 'pending';
      dialog.dataset.phase = phase;
      find('h2').textContent = title;
      find('p').textContent = message;
      find('.doke-loading-spinner').hidden = !pending;
      find('header button').hidden = pending;
      find('footer').hidden = pending;
      // Recriado a cada vez para o traço se desenhar de novo.
      find('.doke-success-check')?.remove();
      if (!pending) find('p').insertAdjacentHTML('beforebegin', CHECK);
      if (!dialog.open) dialog.showModal();
      (pending ? find('h2') : link).focus({ preventScroll: true });
    }

    const hide = () => { if (dialog.open) dialog.close(); };
    function dismiss() {
      if (dialog.dataset.phase !== 'success') return;
      hide();
      onClose?.();
    }
    find('header button').addEventListener('click', dismiss);
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); dismiss(); });

    return Object.freeze({
      pending: (title, message) => show('pending', title, message),
      success: (title, message) => show('success', title, message),
      hide
    });
  }

  root.KontratSubmitDialog = Object.freeze({ create });
})(window);
