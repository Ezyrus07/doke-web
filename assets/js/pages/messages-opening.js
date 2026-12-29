(() => {
  if (window.DokeMessagesOpening) return;

  let opening = null;
  const guard = () => {
    const access = window.Doke?.services?.accountAccess;
    if (!access?.guardPage) throw new Error('Não foi possível confirmar seu acesso. Recarregue a página e tente de novo.');
    return access.guardPage({
      name: 'messages-account-access',
      source: 'mensagens.html',
      next: window.location.pathname + window.location.search
    });
  };

  window.DokeMessagesOpening = Object.freeze({
    guard,
    take(root) {
      const task = opening?.root === root ? opening.task : null;
      opening = null;
      return task;
    }
  });

  // A troca interna só inicia a leitura depois de montar a tela de destino.
  if (!document.currentScript?.defer || !/\/mensagens\.html$/i.test(window.location.pathname)) return;
  const root = document.querySelector('[data-messages-page]');
  if (!root) return;

  const task = Promise.resolve().then(guard).then((result) => {
    const user = window.Doke?.session?.getCurrentUser?.();
    if (!result?.allowed || !root.isConnected || !user?.id || result.user?.id !== user.id) return { result };
    const service = window.Doke?.services?.messages;
    if (!service?.listConversations) return { result };
    const read = service.listConversations({ currentUser: true, fresh: true });
    read.catch(() => {});
    return { result, scope: String(user.id) + ':' + (user.role || 'guest'), read };
  });
  task.catch(() => {});
  opening = { root, task };
})();
