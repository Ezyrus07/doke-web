// Transforma um erro na frase que vai para a tela. O fallback diz o que não deu certo naquela tela.
(function (root) {
  'use strict';
  if (root.KontratErrorText) return;

  const OFFLINE = /failed to fetch|load failed|networkerror|network request failed|fetch failed|network connection was lost/i;
  const SLOW = /timed? ?out|tempo esgotado/i;
  // Código, inglês ou nome de peça do sistema: quem usa o site não tem o que fazer com isso.
  const CODE = /^[A-Z0-9_:.-]+$|[A-Z]_[A-Z]|\[object/;
  const TECHNICAL = new RegExp('(?:^|[^\\wà-ú])(?:' + [
    'the|is|are|not|of|and|must|cannot|failed|error|invalid|required|missing|undefined|null|denied|violates|duplicate|expired|unexpected|request|function|aborted',
    'API|RPC|SDK|JWT|JSON|HTTP|UUID|backend|boundary|provider|payload|token|schema|ledger|runtime|renderer|mock|sandbox|staging|canary',
    'autoridade|repositório|remot[oa]s?|módulo|persistid[oa]|persistência|canônic[oa]'
  ].join('|') + ')(?![\\wà-ú])', 'i');

  root.KontratErrorText = function (error, fallback = 'Não deu certo agora. Tente de novo.') {
    const message = String(error?.message || '').trim();
    if (navigator.onLine === false || OFFLINE.test(message)) return 'Sem conexão com a internet. Confira e tente de novo.';
    if (SLOW.test(message)) return 'A internet está demorando. Tente de novo.';
    return !message || CODE.test(message) || TECHNICAL.test(message) ? fallback : message;
  };
})(window);
