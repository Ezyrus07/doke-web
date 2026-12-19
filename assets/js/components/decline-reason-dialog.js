/* Textos do pedido de justificativa; a janela é a do sistema (DokeDialog). */
(function () {
  'use strict';

  var KINDS = {
    decline: { title: 'Recusar pedido', message: 'Diga por que não vai atender este pedido.', placeholder: 'Ex.: não consigo atender nesse prazo.', confirmText: 'Recusar' },
    reject: { title: 'Recusar proposta', message: 'Diga por que a proposta não será aprovada.', placeholder: 'Ex.: o valor ficou acima do que posso pagar.', confirmText: 'Recusar' },
    cancel: { title: 'Cancelar pedido', message: 'Diga por que o pedido será encerrado. Nenhum valor foi cobrado.', placeholder: 'Ex.: não vou mais precisar do serviço.', confirmText: 'Cancelar pedido' }
  };

  function request(options) {
    var kind = KINDS[options && options.kind] || KINDS.decline;
    return window.DokeDialog.prompt(kind.message, '', {
      title: kind.title,
      label: 'Motivo',
      placeholder: kind.placeholder,
      confirmText: kind.confirmText,
      cancelText: 'Voltar',
      maxLength: 280,
      required: true,
      danger: true
    });
  }

  window.DokeDeclineReasonDialog = Object.freeze({ request: request });
})();
