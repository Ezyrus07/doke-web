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

  Doke.profilePresentation = Object.freeze({
    setDisplayName: setDisplayName,
    shortName: shortName
  });
})();
