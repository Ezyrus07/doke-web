/* Menu de ações de uma mensagem: reações rápidas e lista de ações.
   Abre junto à bolha (botão direito, seta ou toque longo), nunca sai da tela e fecha com Esc,
   clique fora ou rolagem. A página define as ações e o que cada uma faz. */
(() => {
  if (window.DokeChatMenu) return;

  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
  ));
  const svg = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths}</svg>`;

  // Ícones prontos para as ações mais comuns de chat.
  const ICONS = Object.freeze({
    reply: svg('<path d="M9 7 4 12l5 5"/><path d="M4 12h9a7 7 0 0 1 7 7"/>'),
    forward: svg('<path d="m15 7 5 5-5 5"/><path d="M20 12h-9a7 7 0 0 0-7 7"/>'),
    thread: svg('<path d="M5 5h14v10H9l-4 4z"/>'),
    pin: svg('<path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/>'),
    edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
    history: svg('<path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v4h4"/><path d="M12 8v5l3 2"/>'),
    remove: svg('<path d="M5 7h14"/><path d="M9 7V5h6v2"/><path d="M7 7l1 12h8l1-12"/>'),
    copy: svg('<rect x="9" y="9" width="10" height="10" rx="2"/><path d="M5 15V7a2 2 0 0 1 2-2h8"/>'),
    profile: svg('<circle cx="12" cy="7" r="4"></circle><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"></path>'),
    search: svg('<circle cx="11" cy="11" r="6"/><path d="m20 20-4.2-4.2"/>'),
    mute: svg('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="m17 9 4 6M21 9l-4 6"/>'),
    unmute: svg('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6"/>'),
    archive: svg('<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>'),
    unread: svg('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/>'),
    like: svg('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>'),
    download: svg('<path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/>'),
    report: svg('<path d="M5 21V4"/><path d="M5 5h12l-2 4 2 4H5"/>'),
    hide: svg('<path d="M3 3l18 18"/><path d="M10.6 6.2A9.7 9.7 0 0 1 12 6c5 0 8.5 4 9.5 6a12 12 0 0 1-2.6 3.3M6.5 7.5A12.6 12.6 0 0 0 2.5 12c1 2 4.5 6 9.5 6 1.4 0 2.7-.3 3.8-.8"/>')
  });

  // options: { id, actions:[{id,label,icon}], reactions:[], describe(ctx), onAction(id, ctx), onReaction(emoji, ctx), ignoreOutside }
  const create = (options) => {
    const { id = 'chat', actions = [], reactions = [], describe = null, onAction = () => {}, onReaction = () => {}, ignoreOutside = '' } = options || {};
    document.querySelector(`[data-doke-chat-menu="${id}"]`)?.remove();

    const menu = document.createElement('div');
    menu.className = 'doke-chat-menu doke-menu-surface';
    menu.dataset.dokeChatMenu = id;
    menu.hidden = true;
    menu.setAttribute('role', 'menu');
    menu.innerHTML = `${reactions.length ? `<div class="doke-chat-menu__reactions" role="group" aria-label="Reagir rapidamente">${reactions.map((emoji) => `<button type="button" data-chat-menu-reaction="${escapeHtml(emoji)}" aria-label="Reagir com ${escapeHtml(emoji)}">${escapeHtml(emoji)}</button>`).join('')}</div>` : ''}${actions.map((action) => `<button class="doke-chat-menu__item" type="button" role="menuitem" data-chat-menu-action="${escapeHtml(action.id)}">${ICONS[action.icon || action.id] || ''}<span data-chat-menu-label>${escapeHtml(action.label)}</span></button>`).join('')}`;
    document.body.appendChild(menu);

    let context = null;
    const onKeydown = (event) => { if (event.key === 'Escape') close(); };
    const onDocumentClick = (event) => {
      if (menu.contains(event.target)) return;
      if (ignoreOutside && event.target.closest(ignoreOutside)) return;
      close();
    };

    const close = () => {
      if (menu.hidden) { context = null; return; }
      menu.hidden = true;
      context = null;
      document.removeEventListener('keydown', onKeydown);
      document.removeEventListener('click', onDocumentClick);
    };

    // anchor: elemento da bolha; point: { x, y } do clique; alignEnd: encosta na borda direita da bolha.
    const open = ({ ctx, anchor = null, point = null, alignEnd = false }) => {
      if (!ctx) return;
      const state = typeof describe === 'function' ? (describe(ctx) || {}) : {};
      const hidden = new Set(state.hidden || []);
      const labels = state.labels || {};
      menu.querySelectorAll('[data-chat-menu-action]').forEach((button) => {
        const actionId = button.dataset.chatMenuAction;
        button.hidden = hidden.has(actionId);
        const label = button.querySelector('[data-chat-menu-label]');
        const original = actions.find((action) => action.id === actionId)?.label || '';
        if (label) label.textContent = labels[actionId] || original;
      });
      const quick = menu.querySelector('.doke-chat-menu__reactions');
      if (quick) quick.hidden = !!state.noReactions;
      context = ctx;
      menu.hidden = false;
      menu.style.visibility = 'hidden';
      const rect = anchor?.getBoundingClientRect?.();
      const width = menu.offsetWidth;
      const height = menu.offsetHeight;
      const margin = 8;
      const bottomLimit = window.innerHeight - (window.innerWidth <= 760 ? 84 : margin);
      const px = point?.x ?? 0;
      const py = point?.y ?? 0;
      let left = rect ? (alignEnd ? rect.right - width : rect.left) : px;
      left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
      let top = rect ? rect.bottom + 6 : py;
      if (rect && top + height > bottomLimit) top = rect.top - height - 6;
      if (top < margin || top + height > bottomLimit) top = Math.max(margin, Math.min(py || margin, bottomLimit - height));
      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;
      menu.style.visibility = '';
      document.addEventListener('keydown', onKeydown);
      // Adia um tick para o clique que abriu o menu não fechá-lo em seguida.
      window.setTimeout(() => { if (!menu.hidden) document.addEventListener('click', onDocumentClick); }, 0);
    };

    menu.addEventListener('click', (event) => {
      const reaction = event.target.closest('[data-chat-menu-reaction]');
      const action = event.target.closest('[data-chat-menu-action]');
      const ctx = context;
      if (!ctx || (!reaction && !action)) return;
      close();
      if (reaction) onReaction(reaction.dataset.chatMenuReaction, ctx);
      else onAction(action.dataset.chatMenuAction, ctx);
    });

    // Liga os três jeitos de abrir dentro de um container de mensagens.
    // getContext(bubble) devolve o contexto da mensagem (com .key) ou null para ignorar.
    const attach = ({ root, bubbleSelector, triggerSelector, getContext, isMine = () => false, longPressMs = 450, ignore = '' }) => {
      if (!root) return () => {};
      const openFor = (bubble, event, viaTrigger) => {
        const ctx = getContext(bubble);
        if (!ctx) return;
        if (viaTrigger && !menu.hidden && context && context.key === ctx.key) { close(); return; }
        open({ ctx, anchor: bubble, point: { x: event.clientX || 0, y: event.clientY || 0 }, alignEnd: isMine(ctx, bubble) });
      };
      const onContextMenu = (event) => {
        const bubble = event.target.closest(bubbleSelector);
        // Nessas áreas vale o menu do navegador (campo de texto, link).
        if (!bubble || (ignore && event.target.closest(ignore))) return;
        event.preventDefault();
        openFor(bubble, event, false);
      };
      const onTriggerClick = (event) => {
        const trigger = event.target.closest(triggerSelector);
        if (!trigger) return;
        const bubble = trigger.closest(bubbleSelector);
        event.preventDefault();
        event.stopPropagation();
        if (bubble) openFor(bubble, event, true);
      };
      let pressTimer = null;
      const cancelPress = () => { window.clearTimeout(pressTimer); pressTimer = null; };
      const onPointerDown = (event) => {
        if (event.pointerType !== 'touch' || event.target.closest('button, a, audio, [role="slider"]') || (ignore && event.target.closest(ignore))) return;
        const bubble = event.target.closest(bubbleSelector);
        if (!bubble) return;
        const startX = event.clientX;
        const startY = event.clientY;
        const move = (moveEvent) => {
          if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) > 10) { cancelPress(); root.removeEventListener('pointermove', move); }
        };
        root.addEventListener('pointermove', move);
        cancelPress();
        pressTimer = window.setTimeout(() => {
          root.removeEventListener('pointermove', move);
          openFor(bubble, { clientX: startX, clientY: startY }, false);
        }, longPressMs);
      };
      // Só a rolagem do usuário fecha o menu: o redesenho automático da conversa também rola.
      const onUserScroll = () => close();
      root.addEventListener('contextmenu', onContextMenu);
      root.addEventListener('click', onTriggerClick, true);
      root.addEventListener('pointerdown', onPointerDown);
      ['pointerup', 'pointercancel', 'pointerleave'].forEach((name) => root.addEventListener(name, cancelPress));
      ['wheel', 'touchmove'].forEach((name) => root.addEventListener(name, onUserScroll, { passive: true }));
      return () => {
        root.removeEventListener('contextmenu', onContextMenu);
        root.removeEventListener('click', onTriggerClick, true);
        root.removeEventListener('pointerdown', onPointerDown);
        ['pointerup', 'pointercancel', 'pointerleave'].forEach((name) => root.removeEventListener(name, cancelPress));
        ['wheel', 'touchmove'].forEach((name) => root.removeEventListener(name, onUserScroll));
      };
    };

    const destroy = () => { close(); menu.remove(); };
    return Object.freeze({ open, close, attach, destroy, element: menu, isOpen: () => !menu.hidden });
  };

  // Seta que aparece no canto da bolha ao passar o mouse.
  const triggerMarkup = () => `<button class="doke-chat-menu__trigger" type="button" data-chat-menu-trigger aria-label="Opções da mensagem" aria-haspopup="menu">${svg('<path d="m7 10 5 5 5-5"/>')}</button>`;

  window.DokeChatMenu = Object.freeze({ create, triggerMarkup, icons: ICONS });
})();
