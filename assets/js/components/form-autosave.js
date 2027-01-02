/**
 * Salvamento automático de formulários: o que a pessoa digita volta se a página
 * atualizar. Vale para o pedido de orçamento e a edição de perfil. Guarda só
 * neste navegador, por conta, e nunca arquivos ou senhas.
 */
(function () {
  'use strict';

  var root = window;
  if (root.DokeFormAutosave) return;

  var FORMS = '[data-budget-form], [data-professional-profile-editor-form], [data-settings-profile-form], [data-product-form]';
  var PREFIX = 'kontrat.autosave.v1:';
  var TTL = 7 * 24 * 60 * 60 * 1000;
  var restored = new WeakSet();
  var timer = 0;

  function key(form) {
    var user = root.Doke?.session?.getCurrentUser?.()?.id || 'visitante';
    var kind = form.matches('[data-budget-form]') ? 'orcamento' : form.matches('[data-settings-profile-form]') ? 'configuracoes' : form.matches('[data-product-form]') ? 'produto' : 'perfil';
    var query = new URLSearchParams(root.location.search);
    var service = kind === 'orcamento'
      ? query.get('serviceId') || query.get('id') || form.closest('[data-budget-page]')?.dataset.budgetService || ''
      : kind === 'produto' ? query.get('produto') || '' : '';
    return PREFIX + user + ':' + kind + ':' + service;
  }

  function fields(form) {
    var seen = {};
    return Array.from(form.querySelectorAll('input, textarea, select')).filter(function (field) {
      return !/^(file|password|submit|button)$/.test(field.type) && !field.readOnly && field.dataset.autosave !== 'off';
    }).map(function (field) {
      var name = field.name || field.dataset.professionalEditorField || field.dataset.profileField
        || Array.from(field.attributes).map(function (a) { return a.name; }).filter(function (a) { return a.indexOf('data-') === 0; })[0]
        || field.type;
      seen[name] = (seen[name] || 0) + 1;
      return { id: name + '#' + seen[name], field: field };
    });
  }

  function isToggle(field) {
    return field.type === 'checkbox' || field.type === 'radio';
  }

  function read(form) {
    try {
      var record = JSON.parse(root.localStorage.getItem(key(form)) || 'null');
      return record && Date.now() - record.at < TTL ? record.values : null;
    } catch (_) { return null; }
  }

  function write(form) {
    var values = {};
    fields(form).forEach(function (item) {
      values[item.id] = isToggle(item.field) ? item.field.checked : item.field.value;
    });
    try { root.localStorage.setItem(key(form), JSON.stringify({ at: Date.now(), values: values })); } catch (_) {}
  }

  function clear(form) {
    if (!form) return;
    root.clearTimeout(timer);
    try { root.localStorage.removeItem(key(form)); } catch (_) {}
    form.querySelector('[data-autosave-notice]')?.remove();
  }

  function set(field, value) {
    // Escolhas em botões guardam o valor num campo escondido: clica no botão.
    if (field.type === 'hidden') {
      var button = Array.from(field.parentElement?.querySelectorAll('[data-choice-value]') || [])
        .find(function (item) { return item.dataset.choiceValue === value; });
      if (button) return button.click();
    }
    if (isToggle(field)) field.checked = Boolean(value);
    else field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function notice(form, previous) {
    if (form.querySelector('[data-autosave-notice]')) return;
    var box = document.createElement('p');
    box.className = 'doke-system-dialog__message';
    box.dataset.autosaveNotice = '';
    box.setAttribute('role', 'status');
    box.textContent = 'Recuperamos o que você ainda não tinha enviado. ';
    var discard = document.createElement('button');
    discard.type = 'button';
    discard.className = 'doke-btn doke-btn--ghost doke-btn--sm';
    discard.textContent = 'Descartar';
    discard.addEventListener('click', function () {
      previous.forEach(function (item) { set(item.field, item.value); });
      clear(form);
    });
    box.appendChild(discard);
    // Em janelas com etapas o aviso vai dentro da área que rola; solto no formulário ele desmonta a grade.
    var content = form.querySelector('.doke-guided-modal-content');
    var header = form.querySelector('.doke-system-dialog__header');
    if (content) content.prepend(box);
    else if (header) header.after(box);
    else form.prepend(box);
  }

  function restore(form) {
    var values = read(form);
    if (!values) return;
    var previous = [];
    fields(form).forEach(function (item) {
      if (!(item.id in values)) return;
      var current = isToggle(item.field) ? item.field.checked : item.field.value;
      if (current === values[item.id]) return;
      previous.push({ field: item.field, value: current });
      set(item.field, values[item.id]);
    });
    if (previous.length) notice(form, previous);
    else clear(form);
  }

  function visible(form) {
    return form.getClientRects().length > 0;
  }

  // Espera a tela terminar de preencher os campos antes de devolver o rascunho.
  var settle = 0;
  function scan() {
    if (settle) return;
    settle = root.setTimeout(function () {
      settle = 0;
      document.querySelectorAll(FORMS).forEach(function (form) {
        if (!visible(form)) return restored.delete(form);
        if (restored.has(form)) return;
        restored.add(form);
        restore(form);
      });
    }, 900);
  }

  // Só o que a pessoa faz é guardado; o preenchimento pelo site não conta.
  function onEdit(event) {
    if (!event.isTrusted) return;
    var form = event.target.closest?.(FORMS);
    if (!form || form.dataset.submitState === 'submitted') return;
    root.clearTimeout(timer);
    timer = root.setTimeout(function () { write(form); }, 300);
  }
  ['input', 'change', 'click'].forEach(function (name) { document.addEventListener(name, onEdit, true); });
  root.addEventListener('pagehide', function () {
    document.querySelectorAll(FORMS).forEach(function (form) {
      if (visible(form) && read(form)) write(form);
    });
  });

  new MutationObserver(scan).observe(document.documentElement, {
    subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'hidden']
  });
  scan();

  root.DokeFormAutosave = Object.freeze({ clear: clear });
})();
