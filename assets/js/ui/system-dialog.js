(function () {
  'use strict';
  var queue = Promise.resolve();
  var active = null;

  // Com o teclado do celular aberto, as janelas se centralizam no espaço que sobrou acima dele.
  var view = window.visualViewport;
  function syncVisibleArea() {
    var style = document.documentElement.style;
    var typing = view.scale < 1.05 && window.innerHeight - view.height > 120;
    if (!typing) {
      style.removeProperty('--doke-dialog-height');
      style.removeProperty('--doke-dialog-top');
      return;
    }
    style.setProperty('--doke-dialog-height', Math.round(view.height) + 'px');
    style.setProperty('--doke-dialog-top', Math.round(view.offsetTop) + 'px');
  }
  if (view) {
    view.addEventListener('resize', syncVisibleArea, { passive: true });
    view.addEventListener('scroll', syncVisibleArea, { passive: true });
  }

  function ensureRoot() {
    var existing = document.querySelector('[data-doke-system-dialog]');
    if (existing) return existing;
    var root = document.createElement('div');
    root.className = 'doke-system-dialog';
    root.hidden = true;
    root.dataset.dokeSystemDialog = '';
    root.innerHTML = [
      '<div class="doke-system-dialog__backdrop doke-overlay__backdrop" data-doke-dialog-cancel aria-hidden="true"></div>',
      '<section class="doke-system-dialog__surface" role="dialog" aria-modal="true" aria-labelledby="doke-system-dialog-title" aria-describedby="doke-system-dialog-message" tabindex="-1">',
      '<header class="doke-system-dialog__header"><h2 class="doke-system-dialog__title" id="doke-system-dialog-title" data-doke-dialog-title></h2><button class="doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-doke-dialog-cancel aria-label="Fechar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg></button></header>',
      '<p class="doke-system-dialog__message" id="doke-system-dialog-message" data-doke-dialog-message></p><div class="doke-system-dialog__options" role="group" aria-labelledby="doke-system-dialog-title" data-doke-dialog-options hidden></div><label class="doke-system-dialog__field" data-doke-dialog-field hidden><span data-doke-dialog-label>Resposta</span><textarea class="doke-system-dialog__input" data-doke-dialog-input rows="3"></textarea></label>',
      '<footer class="doke-system-dialog__actions"><button class="doke-btn doke-btn--tonal" type="button" data-doke-dialog-cancel data-doke-dialog-dismiss>Cancelar</button><button class="doke-btn doke-btn--primary" type="button" data-doke-dialog-confirm>Confirmar</button></footer>',
      '</section>'
    ].join('');
    document.body.appendChild(root);
    return root;
  }

  function open(options) {
    return new Promise(function (resolve) {
      var root = ensureRoot();
      // Um <dialog> modal aberto fica acima de tudo: a confirmação precisa entrar nele.
      var modals = document.querySelectorAll('dialog:modal');
      (modals[modals.length - 1] || document.body).appendChild(root);
      var surface = root.querySelector('.doke-system-dialog__surface');
      var backdrop = root.querySelector('.doke-system-dialog__backdrop');
      var title = root.querySelector('[data-doke-dialog-title]');
      var message = root.querySelector('[data-doke-dialog-message]');
      var field = root.querySelector('[data-doke-dialog-field]');
      var label = root.querySelector('[data-doke-dialog-label]');
      var optionList = root.querySelector('[data-doke-dialog-options]');
      var input = root.querySelector('[data-doke-dialog-input]');
      var dismiss = root.querySelector('[data-doke-dialog-dismiss]');
      var confirm = root.querySelector('[data-doke-dialog-confirm]');
      var cancelButtons = Array.prototype.slice.call(root.querySelectorAll('[data-doke-dialog-cancel]'));
      var previousFocus = document.activeElement;
      var type = options.type || 'alert';
      var settled = false;
      var choices = type === 'prompt' && Array.isArray(options.choices) ? options.choices : [];
      var chosen = '';

      title.textContent = options.title || (type === 'confirm' ? 'Confirmar ação' : type === 'prompt' ? 'Preencha a informação' : 'Aviso');
      message.textContent = String(options.message || '');
      field.hidden = type !== 'prompt' || choices.length > 0;
      optionList.hidden = !choices.length;
      optionList.replaceChildren.apply(optionList, choices.concat(choices.length ? [options.otherChoice || 'Outro'] : []).map(function (text, index) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'doke-btn doke-btn--tonal';
        button.textContent = text;
        button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', function () {
          chosen = index < choices.length ? text : '';
          Array.from(optionList.children).forEach(function (item) { item.setAttribute('aria-pressed', String(item === button)); });
          field.hidden = index < choices.length;
          syncConfirm();
          if (!field.hidden) input.focus();
        });
        return button;
      }));
      label.textContent = options.label || 'Resposta';
      input.value = options.defaultValue == null ? '' : String(options.defaultValue);
      input.placeholder = options.placeholder || '';
      input.maxLength = Number(options.maxLength || 1000);
      confirm.textContent = options.confirmText || (type === 'alert' ? 'Entendi' : 'Confirmar');
      confirm.classList.toggle('doke-btn--danger', Boolean(options.danger));
      confirm.classList.toggle('doke-btn--primary', !options.danger);
      dismiss.textContent = options.cancelText || 'Cancelar';
      dismiss.hidden = type === 'alert';
      // Campo obrigatório: o botão só libera com algo escrito.
      function syncConfirm() { confirm.disabled = type === 'prompt' && Boolean(options.required) && !answer().trim(); }
      function answer() { return chosen || (field.hidden ? '' : input.value); }
      syncConfirm();

      function finish(value) {
        if (settled) return;
        settled = true;
        root.hidden = true;
        document.body.classList.remove('doke-system-dialog-open');
        document.removeEventListener('keydown', onKeydown, true);
        confirm.removeEventListener('click', onConfirm);
        input.removeEventListener('input', syncConfirm);
        cancelButtons.forEach(function (button) { button.removeEventListener('click', onCancel); });
        active = null;
        if (previousFocus && previousFocus.focus) previousFocus.focus({ preventScroll: true });
        resolve(value);
      }
      function onConfirm() { finish(type === 'prompt' ? answer() : true); }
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
      input.addEventListener('input', syncConfirm);
      cancelButtons.forEach(function (button) { button.addEventListener('click', onCancel); });
      document.addEventListener('keydown', onKeydown, true);
      root.hidden = false;
      document.body.classList.add('doke-system-dialog-open');
      active = { close: onCancel };
      window.requestAnimationFrame(function () { (choices.length ? optionList.firstChild : type === 'prompt' ? input : confirm).focus(); });
      surface.scrollTop = 0;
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
