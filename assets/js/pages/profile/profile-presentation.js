(function () {
  'use strict';

  var Doke = window.Doke || (window.Doke = {});

  function clean(value) {
    return String(value == null ? '' : value).trim();
  }

  function setDisplayName(selector, value, fallback) {
    var node = document.querySelector(selector);
    var name = clean(value) || clean(fallback);
    if (!node) return name;

    node.textContent = name;
    if (name) {
      node.setAttribute('title', name);
      node.setAttribute('aria-label', name);
    } else {
      node.removeAttribute('title');
      node.removeAttribute('aria-label');
    }
    return name;
  }

  // Nome embaixo do @: até 28 letras, em palavras inteiras e sem terminar em "de" ou "da".
  function shortName(value, limit) {
    var max = limit || 28;
    var name = clean(value);
    if (name.length <= max) return name;
    var words = name.split(/\s+/);
    var kept = [];
    while (words.length && kept.concat(words[0]).join(' ').length <= max) kept.push(words.shift());
    while (kept.length > 1 && /^(d[aeo]s?|e)$/i.test(kept[kept.length - 1])) kept.pop();
    return kept.length ? kept.join(' ') : name.slice(0, max - 1) + '…';
  }

  // Área em que a pessoa atua, com o mesmo desenho das categorias; sem desenho, fica só o nome.
  // Todo anunciante é verificado, então a área diz mais que um selo de verificação.
  function showCategory(fields, services) {
    var node = document.querySelector('[data-profile-category]');
    if (!node) return;
    var main = clean(fields && fields.mainCategory);
    if (!main || /^outr/i.test(main)) main = clean(fields && fields.otherCategory) || main;
    var name = main || clean(((services || [])[0] || {}).category);
    node.textContent = '';
    node.hidden = !name;
    if (!name) return;
    var drawing = document.createElement('img');
    drawing.alt = '';
    drawing.addEventListener('error', function () { drawing.remove(); }, { once: true });
    drawing.src = 'assets/images/categorias/' + name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() + '.webp';
    node.append(drawing, name);
  }

  Doke.profilePresentation = Object.freeze({
    showCategory: showCategory,
    setDisplayName: setDisplayName,
    shortName: shortName
  });
})();
