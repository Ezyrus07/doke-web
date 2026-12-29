/* Atualiza sozinha a lista que mostra pedidos quando chega um aviso sobre eles, ou quando a pessoa volta
   para a página. Sem isto era preciso recarregar para ver que o outro lado respondeu. */
(function (root) {
  'use strict';
  if (root.KontratLiveReload) return;
  const watching = new Map();
  const seen = new Set();
  let hiddenAt = 0;

  // Recarregar troca o conteúdo: com algo já escrito num campo, fica como está.
  const typing = (element) => [...element.querySelectorAll('input:not([type="file"]), textarea')].some((field) => field.value !== field.defaultValue);

  function refresh(prefix) {
    watching.forEach((entry, element) => {
      if (!element.isConnected) { watching.delete(element); return; }
      if (prefix && !entry.prefix.test(prefix)) return;
      root.clearTimeout(entry.timer);
      entry.timer = root.setTimeout(() => { if (!typing(element)) Promise.resolve(entry.reload()).catch((error) => console.warn('[KontratLiveReload]', error)); }, 300);
    });
  }
  // Cada aviso conta uma vez; a lista do banco repete os antigos.
  const fresh = (item) => {
    if (!item?.id || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  };
  let listed = false;
  root.document.addEventListener('doke:notification-created', (event) => {
    const item = event.detail?.notification;
    if (fresh(item)) refresh(String(item.type || ''));
  });
  root.document.addEventListener('doke:notifications-synced', (event) => {
    const added = (event.detail?.items || []).filter(fresh);
    // A primeira lista é o que já existia quando a página abriu.
    if (listed) added.forEach((item) => refresh(String(item.type || '')));
    listed = true;
  });
  root.document.addEventListener('visibilitychange', () => {
    if (root.document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 3000) refresh('');
  });

  root.KontratLiveReload = Object.freeze({ watch: (element, prefix, reload) => { if (element) watching.set(element, { prefix, reload }); } });
})(window);
