(function (root) {
  'use strict';

  // No próprio perfil profissional: quanto falta e só o próximo passo. Completo, some.
  const STEPS = [
    ['photo', 'Adicionar foto', 'avatar'],
    ['about', 'Contar o que você faz', ''],
    ['category', 'Escolher categoria', ''],
    ['city', 'Informar cidade', ''],
    ['ads', 'Criar anúncio', 'anunciar-servico.html'],
    ['cover', 'Adicionar capa', 'cover']
  ];

  function render(box, data) {
    if (!box) return;
    const missing = STEPS.filter(([key]) => !data[key]);
    box.hidden = !missing.length;
    if (!missing.length) return box.replaceChildren();
    const percent = Math.floor(100 * (STEPS.length - missing.length) / STEPS.length);
    const [, label, target] = missing[0];

    const bar = document.createElement('div');
    bar.className = 'doke-guided-progress';
    bar.innerHTML = '<div class="doke-guided-progress__meta"><span data-guided-count></span></div><progress max="100" aria-label="Perfil completo"></progress>';
    bar.querySelector('[data-guided-count]').textContent = 'Perfil ' + percent + '% completo';
    bar.querySelector('progress').value = percent;

    // Foto, capa e textos usam a edição que já existe no perfil; anúncio tem página própria.
    const page = target.endsWith('.html');
    const action = document.createElement(page ? 'a' : 'button');
    action.className = 'doke-btn doke-btn--secondary';
    action.textContent = label;
    if (page) action.href = target;
    else {
      action.type = 'button';
      action.setAttribute('data-professional-edit-action', '');
      if (target) action.setAttribute('data-professional-edit-focus', target);
    }
    box.replaceChildren(bar, action);
  }

  root.KontratProfileCompletion = { render };
})(window);
