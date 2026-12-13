/* Player de áudio de mensagem: tocar/pausar, barra que avança e aceita pular, tempo que corre,
   velocidade e continuidade quando a conversa é redesenhada. A página guarda os dados e a velocidade. */
(() => {
  if (window.DokeChatAudio) return;

  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
  ));
  const SPEEDS = ['1x', '1.5x', '2x'];
  // Ícones desenhados: os caracteres de tocar e pausar viram emoji no iPhone.
  const icon = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"></path></svg>`;
  const PLAY_ICON = icon('M8 5v14l11-7z');
  const PAUSE_ICON = icon('M7 5h4v14H7zM13 5h4v14h-4z');

  // hasSource: o arquivo existe (anexo salvo); ready: já há link para tocar.
  const markup = ({ key = '', hasSource = false, ready = false, url = '', seconds = 0, durationLabel = '00:00', speed = '1x' }) => `
    <div class="message-bubble__audio"${ready ? ' data-audio-ready' : ''} data-audio-key="${escapeHtml(key)}" data-audio-seconds="${Number(seconds) || 0}">
      ${hasSource ? `<audio preload="none" data-audio-element src="${escapeHtml(url)}"></audio>` : ''}
      ${hasSource ? `<button class="message-bubble__audio-play" type="button" data-audio-play aria-label="Ouvir áudio"${ready ? '' : ' disabled'}>${PLAY_ICON}</button>` : `<span class="message-bubble__audio-play">${PLAY_ICON}</span>`}
      <span class="message-bubble__audio-track" data-audio-track role="slider" tabindex="0" aria-label="Posição do áudio" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></span>
      <span class="message-bubble__audio-meta"><span data-audio-time data-audio-total="${escapeHtml(durationLabel)}">${escapeHtml(durationLabel)}</span></span>
      <button class="message-bubble__audio-speed doke-btn doke-btn--ghost doke-btn--sm" type="button" data-audio-speed>${escapeHtml(speed)}</button>
    </div>`;

  const formatClock = (seconds) => {
    const whole = Math.max(0, Math.floor(seconds || 0));
    return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
  };

  const bind = (box, { onError = () => {} } = {}) => {
    const audio = box?.querySelector('[data-audio-element]');
    const button = box?.querySelector('[data-audio-play]');
    if (!audio || !button || box.dataset.audioBound) return;
    box.dataset.audioBound = '1';
    const timeLabel = box.querySelector('[data-audio-time]');
    const track = box.querySelector('[data-audio-track]');
    const sync = () => {
      button.innerHTML = audio.paused ? PLAY_ICON : PAUSE_ICON;
      button.setAttribute('aria-label', audio.paused ? 'Ouvir áudio' : 'Pausar áudio');
    };
    // Gravações do navegador chegam sem duração no arquivo (Infinity): usa a duração informada no envio.
    const totalSeconds = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Number(box.dataset.audioSeconds) || 0);
    const paint = () => {
      const total = totalSeconds();
      const percent = total ? Math.min(100, (audio.currentTime / total) * 100) : 0;
      box.style.setProperty('--audio-progress', `${percent}%`);
      track?.setAttribute('aria-valuenow', String(Math.round(percent)));
      // Tocando ou pausado no meio: mostra o tempo que passou; parado no início: a duração total.
      if (timeLabel) timeLabel.textContent = audio.currentTime > 0.05 ? formatClock(audio.currentTime) : (timeLabel.dataset.audioTotal || formatClock(total));
    };
    audio.addEventListener('play', sync);
    audio.addEventListener('pause', sync);
    audio.addEventListener('ended', () => { audio.currentTime = 0; paint(); sync(); });
    audio.addEventListener('timeupdate', paint);
    audio.addEventListener('loadedmetadata', paint);
    audio.addEventListener('error', () => { if (audio.isConnected) onError(audio); });
    const seekTo = (clientX) => {
      const total = totalSeconds();
      if (!track || !total || !audio.getAttribute('src')) return;
      const rect = track.getBoundingClientRect();
      audio.currentTime = Math.min(1, Math.max(0, (clientX - rect.left) / (rect.width || 1))) * total;
      paint();
    };
    track?.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!audio.getAttribute('src')) return;
      track.setPointerCapture?.(event.pointerId);
      seekTo(event.clientX);
      const move = (moveEvent) => seekTo(moveEvent.clientX);
      const end = () => { track.removeEventListener('pointermove', move); track.removeEventListener('pointerup', end); track.removeEventListener('pointercancel', end); };
      track.addEventListener('pointermove', move);
      track.addEventListener('pointerup', end);
      track.addEventListener('pointercancel', end);
    });
    track?.addEventListener('keydown', (event) => {
      const step = event.key === 'ArrowRight' ? 5 : event.key === 'ArrowLeft' ? -5 : 0;
      if (!step) return;
      event.preventDefault();
      audio.currentTime = Math.min(totalSeconds(), Math.max(0, audio.currentTime + step));
      paint();
    });
  };

  const toggle = (button, { onError = () => {}, onBlocked = () => {} } = {}) => {
    const box = button.closest('.message-bubble__audio');
    const audio = box?.querySelector('[data-audio-element]');
    if (!audio || !audio.getAttribute('src')) return;
    document.querySelectorAll('[data-audio-element]').forEach((other) => { if (other !== audio && !other.paused) other.pause(); });
    bind(box, { onError });
    audio.playbackRate = parseFloat(box.querySelector('[data-audio-speed]')?.textContent) || 1;
    // AbortError acontece quando a conversa é redesenhada ou o link renova no meio do play(): não é falha do áudio.
    if (audio.paused) audio.play().catch((error) => { if (error?.name === 'AbortError' || !audio.isConnected) return; onBlocked(error); });
    else audio.pause();
  };

  // Troca 1x → 1.5x → 2x, aplica ao áudio e devolve o novo valor para a página guardar.
  const cycleSpeed = (speedButton) => {
    const next = SPEEDS[(SPEEDS.indexOf(speedButton.textContent.trim()) + 1) % SPEEDS.length] || SPEEDS[0];
    speedButton.textContent = next;
    const audio = speedButton.closest('.message-bubble__audio')?.querySelector('[data-audio-element]');
    if (audio) audio.playbackRate = parseFloat(next) || 1;
    return next;
  };

  // Antes de redesenhar a conversa: guarda o áudio que está tocando. Depois: retoma de onde estava.
  const captureState = (root) => {
    const audio = Array.from(root?.querySelectorAll('[data-audio-element]') || []).find((item) => !item.paused);
    const key = audio?.closest('[data-audio-key]')?.dataset.audioKey;
    return audio && key !== undefined ? { key, time: audio.currentTime, rate: audio.playbackRate } : null;
  };

  const restoreState = (root, state, { onError = () => {} } = {}) => {
    if (!state || !root) return;
    const box = Array.from(root.querySelectorAll('[data-audio-key]')).find((item) => item.dataset.audioKey === String(state.key));
    const audio = box?.querySelector('[data-audio-element]');
    if (!box || !audio || !audio.getAttribute('src')) return;
    bind(box, { onError });
    audio.playbackRate = state.rate || 1;
    audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = state.time; } catch (error) { /* sem posição */ } }, { once: true });
    audio.play().catch(() => {});
  };

  window.DokeChatAudio = Object.freeze({ markup, bind, toggle, cycleSpeed, captureState, restoreState, formatClock });
})();
