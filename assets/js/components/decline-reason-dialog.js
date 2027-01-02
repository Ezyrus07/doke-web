/* Textos do pedido de justificativa; a janela é a do sistema (DokeDialog). */
(function () {
  'use strict';

  // Motivos prontos: a pessoa toca em um e confirma. Escrever só em "Outro motivo". Explicar é opcional:
  // vale igual para serviço, produto e aluguel.
  var SKIP = 'Prefiro não explicar';
  var KINDS = {
    decline: { title: 'Recusar pedido', message: 'O cliente vai ver o motivo.', choices: ['Não tenho agenda', 'Não atendo essa região', 'Não faço esse serviço'], confirmText: 'Recusar' },
    reject: { title: 'Recusar proposta', message: 'O profissional vai ver o motivo.', choices: ['O valor está alto', 'O prazo não serve', 'Mudei de ideia'], confirmText: 'Recusar' },
    cancel: { title: 'Cancelar pedido', message: 'Nada foi cobrado. O profissional vai ver o motivo.', choices: ['Não preciso mais', 'Contratei outra pessoa', 'Demorou para responder'], confirmText: 'Cancelar pedido' },
    rentalDecline: { title: 'Recusar pedido', message: 'Quem pediu vai ver o motivo.', choices: ['Item indisponível nessas datas', 'Item com defeito', 'Não consigo entregar'], confirmText: 'Recusar' },
    rentalRequestCancel: { title: 'Cancelar pedido', message: 'O dono é avisado.', choices: ['Não preciso mais', 'Aluguei em outro lugar', 'Demorou para responder'], confirmText: 'Cancelar pedido' },
    rentalCancelRenter: { title: 'Cancelar aluguel', message: 'O dono é avisado.', choices: ['Não preciso mais', 'Não vou conseguir nessas datas', 'Aluguei em outro lugar'], confirmText: 'Cancelar aluguel' },
    rentalCancelOwner: { title: 'Cancelar aluguel', message: 'Quem alugou é avisado.', choices: ['Item com defeito', 'Item indisponível', 'Tive um imprevisto'], confirmText: 'Cancelar aluguel' },
    productCancelBuyer: { title: 'Cancelar pedido', message: 'Quem vende é avisado.', choices: ['Não quero mais', 'Comprei em outro lugar', 'Demorou para responder'], confirmText: 'Cancelar pedido' },
    productCancelSeller: { title: 'Cancelar pedido', message: 'O cliente é avisado.', choices: ['Sem estoque', 'Não consigo entregar', 'Tive um imprevisto'], confirmText: 'Cancelar pedido' }
  };

  function request(options) {
    var kind = KINDS[options && options.kind] || KINDS.decline;
    return window.DokeDialog.prompt(options && options.message || kind.message, '', {
      title: kind.title,
      label: 'Conte o motivo',
      choices: kind.choices.concat(SKIP),
      otherChoice: 'Outro motivo',
      confirmText: kind.confirmText,
      cancelText: 'Voltar',
      maxLength: 280,
      required: true,
      danger: true
    });
  }

  window.DokeDeclineReasonDialog = Object.freeze({ request: request, SKIP: SKIP });
})();
