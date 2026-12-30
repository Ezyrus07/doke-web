/* Janela padrão do chat: editar, escolher destino, ver histórico.
   Não conhece páginas nem dados: a página passa o conteúdo e recebe a resposta. */
(() => {
  if (window.DokeChatDialog) return;

  const CLOSE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
  ));

  // Resolve com o valor de collect() ao confirmar, com o id da opção escolhida, ou com null ao fechar.
  // Com submit, a janela fica aberta e ocupada até gravar; se falhar, mostra o erro sem perder o que foi preenchido.
  const open = ({ title, bodyHtml, confirmText = '', cancelText = 'Cancelar', collect = null, size = 'compact', submit = null, busyText = 'Enviando...', errorText = 'Não foi possível enviar. Tente novamente.', onMount = null }) => new Promise((resolve) => {
    document.querySelector('[data-doke-chat-dialog]')?.remove();
    const previousFocus = document.activeElement;
    const dialog = document.createElement('div');
    dialog.className = 'doke-chat-dialog doke-overlay';
    dialog.dataset.dokeChatDialog = '';
    // Anatomia do contrato de janelas (modal-visual-contract.css): largura, título, fechar e rodapé vêm de lá.
    dialog.innerHTML = `<button class="doke-chat-dialog__backdrop doke-overlay__backdrop" type="button" data-dialog-close aria-label="Fechar"></button>
      <section class="doke-chat-dialog__panel doke-overlay__surface doke-modal-surface doke-modal-surface--${size}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <header class="doke-overlay__header doke-modal-header"><h2 class="doke-overlay__title doke-modal-title">${escapeHtml(title)}</h2><button class="doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-dialog-close aria-label="Fechar">${CLOSE_ICON}</button></header>
        <div class="doke-chat-dialog__body doke-overlay__body doke-modal-body">${bodyHtml}</div>
        ${submit ? '<p class="doke-chat-dialog__error" role="alert" hidden></p>' : ''}
        ${confirmText ? `<footer class="doke-overlay__actions doke-modal-actions${cancelText ? '' : ' doke-modal-actions--single'}">${cancelText ? `<button class="doke-btn doke-btn--ghost" type="button" data-dialog-close>${escapeHtml(cancelText)}</button>` : ''}<button class="doke-btn doke-btn--primary" type="button" data-dialog-confirm>${escapeHtml(confirmText)}</button></footer>` : ''}
      </section>`;
    // Um <dialog> modal aberto fica acima de tudo: a janela precisa entrar nele.
    const modals = document.querySelectorAll('dialog:modal');
    (modals[modals.length - 1] || document.body).appendChild(dialog);

    let busy = false;
    const finish = (value) => {
      dialog.remove();
      if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus({ preventScroll: true });
      resolve(value);
    };
    const confirmValue = async () => {
      const value = collect ? collect(dialog) : true;
      if (dialog.querySelector('[data-dialog-confirm]')?.disabled) return;
      if (!submit) { finish(value); return; }
      const button = dialog.querySelector('[data-dialog-confirm]');
      if (button.disabled) return;
      const error = dialog.querySelector('.doke-chat-dialog__error');
      busy = true;
      error.hidden = true;
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      // Botão só com ícone continua com o ícone; o texto ocupado é para os botões escritos.
      const idle = button.innerHTML;
      if (!button.classList.contains('doke-icon-btn')) button.textContent = busyText;
      try {
        const result = await submit(value);
        busy = false;
        finish(result);
      } catch (failure) {
        console.warn('[DokeChatDialog]', failure);
        busy = false;
        error.textContent = typeof errorText === 'function' ? errorText(failure) : errorText;
        error.hidden = false;
        button.disabled = false;
        button.removeAttribute('aria-busy');
        button.innerHTML = idle;
      }
    };
    dialog.addEventListener('click', (event) => {
      if (busy) return;
      if (event.target.closest('[data-dialog-close]')) { finish(null); return; }
      const option = event.target.closest('[data-dialog-option]');
      if (option) { finish(option.dataset.dialogOption); return; }
      if (event.target.closest('[data-dialog-confirm]')) confirmValue();
    });
    // Campo de foto padrão (.doke-upload-card): mostra o nome do arquivo escolhido no lugar do texto do navegador.
    dialog.addEventListener('change', (event) => {
      const card = event.target.closest?.('.doke-upload-card');
      if (!card || event.target.type !== 'file') return;
      const file = event.target.files[0];
      card.classList.toggle('has-file', Boolean(file));
      card.querySelector('[data-upload-status]').textContent = file ? file.name : card.dataset.uploadIdle;
    });
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!busy) finish(null); return; }
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && collect) { event.preventDefault(); if (!busy) confirmValue(); return; }
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.target.matches('[data-dialog-enter]')) { event.preventDefault(); if (!busy) confirmValue(); return; }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(dialog.querySelectorAll('button, textarea, input, [tabindex]:not([tabindex="-1"])')).filter((node) => !node.disabled);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    (dialog.querySelector('textarea, input:not([type="file"]), [data-dialog-option]') || dialog.querySelector('[data-dialog-confirm], [data-dialog-close]'))?.focus({ preventScroll: true });
    if (onMount) onMount(dialog);
  });

  const askText = ({ title, value = '', confirmText = 'Salvar', maxLength = 2000, label = 'Mensagem' }) => open({
    title,
    confirmText,
    bodyHtml: `<textarea class="doke-chat-dialog__text" rows="4" maxlength="${Number(maxLength) || 2000}" aria-label="${escapeHtml(label)}">${escapeHtml(value)}</textarea>`,
    collect: (dialog) => dialog.querySelector('textarea')?.value || ''
  });

  // Editar mensagem, no Mensagens e nas Comunidades: o balão original em cima, o campo e o ✓ embaixo.
  // Sem submit, resolve com o texto novo; com submit, grava antes de fechar. Fechar resolve null.
  const editMessage = ({ value = '', time = '', title = 'Editar mensagem', maxLength = 2000, submit = null, errorText, onMount = null }) => open({
    title,
    submit,
    errorText,
    bodyHtml: `<div class="doke-chat-dialog__preview"><p class="doke-chat-dialog__bubble">${escapeHtml(value)}${time ? `<time>${escapeHtml(time)}</time>` : ''}</p></div>
      <form class="doke-chat-dialog__compose" novalidate>
        <textarea class="doke-chat-dialog__text" data-dialog-enter rows="1" maxlength="${Number(maxLength) || 2000}" aria-label="Mensagem">${escapeHtml(value)}</textarea>
        <button class="doke-btn doke-btn--primary doke-icon-btn" type="button" data-dialog-confirm aria-label="Salvar" disabled><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>
      </form>`,
    collect: (dialog) => dialog.querySelector('textarea').value.trim(),
    onMount: (dialog) => {
      const field = dialog.querySelector('textarea');
      const button = dialog.querySelector('[data-dialog-confirm]');
      // O ✓ só libera quando há um texto diferente e não vazio.
      field.addEventListener('input', () => { if (!button.hasAttribute('aria-busy')) button.disabled = !field.value.trim() || field.value.trim() === value.trim(); });
      dialog.querySelector('form').addEventListener('submit', (event) => event.preventDefault());
      field.setSelectionRange(field.value.length, field.value.length);
      if (onMount) onMount(dialog);
    }
  });

  const chooseOne = ({ title, options = [], emptyText = 'Nenhuma opção disponível.' }) => open({
    title,
    bodyHtml: options.length
      ? `<div class="doke-chat-dialog__list">${options.map((item) => `<button type="button" class="doke-chat-dialog__option" data-dialog-option="${escapeHtml(item.id)}"><span>${escapeHtml(item.label)}</span></button>`).join('')}</div>`
      : `<p class="doke-chat-dialog__empty">${escapeHtml(emptyText)}</p>`
  });

  // Conversa só para leitura: as mensagens ({ text, author }).
  const thread = ({ title, messages, emptyText = 'Nenhuma mensagem ainda.' }) => open({
    title,
    cancelText: 'Fechar',
    bodyHtml: `<div class="doke-chat-dialog__thread">${messages.length ? messages.map((item) => `<p class="doke-chat-dialog__bubble">${item.author ? `<strong>@${escapeHtml(item.author)}</strong> ` : ''}${escapeHtml(item.text)}</p>`).join('') : `<p class="doke-chat-dialog__empty">${escapeHtml(emptyText)}</p>`}</div>`
  });

  // Pergunta de confirmação: resolve true ao confirmar e null ao cancelar.
  const confirm = ({ title, text, confirmText = 'Confirmar', cancelText = 'Cancelar' }) => open({
    title,
    confirmText,
    cancelText,
    bodyHtml: `<p class="doke-chat-dialog__empty">${escapeHtml(text)}</p>`
  });

  // entries: [{ text, meta }]
  const showEntries = ({ title, entries = [], emptyText = 'Nada para mostrar.' }) => open({
    title,
    bodyHtml: entries.length
      ? `<div class="doke-chat-dialog__list">${entries.map((entry) => `<article class="doke-chat-dialog__entry"><p>${escapeHtml(entry.text)}</p><time>${escapeHtml(entry.meta || '')}</time></article>`).join('')}</div>`
      : `<p class="doke-chat-dialog__empty">${escapeHtml(emptyText)}</p>`
  });

  // Foto opcional junto de uma decisão sobre o serviço.
  const evidenceField = (label) => `<label class="doke-upload-card doke-chat-dialog__upload" data-upload-idle="Toque para escolher uma foto"><input type="file" accept="image/jpeg,image/png,image/webp" data-evidence-file><span>${escapeHtml(label)} (opcional)</span><small data-upload-status aria-live="polite">Toque para escolher uma foto</small></label>`;

  // Liberar o pagamento, no Mensagens e no Pedidos. Com submit, a janela só fecha depois de gravar.
  const confirmRelease = ({ amount, submit = null, errorText }) => open({
    title: 'Aprovar e liberar',
    confirmText: 'Aprovar',
    submit,
    errorText,
    bodyHtml: `<p class="doke-chat-dialog__empty">${escapeHtml(amount)} vai para o profissional. Essa ação não pode ser desfeita.</p>${evidenceField('Foto do resultado')}`,
    collect: (dialog) => ({ file: dialog.querySelector('[data-evidence-file]').files[0] || null })
  });

  window.DokeChatDialog = Object.freeze({ open, askText, chooseOne, thread, confirm, showEntries, editMessage, evidenceField, confirmRelease });
})();
