// Falhou ao carregar: uma frase e o botão que tenta de novo, no lugar do conteúdo.
(function (root) {
  'use strict';
  if (root.KontratLoadFailed) return;

  // Sem retry, tentar de novo é abrir a página outra vez.
  function show(box, message, retry = () => root.location.reload()) {
    const card = document.createElement('div');
    card.className = 'doke-error-state';
    card.setAttribute('role', 'alert');
    const text = document.createElement('p');
    text.textContent = message;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'doke-btn doke-btn--primary';
    button.textContent = 'Tentar novamente';
    button.addEventListener('click', async () => {
      button.disabled = true;
      button.textContent = 'Tentando…';
      try { await retry(); } catch (error) { console.warn('[KontratLoadFailed]', error); }
      // Quem conseguiu já trocou o cartão pelo conteúdo.
      if (!card.isConnected) return;
      button.disabled = false;
      button.textContent = 'Tentar novamente';
      button.focus({ preventScroll: true });
    });
    card.append(text, button);
    box.replaceChildren(card);
  }

  root.KontratLoadFailed = Object.freeze({ show });
})(window);
