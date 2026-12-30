// CPF, pedido uma vez, antes de comprar, alugar ou aprovar um serviço. Quem exige é o banco; aqui só se pergunta.
(function (root) {
  'use strict';
  if (root.KontratCpf) return;

  const ERRORS = {
    DOKE_CPF_INVALID: 'Esse CPF não confere. Veja os números e tente de novo.',
    DOKE_CPF_IN_USE: 'Esse CPF já está em outra conta. Se for o seu, fale com o suporte.'
  };

  // true segue em frente; false é quem desistiu.
  async function ensure() {
    const api = root.DokeSupabase?.getClient?.();
    if (!api?.rpc || !root.DokeDialog) return true;
    const state = await api.rpc('my_cpf');
    if (state.error || state.data?.needed !== true) return true;
    let message = 'Pedimos uma vez só. Ninguém mais vê o seu CPF.';
    let typed = '';
    for (;;) {
      typed = await root.DokeDialog.prompt(message, typed, { title: 'Informe seu CPF', label: 'CPF', placeholder: '000.000.000-00',
        confirmText: 'Continuar', cancelText: 'Voltar', required: true, maxLength: 14, inputMode: 'numeric', rows: 1 });
      if (typed === null) return false;
      const { error } = await api.rpc('save_cpf', { p_cpf: typed });
      if (!error) return true;
      message = ERRORS[String(error.message).match(/DOKE_[A-Z_]+/)?.[0]] || 'Não foi possível salvar. Tente de novo.';
    }
  }

  root.KontratCpf = Object.freeze({ ensure });
})(window);
