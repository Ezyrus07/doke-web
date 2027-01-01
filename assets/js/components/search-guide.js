/* A estrela e a linha "Não sabe o nome?" ligam a Kontrat IA no próprio campo de busca (borda roxa). Nada
   muda de página até a pessoa escrever e enviar; aí o texto vai para ia.html. No Início, em Resultados e
   na Loja. */
(() => {
  if (window.KontratSearchGuide) return;

  let on = null;

  function stars(pressed) {
    on.form.querySelectorAll('[data-search-guide-open]').forEach((star) => star.setAttribute('aria-pressed', String(pressed)));
  }

  function close() {
    if (!on) return;
    stars(false);
    on.form.classList.remove('is-ai');
    document.body.classList.remove('kontrat-ai-writing');
    on.input.placeholder = on.placeholder;
    if (on.maxlength) on.input.setAttribute('maxlength', on.maxlength); else on.input.removeAttribute('maxlength');
    on = null;
  }

  function open(trigger) {
    const form = trigger?.closest('form, [data-searchbox]') || document.querySelector('[data-searchbox], form[data-shell-search], form[data-store-form]');
    const input = form?.querySelector('input');
    if (!input) return;
    // Tocar na estrela do campo de novo desliga.
    if (on?.form === form) { if (trigger.closest('form, [data-searchbox]')) close(); input.focus(); return; }
    close();
    on = { form, input, placeholder: input.placeholder, maxlength: input.getAttribute('maxlength') };
    form.classList.add('is-ai');
    document.body.classList.add('kontrat-ai-writing');
    stars(true);
    // No celular o campo é estreito, com os botões dentro: o exemplo vira uma pergunta curta.
    input.placeholder = window.matchMedia('(max-width: 760px)').matches ? 'O que precisa?'
      : form.matches('[data-store-form]') ? 'Preciso de uma furadeira...' : 'Meu chuveiro quebrou...';
    input.maxLength = 500;
    input.focus();
  }

  function send() {
    const typed = on.input.value.trim();
    if (!typed) { on.input.focus(); return; }
    const shop = on.form.matches('[data-store-form]');
    // O texto vai pelo armazenamento da aba, não pelo endereço, que fica em registros.
    try { window.sessionStorage.setItem('kontrat.ai.text', typed); } catch { /* sem armazenamento, a página abre vazia */ }
    on.input.value = '';
    on.input.blur();
    close();
    document.dispatchEvent(new CustomEvent('doke:home-search-close'));
    window.KontratSearchPanel?.close();
    const rent = new URLSearchParams(window.location.search).get('ver') === 'aluguel';
    const address = shop ? `ia.html?loja=${rent ? 'aluguel' : '1'}` : 'ia.html';
    if (window.DokeNavigate) window.DokeNavigate(address); else window.location.assign(address);
  }

  const stop = (event) => { event.preventDefault(); event.stopPropagation(); };
  const mine = (event) => Boolean(on && on.form.contains(event.target));

  // Na captura da janela: com a IA ligada, o campo não sugere, não filtra a lista nem faz a busca comum.
  window.addEventListener('input', (event) => { if (mine(event)) event.stopPropagation(); }, true);
  window.addEventListener('submit', (event) => { if (mine(event)) { stop(event); send(); } }, true);
  window.addEventListener('keydown', (event) => {
    if (!mine(event)) return;
    if (event.key === 'Escape') { close(); return; }
    if (event.key === 'Enter' && event.target === on.input && !event.isComposing) { stop(event); send(); }
    else event.stopPropagation();
  }, true);
  window.addEventListener('click', (event) => {
    // A lupa do Início vira type="button" com a página aberta: vale o nome dela também.
    if (mine(event) && event.target.closest('button[type="submit"], .home-search-hero__button')) { stop(event); send(); }
  }, true);

  document.addEventListener('click', (event) => {
    const target = event.target.closest?.('[data-search-guide-open]');
    if (target) { event.preventDefault(); open(target); return; }
    // Saindo da busca, a IA desliga.
    if (event.target.closest?.('[data-search-panel-close], .store-find__back')) close();
  });
  document.addEventListener('doke:route-ready', close);
  window.addEventListener('popstate', close);

  window.KontratSearchGuide = Object.freeze({ open, close });
})();
