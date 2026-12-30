(function (root) {
  'use strict';
  const path = '/inicio.html';

  function url(id) {
    const target = new URL(path, root.location.origin);
    target.searchParams.set('publicacao', id);
    return target.href;
  }

  function identify(value) {
    const text = String(value || '').trim();
    if (!text || /\s/.test(text)) return '';
    try {
      const parsed = new URL(text, root.location.origin);
      const id = parsed.searchParams.get('publicacao');
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password ||
          parsed.pathname !== path || parsed.hash || [...parsed.searchParams].length !== 1 ||
          !/^[\w-]{1,128}$/.test(id || '')) return '';
      return id;
    } catch {
      return '';
    }
  }

  function render(container, value = container.textContent) {
    const id = identify(value);
    if (!id) return;
    const link = document.createElement('a');
    link.href = url(id);
    link.textContent = 'Abrir publicação';
    container.replaceChildren(link);
  }

  root.DokePublicationLink = Object.freeze({ url, identify, render });
})(window);
