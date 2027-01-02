// "Letras maiores": escolha guardada neste aparelho e aplicada antes da primeira pintura.
(() => {
  const KEY = 'kontrat:text-size';
  const root = document.documentElement;

  const read = () => {
    try { return window.localStorage.getItem(KEY) === 'large'; } catch (_) { return false; }
  };

  const apply = (large) => {
    if (large) root.setAttribute('data-text-size', 'large');
    else root.removeAttribute('data-text-size');
  };

  const syncToggles = () => {
    document.querySelectorAll('[data-text-size-toggle]').forEach((toggle) => { toggle.checked = read(); });
  };

  apply(read());

  document.addEventListener('change', (event) => {
    const toggle = event.target.closest?.('[data-text-size-toggle]');
    if (!toggle) return;
    try { window.localStorage.setItem(KEY, toggle.checked ? 'large' : 'normal'); } catch (_) { /* vale só até sair */ }
    apply(toggle.checked);
  });
  document.addEventListener('DOMContentLoaded', syncToggles);
  document.addEventListener('doke:route-ready', syncToggles);
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return;
    apply(read());
    syncToggles();
  });
})();
