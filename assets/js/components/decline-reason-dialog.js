/* Textos do pedido de justificativa; a janela é a do sistema (DokeDialog). */
(function () {
  'use strict';

  // Motivos prontos: a pessoa toca em um e confirma. Escrever só em "Outro motivo".
  var KINDS = {
    decline: { title: 'Recusar pedido', message: 'O cliente vai ver o motivo.', choices: ['Não tenho agenda', 'Não atendo essa região', 'Não faço esse serviço'], confirmText: 'Recusar' },
    reject: { title: 'Recusar proposta', message: 'O profissional vai ver o motivo.', choices: ['O valor está alto', 'O prazo não serve', 'Mudei de ideia'], confirmText: 'Recusar' },
    cancel: { title: 'Cancelar pedido', message: 'Nada foi cobrado. O profissional vai ver o motivo.', choices: ['Não preciso mais', 'Contratei outra pessoa', 'Demorou para responder'], confirmText: 'Cancelar pedido' }
  };

  function request(options) {
    var kind = KINDS[options && options.kind] || KINDS.decline;
    return window.DokeDialog.prompt(kind.message, '', {
      title: kind.title,
      label: 'Conte o motivo',
      choices: kind.choices,
      otherChoice: 'Outro motivo',
      confirmText: kind.confirmText,
      cancelText: 'Voltar',
      maxLength: 280,
      required: true,
      danger: true
    });
  }

  window.DokeDeclineReasonDialog = Object.freeze({ request: request });
})();
