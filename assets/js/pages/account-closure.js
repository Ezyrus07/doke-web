// Desativar (tem volta) e excluir (não tem) a própria conta. Quem decide é o servidor.
(() => {
  if (window.KontratAccountClosure) return;

  const PHRASE = 'excluir minha conta';
  const BLOCKERS = {
    open_orders: 'há pedido em andamento',
    held_money: 'há dinheiro retido em um pedido',
    open_dispute: 'há uma contestação aberta',
    wallet_balance: 'há saldo ou saque pendente na Carteira',
    owns_community: 'você é responsável por uma comunidade com outras pessoas'
  };
  const RETRY = 'Não foi possível concluir agora. Tente de novo em alguns minutos.';

  const client = () => window.DokeSupabase?.getClient?.() || null;
  const blockedMessage = (codes) => {
    const reasons = codes.map((code) => BLOCKERS[code]).filter(Boolean);
    return reasons.length ? `Antes, resolva isto: ${reasons.join('; ')}.` : RETRY;
  };

  const errorMessage = (error) => {
    const message = String(error?.message || '');
    if (message === 'DOKE_ACCOUNT_HAS_OPEN_ITEMS') return blockedMessage(String(error.details || '').split(','));
    if (message === 'DOKE_ACCOUNT_PASSWORD_REQUIRED') return 'Digite a senha de novo para continuar.';
    if (message === 'DOKE_ACCOUNT_CLOSURE_FORBIDDEN') return 'Esta conta não pode ser encerrada por aqui. Fale com o suporte.';
    return RETRY;
  };

  const rpc = async (name, params) => {
    const { data, error } = await client().rpc(name, params);
    if (error) throw error;
    return data;
  };

  // O Supabase confere a senha e marca a entrada recente, que o servidor exige para excluir.
  const confirmPassword = async (password) => {
    const { data } = await client().auth.getUser();
    const { error } = await client().auth.signInWithPassword({ email: data?.user?.email, password });
    if (error) throw new Error(error.status === 400 ? 'WRONG_PASSWORD' : RETRY);
  };

  // A conta já foi excluída: se a limpeza falhar, a pessoa não precisa ver erro.
  const removeFiles = async () => {
    try {
      const paths = {};
      (await rpc('list_closed_account_files')).forEach(({ bucket, path }) => (paths[bucket] ||= []).push(path));
      await Promise.all(Object.entries(paths).map(([bucket, list]) => client().storage.from(bucket).remove(list)));
    } catch (failure) {
      console.warn('Arquivos da conta excluída não foram removidos.', failure);
    }
  };

  const leave = async (title, message) => {
    await window.DokeDialog.alert(message, { title });
    await window.DokeAuth.logout({ redirect: true });
  };

  const deactivate = async () => {
    const accepted = await window.DokeDialog.confirm(
      'Seu perfil e seus anúncios saem do ar. Nada é apagado, e para voltar é só entrar de novo.',
      { title: 'Desativar conta?', confirmText: 'Desativar' }
    );
    if (!accepted) return;
    await rpc('deactivate_my_account');
    await leave('Conta desativada', 'Para voltar, é só entrar com seu e-mail e senha.');
  };

  const openDeleteDialog = () => {
    const dialog = document.createElement('dialog');
    dialog.className = 'doke-system-dialog';
    dialog.setAttribute('aria-label', 'Excluir conta');
    dialog.innerHTML = `
      <form class="doke-system-dialog__surface" novalidate>
        <header class="doke-system-dialog__header">
          <h2 class="doke-system-dialog__title">Excluir conta?</h2>
          <button class="doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-cancel aria-label="Fechar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg></button>
        </header>
        <p class="doke-system-dialog__message">Não tem volta. Seu perfil, anúncios e portfólio são apagados. Pedidos, pagamentos e mensagens ficam para a outra pessoa, como "Conta excluída".</p>
        <label class="doke-system-dialog__field doke-field"><span>Escreva: ${PHRASE}</span><input class="doke-input" name="phrase" autocomplete="off" autocapitalize="off"></label>
        <label class="doke-system-dialog__field doke-field"><span>Sua senha</span><input class="doke-input" name="password" type="password" autocomplete="current-password"></label>
        <p class="doke-system-dialog__message" role="alert" data-error hidden></p>
        <footer class="doke-system-dialog__actions">
          <button class="doke-btn doke-btn--tonal" type="button" data-cancel>Cancelar</button>
          <button class="doke-btn doke-btn--danger" type="submit" disabled>Excluir conta</button>
        </footer>
      </form>`;
    document.body.appendChild(dialog);
    const form = dialog.querySelector('form');
    const submit = form.querySelector('[type="submit"]');
    const error = form.querySelector('[data-error]');
    let busy = false;
    const ready = () => form.phrase.value.trim().toLowerCase() === PHRASE && Boolean(form.password.value);

    form.addEventListener('input', () => { submit.disabled = busy || !ready(); error.hidden = true; });
    dialog.querySelectorAll('[data-cancel]').forEach((button) => button.addEventListener('click', () => dialog.close()));
    dialog.addEventListener('close', () => dialog.remove());
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy || !ready()) return;
      busy = true;
      submit.disabled = true;
      try {
        await confirmPassword(form.password.value);
        await rpc('delete_my_account', { p_confirmation: form.phrase.value });
        // Os arquivos saem depois: se a exclusão falhar, a pessoa não fica sem eles.
        await removeFiles();
        dialog.close();
        await leave('Conta excluída', 'Sua conta foi excluída. Obrigado por ter usado a Kontrat.');
      } catch (failure) {
        error.textContent = failure.message === 'WRONG_PASSWORD' ? 'Senha incorreta.' : errorMessage(failure);
        error.hidden = false;
      } finally {
        busy = false;
        submit.disabled = !ready();
      }
    });
    dialog.showModal();
    form.phrase.focus();
  };

  const start = async (action) => {
    if (!client()) throw new Error(RETRY);
    const state = await rpc('get_account_closure_state');
    const blockers = action === 'delete' ? state.deleteBlockers : state.deactivateBlockers;
    if (blockers.length) {
      await window.DokeDialog.alert(blockedMessage(blockers), { title: 'Ainda não dá' });
      return;
    }
    if (action === 'delete') openDeleteDialog();
    else await deactivate();
  };

  let running = false;
  document.addEventListener('click', async (event) => {
    const button = event.target.closest?.('[data-account-closure]');
    if (!button || running) return;
    running = true;
    button.disabled = true;
    try {
      await start(button.dataset.accountClosure);
    } catch (failure) {
      await window.DokeDialog.alert(errorMessage(failure), { title: 'Não deu certo' });
    } finally {
      running = false;
      button.disabled = false;
    }
  });

  window.KontratAccountClosure = Object.freeze({ errorMessage, blockedMessage });
})();
