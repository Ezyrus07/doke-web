// Criação de publicação: escolher fotos ou um vídeo, enquadrar e descrever.
(function (root) {
  'use strict';
  if (root.DokePortfolioComposer) return;

  const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const videoTypes = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
  const limits = { photos: 4, photoBytes: 20 * 1024 * 1024, videoBytes: 50 * 1024 * 1024, videoSeconds: 60, side: 1600 };

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  const size = source => ({ width: source.naturalWidth || source.videoWidth || source.width, height: source.naturalHeight || source.videoHeight || source.height });

  // Girar gera outra imagem na tela; a foto escolhida continua como veio.
  function turned(source, degrees) {
    if (!degrees) return source;
    const { width, height } = size(source);
    const canvas = document.createElement('canvas');
    canvas.width = degrees % 180 ? height : width;
    canvas.height = degrees % 180 ? width : height;
    const context = canvas.getContext('2d');
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate(degrees * Math.PI / 180);
    context.drawImage(source, -width / 2, -height / 2);
    return canvas;
  }

  // Retângulo da imagem original que o enquadramento escolhido deixa visível.
  function cropArea(item) {
    const { width, height } = size(item.media);
    const ratio = Number(item.format) || width / height;
    const cropWidth = Math.min(width, height * ratio) / item.zoom;
    const cropHeight = cropWidth / ratio;
    return {
      left: (width - cropWidth) * item.x / 100, top: (height - cropHeight) * item.y / 100,
      width: cropWidth, height: cropHeight
    };
  }

  function draw(item, canvas) {
    const area = cropArea(item);
    const scale = Math.min(1, limits.side / Math.max(area.width, area.height));
    canvas.width = Math.max(1, Math.round(area.width * scale));
    canvas.height = Math.max(1, Math.round(area.height * scale));
    canvas.getContext('2d').drawImage(item.media, area.left, area.top, area.width, area.height, 0, 0, canvas.width, canvas.height);
  }

  // WebP quando o navegador sabe gravar; onde devolve outra coisa, cai para JPEG.
  async function encode(canvas) {
    const toBlob = type => new Promise(resolve => canvas.toBlob(resolve, type, 0.82));
    let blob = await toBlob('image/webp');
    if (blob?.type !== 'image/webp') {
      const context = canvas.getContext('2d');
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.globalCompositeOperation = 'source-over';
      blob = await toBlob('image/jpeg');
    }
    if (!blob) throw new Error('Não foi possível preparar a foto.');
    return new File([blob], blob.type === 'image/webp' ? 'foto.webp' : 'foto.jpg', { type: blob.type });
  }

  // Toda foto sobe enquadrada, até 1600 px e comprimida; a original só fica se já for menor.
  async function preparePhoto(item) {
    const canvas = document.createElement('canvas');
    draw(item, canvas);
    const small = await encode(canvas);
    const { width, height } = size(item.media);
    const untouched = !Number(item.format) && item.zoom === 1 && !item.turn && Math.max(width, height) <= limits.side;
    return untouched && item.file.size <= small.size ? item.file : small;
  }

  function loadPhoto(url) {
    const image = new Image();
    image.src = url;
    return image.decode().then(() => image);
  }

  // Só aceita o vídeo que este navegador consegue abrir; a capa sai do primeiro quadro.
  function loadVideo(url) {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    return new Promise((resolve, reject) => {
      video.addEventListener('loadeddata', () => { video.currentTime = Math.min(0.1, video.duration || 0); }, { once: true });
      video.addEventListener('seeked', () => video.videoWidth ? resolve(video) : reject(new Error('sem imagem')), { once: true });
      video.addEventListener('error', () => reject(new Error('formato')), { once: true });
      video.src = url;
    });
  }

  function mount(dialog, opener, { signal, canPublish, canTrim, publish }) {
    const options = { signal };
    const find = selector => dialog.querySelector(selector);
    const form = find('form');
    const input = form.elements.media;
    const description = form.elements.description;
    const { cropZoom, beforeAfter } = form.elements;
    const formats = find('[data-portfolio-format]');
    function paintFormats(format) {
      for (const button of formats.querySelectorAll('[data-format]')) {
        const pressed = button.dataset.format === format;
        button.setAttribute('aria-pressed', String(pressed));
        button.classList.toggle('doke-btn--tonal', pressed);
        button.classList.toggle('doke-btn--ghost', !pressed);
      }
    }
    const picker = find('[data-portfolio-picker]');
    const editor = find('[data-portfolio-editor]');
    const stage = find('[data-portfolio-stage]');
    const canvas = stage.querySelector('canvas');
    // Segunda tela do antes e depois, lado a lado com a primeira.
    const mate = element('canvas');
    canvas.after(mate);
    // No passo do texto, a foto aparece já no cartão que vai para o perfil.
    const preview = element('div', 'portfolio-card-preview');
    preview.inert = true;
    preview.hidden = true;
    stage.before(preview);

    function paintCard(item) {
      preview.hidden = !writing || item?.kind !== 'photo';
      stage.hidden = !preview.hidden;
      if (preview.hidden) return preview.replaceChildren();
      const shot = element('canvas');
      draw(item, shot);
      preview.replaceChildren(root.DokeProfessionalPortfolio.renderPost({ id: 'preview', description: description.value.trim(),
        photo: shot.toDataURL('image/jpeg', 0.85), photos: items, before_after: beforeAfter.checked }, { menu: false }));
    }
    const tools = find('[data-portfolio-tools]');
    const turnButton = find('[data-portfolio-turn]');
    const resetButton = find('[data-portfolio-reset]');
    const fingers = new Map();
    let pinch;
    const controls = find('[data-portfolio-controls]');
    const zoomField = find('[data-portfolio-zoom]');
    const trimField = find('[data-portfolio-trim]');
    const [trimStart, trimEnd] = trimField.querySelectorAll('input');
    let trimAllowed = false;
    canTrim?.().then(allowed => { trimAllowed = allowed; paint(); });

    function paintTrim(item) {
      trimField.hidden = writing || !trimAllowed || item?.kind !== 'video' || !Number.isFinite(item.media.duration) || item.media.duration < 2;
      if (trimField.hidden) return;
      const total = Math.floor(item.media.duration * 2) / 2;
      item.start ??= 0;
      item.end ??= total;
      for (const [input, value] of [[trimStart, item.start], [trimEnd, item.end]]) {
        input.max = total;
        input.value = value;
        input.previousElementSibling.textContent = (input === trimStart ? 'Começo: ' : 'Fim: ') + String(value).replace('.', ',') + ' s';
      }
    }

    // O vídeo mostra o momento escolhido; começo e fim nunca se cruzam.
    function trim(input) {
      const item = current();
      const value = Number(input.value);
      if (input === trimStart) item.start = Math.min(value, item.end - 1);
      else item.end = Math.max(value, item.start + 1);
      item.media.pause();
      item.media.currentTime = input === trimStart ? item.start : item.end;
      paintTrim(item);
    }
    const play = find('[data-portfolio-play]');
    const strip = find('[data-portfolio-strip]');
    const pair = find('[data-portfolio-pair]');
    const swap = find('[data-portfolio-swap]');
    const coverField = find('[data-portfolio-cover]');
    const coverInput = find('[data-portfolio-cover-input]');
    const coverPreview = find('[data-portfolio-cover-preview]');
    const coverClear = find('[data-portfolio-cover-clear]');
    const details = find('[data-portfolio-description]');
    const next = find('[data-portfolio-next]');
    const submit = find('[type="submit"]');
    // Confirmação na própria janela: aparece, e a janela fecha sozinha.
    const done = element('div', 'portfolio-done');
    done.setAttribute('role', 'status');
    done.hidden = true;
    done.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg><strong>Publicado!</strong>';
    form.append(done);
    const cancel = find('[data-portfolio-cancel]');
    const count = find('#portfolio-description-count');
    const message = find('[data-portfolio-form-status]');
    let items = [];
    let selected = 0;
    let writing = false;
    let busy = false;
    let draft;
    let drag;

    const current = () => items[selected];
    const isVideo = () => items[0]?.kind === 'video';
    const pairing = () => !writing && beforeAfter.checked && items.length === 2;
    const screenOf = () => pairing() && selected === 1 ? mate : canvas;
    const changed = item => Boolean(Number(item.format)) || item.zoom !== 1 || item.x !== 50 || item.y !== 50 || Boolean(item.turn);
    const syncReset = () => { resetButton.disabled = !current() || !changed(current()); };

    function paintStage() {
      const item = current();
      stage.querySelector('video')?.remove();
      canvas.hidden = !item || item.kind === 'video';
      mate.hidden = !pairing();
      stage.toggleAttribute('data-pair', pairing());
      canvas.toggleAttribute('data-off', pairing() && selected !== 0);
      mate.toggleAttribute('data-off', pairing() && selected !== 1);
      syncReset();
      play.hidden = writing || item?.kind !== 'video';
      play.textContent = 'Tocar vídeo';
      if (!item) return;
      if (item.kind === 'video') {
        const video = item.media;
        video.controls = writing;
        frameVideo(video, item);
        video.onplay = () => { play.textContent = 'Pausar'; };
        video.onpause = () => { play.textContent = 'Tocar vídeo'; };
        video.ontimeupdate = () => {
          if (!video.paused && item.end && (video.currentTime >= item.end || video.currentTime < item.start - 0.3)) video.currentTime = item.start;
        };
        stage.prepend(video);
      } else if (pairing()) { draw(items[0], canvas); draw(items[1], mate); }
      else draw(item, canvas);
      // Só há o que arrastar quando o formato ou o zoom cortam a imagem.
      stage.toggleAttribute('data-can-pan', !writing && (Boolean(Number(item.format)) || item.zoom > 1));
    }

    function frameVideo(video, item) {
      const ratio = Number(item.format);
      video.style.aspectRatio = ratio ? String(ratio) : '';
      video.style.objectFit = ratio ? 'cover' : 'contain';
      video.style.objectPosition = item.x + '% ' + item.y + '%';
    }

    // Capa escolhida para o vídeo; sem ela, vale o primeiro quadro.
    function paintCover() {
      const cover = isVideo() ? items[0].cover : undefined;
      coverField.hidden = writing || !isVideo();
      coverPreview.hidden = coverClear.hidden = !cover;
      if (cover) coverPreview.src = cover.url;
      else coverPreview.removeAttribute('src');
    }

    function dropCover(item) {
      if (item?.cover) URL.revokeObjectURL(item.cover.url);
      if (item) delete item.cover;
    }

    async function chooseCover(file) {
      message.textContent = '';
      const item = items[0];
      if (!file || !isVideo()) return;
      if (!imageTypes.has(file.type) || file.size > limits.photoBytes) { message.textContent = 'A capa é uma foto JPG, PNG ou WebP de até 20 MB.'; return; }
      const url = URL.createObjectURL(file);
      let media;
      try {
        media = await loadPhoto(url);
      } catch {
        URL.revokeObjectURL(url);
        message.textContent = 'Não foi possível abrir a foto.';
        return;
      }
      if (signal.aborted || items[0] !== item) { URL.revokeObjectURL(url); return; }
      dropCover(item);
      item.cover = { file, url, media };
      paintCover();
    }

    function thumbnail(item, index) {
      const box = element('div', 'portfolio-thumb');
      const choose = element('button', 'portfolio-thumb__open');
      choose.type = 'button';
      choose.setAttribute('aria-pressed', String(index === selected));
      choose.setAttribute('aria-label', (item.kind === 'video' ? 'Vídeo' : 'Foto ' + (index + 1)));
      const picture = element('canvas');
      const { width, height } = size(item.media);
      const side = Math.min(width, height);
      picture.width = picture.height = 112;
      picture.getContext('2d').drawImage(item.media, (width - side) / 2, (height - side) / 2, side, side, 0, 0, 112, 112);
      choose.append(picture);
      if (beforeAfter.checked && items.length === 2) choose.append(element('span', 'portfolio-thumb__label', index ? 'Depois' : 'Antes'));
      choose.addEventListener('click', () => { selected = index; paint(); });
      const remove = element('button', 'portfolio-thumb__remove', '×');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remover ' + (item.kind === 'video' ? 'vídeo' : 'foto ' + (index + 1)));
      remove.addEventListener('click', () => {
        URL.revokeObjectURL(item.url);
        dropCover(item);
        items.splice(index, 1);
        selected = Math.max(0, Math.min(selected, items.length - 1));
        paint();
      });
      box.append(choose, remove);
      return box;
    }

    function paint() {
      const item = current();
      if (items.length !== 2 || isVideo()) beforeAfter.checked = false;
      form.dataset.portfolioStep = writing ? 'description' : 'media';
      picker.hidden = Boolean(items.length) || writing;
      editor.hidden = !items.length;
      controls.hidden = strip.hidden = writing;
      pair.hidden = writing || isVideo() || items.length !== 2;
      swap.hidden = !beforeAfter.checked;
      zoomField.hidden = isVideo();
      paintTrim(item);
      tools.hidden = writing || !items.length;
      turnButton.hidden = isVideo();
      done.hidden = true;
      details.hidden = submit.hidden = !writing;
      paintCard(item);
      next.hidden = writing;
      next.disabled = !items.length;
      cancel.hidden = !writing;
      if (item) {
        paintFormats(item.format);
        cropZoom.value = String(item.zoom);
      }
      // Mudar o valor por código não redesenha o seletor padrão; reaplicar atualiza o texto.
      const nodes = items.map(thumbnail);
      if (items.length && !isVideo() && items.length < limits.photos) {
        const add = element('button', 'portfolio-thumb portfolio-thumb--add', '+');
        add.type = 'button';
        add.setAttribute('aria-label', 'Adicionar mais fotos');
        add.addEventListener('click', () => input.click());
        nodes.push(add);
      }
      strip.replaceChildren(...nodes);
      paintCover();
      paintStage();
    }

    async function addFiles(files) {
      message.textContent = '';
      const list = Array.from(files);
      const videos = list.filter(file => videoTypes.has(file.type));
      if (videos.length && (list.length > 1 || items.length)) {
        message.textContent = 'O vídeo vai sozinho: um por publicação, sem fotos.';
        return;
      }
      if (!videos.length && isVideo()) {
        message.textContent = 'Remova o vídeo para escolher fotos.';
        return;
      }
      for (const file of list) {
        const video = videoTypes.has(file.type);
        if (!video && !imageTypes.has(file.type)) { message.textContent = 'Use fotos JPG, PNG ou WebP, ou vídeo MP4, MOV ou WebM.'; continue; }
        if (file.size > (video ? limits.videoBytes : limits.photoBytes)) { message.textContent = video ? 'O vídeo passa de 50 MB.' : 'Cada foto pode ter até 20 MB.'; continue; }
        if (!video && items.length >= limits.photos) { message.textContent = 'São no máximo 4 fotos.'; break; }
        const url = URL.createObjectURL(file);
        let media;
        try {
          media = await (video ? loadVideo(url) : loadPhoto(url));
        } catch {
          URL.revokeObjectURL(url);
          message.textContent = video ? 'Este aparelho não consegue abrir o vídeo. Tente em MP4.' : 'Não foi possível abrir uma das fotos.';
          continue;
        }
        if (video && media.duration > limits.videoSeconds && media.duration !== Infinity) {
          URL.revokeObjectURL(url);
          message.textContent = 'O vídeo pode ter até 60 segundos.';
          continue;
        }
        if (signal.aborted || !dialog.open) { URL.revokeObjectURL(url); return; }
        items.push({ file, url, media, original: media, kind: video ? 'video' : 'photo', format: 'original', zoom: 1, x: 50, y: 50, turn: 0 });
        selected = items.length - 1;
      }
      paint();
    }

    function move(x, y) {
      const item = current();
      item.x = Math.max(0, Math.min(100, x));
      item.y = Math.max(0, Math.min(100, y));
      if (item.kind === 'video') frameVideo(item.media, item);
      else draw(item, screenOf());
      syncReset();
    }

    function zoomTo(value) {
      const item = current();
      item.zoom = Math.max(1, Math.min(3, Math.round(value * 20) / 20));
      cropZoom.value = String(item.zoom);
      paintStage();
    }

    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };

    function reset() {
      items.forEach(item => { URL.revokeObjectURL(item.url); dropCover(item); });
      items = [];
      selected = 0;
      writing = false;
      draft = undefined;
      form.reset();
      message.textContent = '';
      count.textContent = '0 / ' + description.maxLength;
      paint();
    }

    async function leave() {
      if (busy) return;
      if (items.length || description.value.trim()) {
        const discard = await root.DokeDialog.confirm('As fotos e o texto escolhidos serão perdidos.', {
          title: 'Descartar publicação?', confirmText: 'Descartar', danger: true
        });
        if (!discard) return;
      }
      dialog.close();
    }

    // O mesmo formulário serve para um serviço e para um produto; só os textos mudam.
    const title = find('.doke-system-dialog__title');
    const pickerText = find('[data-portfolio-picker] span');
    const label = description.closest('label').querySelector('span');
    const usual = [title.textContent, pickerText.textContent, label.textContent, description.placeholder];
    function open(product) {
      if (!canPublish() || dialog.open) return;
      [title.textContent, pickerText.textContent, label.textContent, description.placeholder] = product
        ? ['Publicar sobre ' + product.name, 'Arraste fotos ou um vídeo do produto aqui', 'Legenda', 'Conte o que mostrar deste produto.']
        : usual;
      const left = root.scrollX;
      const top = root.scrollY;
      // Para a rolagem suave antes de o foco entrar na janela.
      root.scrollTo({ left, top, behavior: 'instant' });
      reset();
      dialog.showModal();
      if (root.scrollX !== left || root.scrollY !== top) root.scrollTo({ left, top, behavior: 'instant' });
    }
    opener.addEventListener('click', () => open(), options);
    find('[data-portfolio-choose]').addEventListener('click', () => input.click(), options);
    input.addEventListener('change', () => { addFiles(input.files).then(() => { input.value = ''; }); }, options);
    find('[data-portfolio-cover-choose]').addEventListener('click', () => coverInput.click(), options);
    coverInput.addEventListener('change', () => { chooseCover(coverInput.files[0]).then(() => { coverInput.value = ''; }); }, options);
    coverClear.addEventListener('click', () => { dropCover(items[0]); paintCover(); }, options);
    form.addEventListener('dragover', event => event.preventDefault(), options);
    form.addEventListener('drop', event => {
      event.preventDefault();
      if (!writing && !busy) addFiles(event.dataTransfer.files);
    }, options);
    for (const input of [trimStart, trimEnd]) input.addEventListener('input', () => trim(input), options);
    formats.addEventListener('click', event => {
      const format = event.target.closest('[data-format]')?.dataset.format;
      if (!format) return;
      current().format = format;
      paintFormats(format);
      paintStage();
    }, options);
    turnButton.addEventListener('click', () => {
      const item = current();
      item.turn = (item.turn + 90) % 360;
      item.media = turned(item.original, item.turn);
      item.x = item.y = 50;
      paint();
    }, options);
    resetButton.addEventListener('click', () => {
      Object.assign(current(), { media: current().original, format: 'original', zoom: 1, x: 50, y: 50, turn: 0 });
      paint();
    }, options);
    cropZoom.addEventListener('input', () => { current().zoom = Number(cropZoom.value); paintStage(); }, options);
    beforeAfter.addEventListener('change', paint, options);
    swap.addEventListener('click', () => { items.reverse(); selected = 1 - selected; paint(); }, options);
    stage.addEventListener('pointerdown', event => {
      if (!writing && event.button === 0 && current() && !isVideo() && !event.target.closest('button')) {
        if (pairing() && (event.target === canvas || event.target === mate) && event.target !== screenOf()) {
          selected = event.target === mate ? 1 : 0;
          paint();
        }
        fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (fingers.size === 2) { drag = undefined; pinch = { from: spread() || 1, zoom: current().zoom }; return; }
      }
      if (!stage.hasAttribute('data-can-pan') || event.button !== 0 || event.target.closest('button')) return;
      const bounds = event.target.getBoundingClientRect();
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: current().x, startY: current().y, bounds };
      stage.setPointerCapture(event.pointerId);
    }, options);
    for (const type of ['pointerup', 'pointercancel']) {
      stage.addEventListener(type, event => { fingers.delete(event.pointerId); if (fingers.size < 2) pinch = undefined; }, options);
    }
    stage.addEventListener('pointermove', event => {
      if (fingers.has(event.pointerId)) fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch) { if (fingers.size === 2) zoomTo(pinch.zoom * spread() / pinch.from); return; }
      if (drag?.id !== event.pointerId) return;
      // Arrastar a imagem para um lado mostra o que está do outro.
      move(drag.startX - (event.clientX - drag.x) / drag.bounds.width * 100,
        drag.startY - (event.clientY - drag.y) / drag.bounds.height * 100);
    }, options);
    stage.addEventListener('lostpointercapture', () => { drag = undefined; }, options);
    stage.addEventListener('keydown', event => {
      const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[event.key];
      if (!step || !stage.hasAttribute('data-can-pan')) return;
      event.preventDefault();
      move(current().x + step[0], current().y + step[1]);
    }, options);
    next.addEventListener('click', () => {
      if (!items.length) return;
      root.DokeLiteSelect?.closeMenu();
      writing = true;
      selected = 0;
      message.textContent = '';
      paint();
      description.focus();
    }, options);
    description.addEventListener('input', () => {
      count.textContent = description.value.length + ' / ' + description.maxLength;
      const text = preview.querySelector('.profile-portfolio-post__text');
      if (text) text.textContent = description.value.trim();
    }, options);
    play.addEventListener('click', () => {
      const video = current().media;
      if (video.paused) video.play().catch(() => { message.textContent = 'Não foi possível tocar o vídeo.'; });
      else video.pause();
    }, options);
    cancel.addEventListener('click', () => {
      writing = false;
      message.textContent = '';
      paint();
    }, options);
    find('[data-portfolio-close]').addEventListener('click', leave, options);
    dialog.addEventListener('cancel', event => { event.preventDefault(); leave(); }, options);
    dialog.addEventListener('close', () => { root.DokeLiteSelect?.closeMenu(); reset(); opener.focus({ preventScroll: true }); }, options);
    signal.addEventListener('abort', () => items.forEach(item => { URL.revokeObjectURL(item.url); dropCover(item); }), { once: true });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy || !canPublish() || !writing || !items.length) return;
      const text = description.value.trim();
      if (!text || text.length > 500) {
        message.textContent = 'Escreva uma descrição de até 500 caracteres.';
        description.focus();
        return;
      }
      // A mesma escolha reaproveita o envio; qualquer mudança começa outro.
      const signature = JSON.stringify([beforeAfter.checked, items.map(item => [item.file.name, item.file.size, item.format, item.zoom, item.x, item.y, item.turn, item.start, item.end, item.cover?.file.name, item.cover?.file.size])]);
      busy = submit.disabled = cancel.disabled = description.disabled = true;
      message.textContent = isVideo() ? 'O vídeo pode levar um pouco mais.' : '';
      submit.setAttribute('aria-busy', 'true');
      submit.textContent = 'Publicando…';
      try {
        if (draft?.signature !== signature) {
          const [first] = items;
          draft = { id: crypto.randomUUID(), signature };
          if (first.kind === 'video') {
            const poster = document.createElement('canvas');
            let file;
            if (first.cover) {
              // A capa sai no mesmo formato do vídeo, cortada pelo meio.
              const { width, height } = size(first.media);
              file = await preparePhoto({ ...first.cover, format: Number(first.format) || width / height, zoom: 1, x: 50, y: 50 });
            } else {
              draw(first, poster);
              file = await encode(poster);
            }
            Object.assign(draft, { file, video: first.file, videoFrame: [first.format, Math.round(first.x), Math.round(first.y),
              // Sem corte, nada novo é gravado.
              ...(first.end && (first.start > 0 || first.end < Math.floor(first.media.duration * 2) / 2) ? [first.start + '-' + first.end] : [])].join('/') });
          } else {
            const [file, ...extras] = await Promise.all(items.map(preparePhoto));
            Object.assign(draft, { file, extras, beforeAfter: beforeAfter.checked });
          }
        }
        draft.description = text;
        await publish(draft);
        message.textContent = '';
        done.hidden = false;
        form.dataset.portfolioStep = 'done';
        await new Promise(resolve => setTimeout(resolve, 1500));
        dialog.close();
      } catch {
        message.textContent = 'Não foi possível publicar. Confira sua conexão e tente novamente.';
      } finally {
        busy = submit.disabled = cancel.disabled = description.disabled = false;
        submit.removeAttribute('aria-busy');
        submit.textContent = 'Publicar';
      }
    }, options);
    paint();
    return { open };
  }

  // A mesma redução de foto, para quem só precisa enviar uma (certificados).
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      return await preparePhoto({ media: await loadPhoto(url), file, format: 0, zoom: 1, x: 50, y: 50 });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  root.DokePortfolioComposer = Object.freeze({ mount, shrink });
})(window);
