/* A estrela e a linha "Não sabe o nome?" levam à página da Kontrat IA, com o que já estava escrito na
   busca. No Início, em Resultados e na Loja. */
(() => {
  if (window.KontratSearchGuide) return;

  function open(trigger) {
    const shop = document.body.dataset.page === 'produtos';
    const form = trigger?.closest('form') || document.querySelector('form[data-shell-search], form[data-store-form]');
    const typed = form?.querySelector('input')?.value.trim() || '';
    // O texto vai pelo armazenamento da aba, não pelo endereço, que fica em registros.
    try { window.sessionStorage.setItem('kontrat.ai.text', typed); } catch { /* sem armazenamento, a página abre vazia */ }
    document.dispatchEvent(new CustomEvent('doke:home-search-close'));
    const rent = new URLSearchParams(window.location.search).get('ver') === 'aluguel';
    const address = shop ? `ia.html?loja=${rent ? 'aluguel' : '1'}` : 'ia.html';
    if (window.DokeNavigate) window.DokeNavigate(address); else window.location.assign(address);
  }

  document.addEventListener('click', (event) => {
    const target = event.target.closest?.('[data-search-guide-open]');
    if (!target) return;
    event.preventDefault();
    open(target);
  });

  window.KontratSearchGuide = Object.freeze({ open });
})();
