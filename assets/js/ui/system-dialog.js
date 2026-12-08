(function () {
  'use strict';
  var queue = Promise.resolve();
  var active = null;

  function ensureRoot() {
    var existing = document.querySelector('[data-doke-system-dialog]');
    if (existing) return existing;
    var root = document.createElement('div');
    root.className = 'doke-system-dialog';
    root.hidden = true;
    root.dataset.dokeSystemDialog = '';
    root.innerHTML = [
      '<div class="doke-system-dialog__backdrop doke-overlay__backdrop" data-doke-dialog-cancel aria-hidden="true"></div>',
      '<section class="doke-system-dialog__surface doke-overlay__surface doke-modal-surface doke-modal-surface--scroll" data-modal-control-style="outline" role="dialog" aria-modal="true" aria-labelledby="doke-system-dialog-title" aria-describedby="doke-system-dialog-message" tabindex="-1">',
      '<header class="doke-overlay__header doke-modal-header"><span class="doke-modal-eyebrow" data-doke-dialog-eyebrow hidden></span><h2 class="doke-overlay__title doke-modal-title" id="doke-system-dialog-title" data-doke-dialog-title></h2><button class="doke-system-dialog__close doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-doke-dialog-cancel aria-label="Fechar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg></button></header>',
      '<div class="doke-overlay__body doke-modal-body"><p class="doke-system-dialog__message doke-modal-description" id="doke-system-dialog-message" data-doke-dialog-message></p><label class="doke-system-dialog__field doke-modal-field" data-doke-dialog-field hidden><span class="doke-label" data-doke-dialog-label>Resposta</span><textarea class="doke-textarea" data-doke-dialog-input></textarea></label></div>',
      '<footer class="doke-overlay__actions doke-modal-actions"><button class="doke-btn doke-btn--ghost" type="button" data-doke-dialog-cancel>Cancelar</button><button class="doke-btn doke-btn--primary" type="button" data-doke-dialog-confirm>Confirmar</button></footer>',
      '</section>'
    ].join('');
    document.body.appendChild(root);
    return root;
  }

  function open(options) {
    return new Promise(function (resolve) {
      var root = ensureRoot();
      var surface = root.querySelector('.doke-system-dialog__surface');
      var backdrop = root.querySelector('.doke-system-dialog__backdrop');
      var title = root.querySelector('[data-doke-dialog-title]');
      var eyebrow = root.querySelector('[data-doke-dialog-eyebrow]');
      var message = root.querySelector('[data-doke-dialog-message]');
      var field = root.querySelector('[data-doke-dialog-field]');
      var label = root.querySelector('[data-doke-dialog-label]');
      var input = root.querySelector('[data-doke-dialog-input]');
      var actions = root.querySelector('.doke-modal-actions');
      var confirm = root.querySelector('[data-doke-dialog-confirm]');
      var cancelButtons = Array.prototype.slice.call(root.querySelectorAll('[data-doke-dialog-cancel]'));
      var previousFocus = document.activeElement;
      var type = options.type || 'alert';
      var settled = false;

      title.textContent = options.title || (type === 'confirm' ? 'Confirmar ação' : type === 'prompt' ? 'Preencha a informação' : 'Aviso');
      eyebrow.textContent = options.eyebrow || '';
      eyebrow.hidden = !options.eyebrow;
      message.textContent = String(options.message || '');
      field.hidden = type !== 'prompt';
      label.textContent = options.label || 'Resposta';
      input.value = options.defaultValue == null ? '' : String(options.defaultValue);
      input.placeholder = options.placeholder || '';
      input.maxLength = Number(options.maxLength || 1000);
      confirm.textContent = options.confirmText || (type === 'alert' ? 'Entendi' : 'Confirmar');
      confirm.classList.toggle('doke-btn--danger', Boolean(options.danger));
      confirm.classList.toggle('doke-btn--primary', !options.danger);
      cancelButtons.forEach(function (button) { button.hidden = type === 'alert' && actions.contains(button); });

      actions.classList.toggle('doke-modal-actions--single', type === 'alert');

      function finish(value) {
        if (settled) return;
        settled = true;
        root.hidden = true;
        document.body.classList.remove('doke-system-dialog-open');
        document.removeEventListener('keydown', onKeydown, true);
        confirm.removeEventListener('click', onConfirm);
        cancelButtons.forEach(function (button) { button.removeEventListener('click', onCancel); });
        active = null;
        if (previousFocus && previousFocus.focus) previousFocus.focus({ preventScroll: true });
        resolve(value);
      }
      function onConfirm() { finish(type === 'prompt' ? input.value : true); }
      function onCancel(event) {
        if (type === 'alert' && event?.currentTarget === backdrop) return;
        finish(type === 'prompt' ? null : false);
      }
      function onKeydown(event) {
        if (event.key === 'Escape') { event.preventDefault(); onCancel(); return; }
        if (event.key === 'Tab') {
          var controls = Array.from(surface.querySelectorAll('button, textarea')).filter(function (control) {
            return !control.closest('[hidden]') && !control.disabled;
          });
          var first = controls[0];
          var last = controls[controls.length - 1];
          if (!surface.contains(document.activeElement) ||
              document.activeElement === (event.shiftKey ? first : last)) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus();
          }
          return;
        }
        if (event.key === 'Enter' && type !== 'prompt' && !event.target.closest?.('button')) { event.preventDefault(); onConfirm(); }
      }

      confirm.addEventListener('click', onConfirm);
      cancelButtons.forEach(function (button) { button.addEventListener('click', onCancel); });
      document.addEventListener('keydown', onKeydown, true);
      root.hidden = false;
      document.body.classList.add('doke-system-dialog-open');
      active = { close: onCancel };
      window.requestAnimationFrame(function () { (type === 'prompt' ? input : confirm).focus(); });
      surface.querySelector('.doke-modal-body').scrollTop = 0;
    });
  }

  function schedule(options) {
    queue = queue.then(function () { return open(options); }, function () { return open(options); });
    return queue;
  }

  window.DokeDialog = {
    alert: function (message, options) { return schedule(Object.assign({}, options || {}, { type: 'alert', message: message })); },
    confirm: function (message, options) { return schedule(Object.assign({}, options || {}, { type: 'confirm', message: message })); },
    prompt: function (message, defaultValue, options) { return schedule(Object.assign({}, options || {}, { type: 'prompt', message: message, defaultValue: defaultValue })); },
    close: function () { if (active) active.close(); }
  };
})();
