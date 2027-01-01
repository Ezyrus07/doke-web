/* Falar em vez de digitar no campo de busca, com o reconhecimento do próprio navegador; sem ele, o botão
   nem aparece. O texto surge enquanto a pessoa fala. */
(() => {
  if (window.KontratVoice) return;

  const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5a2.8 2.8 0 0 0-2.8 2.8v4.2a2.8 2.8 0 1 0 5.6 0V7.8A2.8 2.8 0 0 0 12 5Z"/><path d="M7.8 11.4a4.2 4.2 0 1 0 8.4 0"/><path d="M12 17v2.2"/><path d="M9.6 19.2h4.8"/></svg>';
  let listening = null;
  // Desligar também cancela o que seria feito com a frase.
  const stop = () => { listening?.abort(); };

  // done roda quando a pessoa termina de falar e algo foi entendido.
  function button(className, input, done) {
    const speech = () => window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!speech()) return null;
    const element = document.createElement('button');
    element.type = 'button';
    element.className = className;
    element.setAttribute('aria-label', 'Buscar por voz');
    element.setAttribute('aria-pressed', 'false');
    element.setAttribute('data-voice', '');
    element.innerHTML = MIC;
    element.addEventListener('click', () => {
      if (listening) { listening.stop(); return; }
      const voice = new (speech())();
      let heard = '';
      let failed = false;
      voice.lang = 'pt-BR';
      voice.interimResults = true;
      voice.onresult = (event) => {
        heard = Array.from(event.results, (result) => result[0].transcript).join('').replace(/[.]$/, '');
        input.value = heard;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      voice.onerror = (event) => {
        failed = true;
        if (event.error === 'aborted') return;
        window.DokeToast?.error?.(event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? 'Permita o uso do microfone para buscar por voz.'
          : 'Não entendi. Tente de novo.');
      };
      voice.onend = () => {
        listening = null;
        element.setAttribute('aria-pressed', 'false');
        if (heard && !failed) done?.();
      };
      element.setAttribute('aria-pressed', 'true');
      listening = voice;
      voice.start();
    });
    return element;
  }

  window.KontratVoice = Object.freeze({ button, stop });
})();
