(function (root) {
  'use strict';

  const bindings = new WeakMap();
  const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function menuItem(label, action, danger) {
    const button = element('button', 'doke-dropdown__item' + (danger ? ' profile-portfolio-post__danger' : ''), label);
    button.type = 'button';
    button.dataset.portfolioAction = action;
    return button;
  }

  function renderMenu() {
    const menu = element('details', 'doke-dropdown profile-portfolio-post__menu');
    const trigger = element('summary', 'doke-dropdown__trigger', '⋯');
    trigger.setAttribute('aria-label', 'Opções da publicação');
    const items = element('div', 'doke-dropdown__menu');
    items.append(menuItem('Editar texto', 'edit'), menuItem('Apagar', 'delete', true));
    menu.append(trigger, items);
    return menu;
  }

  // Esqueleto no lugar da foto até ela chegar inteira, em vez de aparecer em faixas.
  function showWhenLoaded(image, url, className) {
    const placeholder = element('span', 'doke-skeleton-line ' + className);
    placeholder.setAttribute('aria-hidden', 'true');
    image.style.opacity = '0';
    const done = () => { image.style.opacity = ''; placeholder.remove(); };
    image.addEventListener('load', done);
    image.addEventListener('error', done);
    image.after(placeholder);
    image.src = url;
  }

  function renderPost(post, { menu = true } = {}) {
    const card = element('article', 'profile-portfolio-post');
    card.dataset.portfolioId = post.id;
    const cover = element('button', 'profile-portfolio-post__cover');
    cover.type = 'button';
    cover.setAttribute('aria-label', 'Abrir publicação: ' + post.description);
    cover.setAttribute('aria-haspopup', 'dialog');
    if (post.photo) {
      const image = element('img');
      image.alt = 'Foto do trabalho publicado';
      image.loading = 'lazy';
      cover.append(image);
      showWhenLoaded(image, post.photo, 'profile-portfolio-post__loading');
    }
    if (post.photos?.length > 1) {
      cover.append(element('span', 'profile-portfolio-post__badge',
        post.before_after ? 'Antes e depois' : post.photos.length + ' fotos'));
    }
    cover.addEventListener('click', () => root.DokePublicationModal.open(post, { ownerId: post.professional_id, trigger: cover }));
    const info = element('div', 'profile-portfolio-post__info');
    info.append(element('p', 'profile-portfolio-post__text', post.description));
    if (post.published_at) {
      const date = element('time', 'profile-portfolio-post__date',
        new Date(post.published_at).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' }));
      date.dateTime = post.published_at;
      info.append(date);
    }
    card.append(cover, info);
    if (menu) card.append(renderMenu());
    return card;
  }

  function renderSkeleton() {
    const card = element('article', 'profile-portfolio-post profile-portfolio-post--loading');
    card.setAttribute('aria-hidden', 'true');
    const info = element('div', 'profile-portfolio-post__info');
    info.append(element('span', 'doke-skeleton-line'), element('span', 'doke-skeleton-line'), element('span', 'doke-skeleton-line'));
    card.append(element('span', 'doke-skeleton-line profile-portfolio-post__cover'), info);
    return card;
  }

  function setProfile(ownerId, { canPublish = false } = {}) {
    const section = document.getElementById('profile-posts');
    const list = section?.querySelector('[data-portfolio-list]');
    if (!list || !ownerId) return;
    const prior = bindings.get(section);
    if (prior?.ownerId === ownerId) {
      prior.setPermission(canPublish);
      return;
    }
    prior?.dispose();
    const repository = root.DokeProfessionalPortfolioRepository;
    const status = section.querySelector('[data-portfolio-status]');
    const empty = section.querySelector('[data-profile-empty-state]');
    const retry = section.querySelector('[data-portfolio-retry]');
    const opener = section.querySelector('[data-portfolio-open]');
    const dialog = document.querySelector('[data-portfolio-dialog]');
    const controller = new AbortController();
    const options = { signal: controller.signal };
    let version = 0;
    let busy = false;
    let draft;
    let current = [];

    async function manage(action, post) {
      const dialogs = root.DokeDialog;
      if (action === 'edit') {
        const text = await dialogs.prompt('', post.description, {
          title: 'Editar texto', label: 'Descrição do trabalho', maxLength: 500, required: true, confirmText: 'Salvar'
        });
        const description = String(text || '').trim();
        if (!description || description === post.description) return;
        await repository.update(ownerId, post.id, description);
      } else {
        const confirmed = await dialogs.confirm('A foto sai do seu perfil e não dá para desfazer.', {
          title: 'Apagar publicação?', confirmText: 'Apagar', danger: true
        });
        if (!confirmed) return;
        await repository.remove(ownerId, post.id);
      }
      await refresh();
      if (!status.textContent) status.textContent = action === 'edit' ? 'Texto atualizado.' : 'Publicação apagada.';
    }

    function setPermission(allowed) {
      canPublish = allowed;
      if (opener) opener.disabled = !allowed;
      section.toggleAttribute('data-portfolio-owner', allowed);
    }

    async function refresh() {
      const request = ++version;
      retry.hidden = true;
      empty.hidden = true;
      status.textContent = '';
      list.setAttribute('aria-busy', 'true');
      if (!list.querySelector('[data-portfolio-id]')) list.replaceChildren(renderSkeleton(), renderSkeleton(), renderSkeleton());
      try {
        const posts = await repository.list(ownerId);
        if (request !== version || !section.isConnected) return;
        list.replaceChildren(...posts.map(post => renderPost(post)));
        current = posts;
        empty.hidden = posts.length !== 0;
        list.removeAttribute('aria-busy');
      } catch {
        if (request !== version || !section.isConnected) return;
        list.removeAttribute('aria-busy');
        list.querySelectorAll('.profile-portfolio-post--loading').forEach(card => card.remove());
        status.textContent = 'Não foi possível carregar as publicações.';
        retry.hidden = false;
      }
    }

    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      refresh();
    });
    bindings.set(section, {
      ownerId, setPermission,
      dispose() {
        version++;
        controller.abort();
        observer.disconnect();
      }
    });
    list.replaceChildren(renderSkeleton(), renderSkeleton(), renderSkeleton());
    empty.hidden = true;
    setPermission(canPublish);
    list.addEventListener('click', event => {
      const button = event.target.closest('[data-portfolio-action]');
      if (!button || !canPublish) return;
      const card = button.closest('[data-portfolio-id]');
      const post = current.find(item => item.id === card.dataset.portfolioId);
      button.closest('details').open = false;
      if (post) manage(button.dataset.portfolioAction, post).catch(() => {
        status.textContent = 'Não foi possível salvar a mudança. Tente novamente.';
      });
    }, options);
    document.addEventListener('click', event => {
      list.querySelectorAll('details[open]').forEach(menu => { if (!menu.contains(event.target)) menu.open = false; });
    }, options);
    observer.observe(section);
    retry.addEventListener('click', refresh, options);
    if (!dialog || !opener) return;

    const form = dialog.querySelector('form');
    const photo = form.elements.photo;
    const descriptionField = form.elements.description;
    const preview = form.querySelector('[data-portfolio-preview]');
    const previewImage = preview?.querySelector('img');
    const canvas = preview?.querySelector('canvas');
    const crop = preview?.querySelector('[data-portfolio-crop]');
    const { cropFormat, cropZoom, cropX, cropY } = form.elements;
    const picker = form.querySelector('[data-portfolio-picker]');
    const choose = form.querySelector('[data-portfolio-choose]');
    const pickerLabel = form.querySelector('[data-portfolio-picker-label]');
    const descriptionStep = form.querySelector('[data-portfolio-description]');
    const next = form.querySelector('[data-portfolio-next]');
    const count = form.querySelector('#portfolio-description-count');
    const message = form.querySelector('[data-portfolio-form-status]');
    const submit = form.querySelector('[type="submit"]');
    const cancel = form.querySelector('[data-portfolio-cancel]');
    let previewUrl;
    let writing = false;
    let pan;
    let panScale;

    function showStep(describing) {
      writing = describing;
      form.dataset.portfolioStep = describing ? 'description' : 'photo';
      picker.hidden = describing;
      next.hidden = describing;
      descriptionStep.hidden = !describing;
      submit.hidden = !describing;
      cancel.textContent = describing ? 'Voltar' : 'Cancelar';
      message.textContent = '';
    }

    function validPhoto(file) {
      return file && imageTypes.has(file.type) && file.size > 0 && file.size <= 5 * 1024 * 1024;
    }

    function drawCrop() {
      const width = previewImage.naturalWidth;
      const height = previewImage.naturalHeight;
      if (!width || !height) return;
      const ratio = Number(cropFormat.value) || width / height;
      const cropWidth = Math.min(width, height * ratio) / Number(cropZoom.value);
      const cropHeight = cropWidth / ratio;
      const availableX = Math.max(0, width - cropWidth);
      const availableY = Math.max(0, height - cropHeight);
      panScale = {
        x: availableX > 0.01 ? cropWidth * 100 / availableX : 0,
        y: availableY > 0.01 ? cropHeight * 100 / availableY : 0
      };
      canvas.toggleAttribute('data-can-pan', !writing && Boolean(panScale.x || panScale.y));
      const left = (width - cropWidth) * Number(cropX.value) / 100;
      const top = (height - cropHeight) * Number(cropY.value) / 100;
      const scale = Math.min(1, 1600 / Math.max(cropWidth, cropHeight));
      canvas.width = Math.max(1, Math.round(cropWidth * scale));
      canvas.height = Math.max(1, Math.round(cropHeight * scale));
      canvas.getContext('2d').drawImage(previewImage, left, top, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
    }

    // WebP quando o navegador sabe gravar; o Safari devolve PNG, então cai para JPEG.
    async function encode(source, name) {
      const toBlob = type => new Promise(resolve => source.toBlob(resolve, type, 0.82));
      let blob = await toBlob('image/webp');
      if (blob?.type !== 'image/webp') {
        const context = source.getContext('2d');
        context.globalCompositeOperation = 'destination-over';
        context.fillStyle = '#fff';
        context.fillRect(0, 0, source.width, source.height);
        context.globalCompositeOperation = 'source-over';
        blob = await toBlob('image/jpeg');
      }
      if (!blob || blob.size > 5 * 1024 * 1024) throw new Error('Não foi possível preparar a foto.');
      return new File([blob], name + (blob.type === 'image/webp' ? '.webp' : '.jpg'), { type: blob.type });
    }

    // Toda foto sobe reduzida (até 1600 px) e comprimida; a original só fica se já for menor.
    async function adjustedFile(file) {
      if (!canvas) return file;
      const untouched = cropFormat.value === 'original' && Number(cropZoom.value) === 1
        && Math.max(previewImage.naturalWidth, previewImage.naturalHeight) <= 1600;
      const small = await encode(canvas, 'foto');
      return untouched && file.size <= small.size ? file : small;
    }

    async function compressed(file) {
      const bitmap = await root.createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const target = document.createElement('canvas');
      target.width = Math.max(1, Math.round(bitmap.width * scale));
      target.height = Math.max(1, Math.round(bitmap.height * scale));
      target.getContext('2d').drawImage(bitmap, 0, 0, target.width, target.height);
      bitmap.close();
      const small = await encode(target, 'foto');
      return scale === 1 && file.size <= small.size ? file : small;
    }

    async function updatePreview() {
      if (!previewImage) return;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const file = photo.files[0];
      previewUrl = validPhoto(file) ? URL.createObjectURL(file) : undefined;
      const loadingUrl = previewUrl;
      preview.hidden = true;
      next.disabled = true;
      cropFormat.value = 'original';
      cropZoom.value = '1';
      cropX.value = cropY.value = '50';
      pickerLabel.hidden = Boolean(previewUrl);
      choose.textContent = previewUrl ? 'Trocar foto' : 'Selecionar foto';
      if (!loadingUrl) {
        previewImage.removeAttribute('src');
        return;
      }
      previewImage.src = loadingUrl;
      try {
        await previewImage.decode();
        if (options.signal.aborted || previewUrl !== loadingUrl) return;
        drawCrop();
        preview.hidden = false;
        next.disabled = false;
      } catch {
        if (previewUrl === loadingUrl) message.textContent = 'Não foi possível abrir a foto. Escolha outra imagem.';
      }
    }

    function updateCount() {
      if (count) count.textContent = descriptionField.value.length + ' / ' + descriptionField.maxLength;
    }

    options.signal.addEventListener('abort', () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    }, { once: true });
    form.querySelector('[data-portfolio-more]').addEventListener('click', () => form.elements.extraPhotos.click(), options);
    // “Antes e depois” só existe com exatamente duas fotos.
    form.elements.extraPhotos.addEventListener('change', () => {
      const total = form.elements.extraPhotos.files.length;
      const single = total === 1;
      form.querySelector('[data-portfolio-more-count]').textContent = total ? total + (single ? ' foto a mais' : ' fotos a mais') : 'Opcional, até 3';
      form.querySelector('[data-portfolio-before-after]').hidden = !single;
      if (!single) form.elements.beforeAfter.checked = false;
    }, options);
    function onPhotoChange() {
      updatePreview();
      message.textContent = photo.files.length && !validPhoto(photo.files[0])
        ? 'Escolha uma foto JPG, PNG ou WebP de até 5 MB.' : '';
    }
    photo.addEventListener('change', onPhotoChange, options);
    crop?.addEventListener('input', drawCrop, options);
    function position(field, value) {
      field.value = String(Math.max(0, Math.min(100, value)));
    }
    canvas?.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !canvas.hasAttribute('data-can-pan') || pan) return;
      const bounds = canvas.getBoundingClientRect();
      pan = {
        id: event.pointerId, x: event.clientX, y: event.clientY,
        startX: Number(cropX.value), startY: Number(cropY.value),
        scaleX: panScale.x / bounds.width, scaleY: panScale.y / bounds.height
      };
      canvas.setPointerCapture(event.pointerId);
    }, options);
    canvas?.addEventListener('pointermove', event => {
      if (pan?.id !== event.pointerId || writing) return;
      position(cropX, pan.startX - (event.clientX - pan.x) * pan.scaleX);
      position(cropY, pan.startY - (event.clientY - pan.y) * pan.scaleY);
      drawCrop();
    }, options);
    canvas?.addEventListener('lostpointercapture', event => {
      if (pan?.id === event.pointerId) pan = undefined;
    }, options);
    canvas?.addEventListener('keydown', event => {
      if (writing || !canvas.hasAttribute('data-can-pan')) return;
      const movements = { ArrowLeft: [5, 0], ArrowRight: [-5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] };
      const movement = movements[event.key];
      if (!movement) return;
      event.preventDefault();
      if (panScale.x) position(cropX, Number(cropX.value) + movement[0]);
      if (panScale.y) position(cropY, Number(cropY.value) + movement[1]);
      drawCrop();
    }, options);
    choose.addEventListener('click', () => photo.click(), options);
    picker.addEventListener('dragover', event => event.preventDefault(), options);
    picker.addEventListener('drop', event => {
      event.preventDefault();
      const files = event.dataTransfer.files;
      if (files.length !== 1 || !validPhoto(files[0])) {
        message.textContent = 'Selecione uma foto JPG, PNG ou WebP de até 5 MB.';
        return;
      }
      photo.files = files;
      onPhotoChange();
      next.focus();
    }, options);
    next.addEventListener('click', () => {
      if (!validPhoto(photo.files[0])) return;
      showStep(true);
      drawCrop();
      descriptionField.focus();
    }, options);
    descriptionField.addEventListener('input', updateCount, options);
    opener.addEventListener('click', () => {
      if (!canPublish || dialog.open) return;
      const left = window.scrollX;
      const top = window.scrollY;
      // Stop pending smooth scroll before native dialog focus moves to the modal.
      window.scrollTo({ left, top, behavior: 'instant' });
      dialog.showModal();
      if (window.scrollX !== left || window.scrollY !== top) {
        window.scrollTo({ left, top, behavior: 'instant' });
      }
    }, options);
    cancel.addEventListener('click', () => {
      if (!writing) return dialog.close();
      showStep(false);
      drawCrop();
      choose.focus();
    }, options);
    dialog.addEventListener('cancel', event => {
      if (busy) event.preventDefault();
    }, options);
    dialog.addEventListener('close', () => {
      form.reset();
      form.querySelector('[data-portfolio-before-after]').hidden = true;
      form.querySelector('[data-portfolio-more-count]').textContent = 'Opcional, até 3';
      showStep(false);
      updatePreview();
      updateCount();
      message.textContent = '';
      draft = undefined;
      opener.focus({ preventScroll: true });
    }, options);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy || !canPublish || !writing) return;
      const file = photo.files[0];
      const description = form.elements.description.value.trim();
      if (!validPhoto(file)) {
        showStep(false);
        message.textContent = 'Escolha uma foto JPG, PNG ou WebP de até 5 MB.';
        choose.focus();
        return;
      }
      if (!description || description.length > 500) {
        message.textContent = 'Escreva uma descrição de até 500 caracteres.';
        form.elements.description.focus();
        return;
      }
      const extras = Array.from(form.elements.extraPhotos.files);
      if (extras.length > 3 || !extras.every(validPhoto)) {
        message.textContent = 'Escolha até 3 fotos a mais, em JPG, PNG ou WebP de até 5 MB cada.';
        return;
      }
      const beforeAfter = extras.length === 1 && form.elements.beforeAfter.checked;
      const framing = [cropFormat, cropZoom, cropX, cropY].map(field => field.value)
        .concat(extras.map(extra => extra.name + extra.size)).join('/');
      busy = submit.disabled = cancel.disabled = true;
      photo.disabled = descriptionField.disabled = true;
      message.textContent = 'Publicando…';
      try {
        if (draft?.original !== file || draft.framing !== framing) {
          draft = { id: crypto.randomUUID(), original: file, framing, file: await adjustedFile(file) };
        }
        Object.assign(draft, { description, extras: await Promise.all(extras.map(compressed)), beforeAfter });
        await repository.publish(ownerId, draft);
        dialog.close();
        await refresh();
        if (!status.textContent) status.textContent = 'Publicação adicionada ao seu perfil.';
      } catch {
        message.textContent = 'Não foi possível publicar. Confira sua conexão e tente novamente.';
      } finally {
        busy = submit.disabled = cancel.disabled = false;
        photo.disabled = descriptionField.disabled = false;
      }
    }, options);
  }

  root.DokeProfessionalPortfolio = Object.freeze({ setProfile, renderPost, renderSkeleton, showWhenLoaded });
})(window);
