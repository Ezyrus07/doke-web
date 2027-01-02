/* Botão + da caixa de escrever (Mensagens e Comunidade): no celular as ferramentas ficam atrás dele.
   Um ouvinte só no documento, então vale também para a página trocada por navegação interna. */
(() => {
  if (window.DokeComposerTools) return;
  window.DokeComposerTools = true;

  const set = (extra, open) => {
    extra.toggleAttribute('data-open', open);
    extra.parentElement.querySelector('[data-composer-more]')?.setAttribute('aria-expanded', String(open));
  };
  const closeAll = (except) => document.querySelectorAll('[data-composer-extra][data-open]').forEach((extra) => {
    if (extra !== except) set(extra, false);
  });

  document.addEventListener('pointerdown', (event) => closeAll(event.target.closest?.('.doke-chat-composer__tools')?.querySelector('[data-composer-extra]')));
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeAll(); });
  document.addEventListener('click', (event) => {
    const more = event.target.closest?.('[data-composer-more]');
    if (more) {
      const extra = more.parentElement.querySelector('[data-composer-extra]');
      set(extra, !extra.hasAttribute('data-open'));
      return;
    }
    const extra = event.target.closest?.('[data-composer-extra]');
    // Depois do toque na ferramenta, para o seletor de arquivo abrir antes de o menu sumir.
    if (extra) window.setTimeout(() => set(extra, false), 0);
  });
})();
