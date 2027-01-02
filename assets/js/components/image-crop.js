/**
 * Ajuste de imagem antes do envio: arrastar, aproximar e girar.
 *
 * Fica entre o campo de arquivo e a página: segura o `change`, abre o ajuste,
 * troca o arquivo pelo recortado e repassa o evento. As páginas não mudam.
 * Anexos (chat, comprovantes, documentos) ficam de fora: vão como são.
 */
(function () {
  'use strict';

  var root = window;
  if (root.DokeImageCrop) return;

  var ASSETS = [
    'assets/css/components/overlays/system-dialog.css?v=20261230-inicio-70',
    'assets/css/components/overlays/image-crop.css?v=20261230-cores-1'
  ];
  var AVATAR = { title: 'Ajustar foto de perfil', ratios: [1], round: true, max: 1024 };
  var COVER = { title: 'Ajustar capa', ratios: [3], max: 2048 };
  var SERVICE = { title: 'Ajustar foto do serviço', ratios: [1.6], max: 2048 };
  var FREE = { title: 'Ajustar imagem', ratios: [0, 1, 0.8, 4 / 3, 16 / 9], max: 2048 };

  // O primeiro seletor que casar vale.
  var TARGETS = [
    ['[data-settings-profile-media="avatar"], [data-profile-media-input="avatar"], [data-professional-quick-file="avatar"]', AVATAR],
    ['[data-settings-profile-media="cover"], [data-profile-media-input="cover"], [data-professional-quick-file="cover"]', COVER],
    ['[data-community-cover-input], [data-community-manage-cover]', COVER],
    ['input[name="mainImage"], input[name="extraImageOne"], input[name="extraImageTwo"]', SERVICE],
    // A foto da publicação fica de fora: "Nova publicação" já ajusta formato, zoom e giro.
    ['[data-portfolio-cover-input], [data-community-post-image]', FREE]
  ];
  var TYPES = /^image\/(jpeg|png|webp)$/;
  var RATIO_NAMES = ['Original', '1:1', '4:5', '4:3', '16:9'];
  var passing = new WeakSet();

  // A navegação interna troca os estilos do <head>; por isso confere a cada
  // abertura, e só mostra a janela com eles carregados.
  function ensureStyles() {
    return Promise.all(ASSETS.map(function (href) {
      var path = href.split('?')[0];
      var link = document.querySelector('link[href*="' + path + '"]');
      if (link && link.sheet) return null;
      return new Promise(function (done) {
        var next = document.createElement('link');
        next.rel = 'stylesheet';
        next.href = href;
        next.onload = next.onerror = done;
        document.head.appendChild(next);
      });
    }));
  }

  function load(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var image = new Image();
      image.onload = function () { resolve({ image: image, url: url }); };
      image.onerror = function () { URL.revokeObjectURL(url); reject(new Error('imagem ilegível')); };
      image.src = url;
    });
  }

  function markup(preset) {
    var chips = preset.ratios.length > 1
      ? '<div class="image-crop__ratios" role="group" aria-label="Formato">' + RATIO_NAMES.map(function (name, index) {
          return '<button type="button" class="doke-chip" data-ratio="' + index + '" aria-pressed="' + (index === 0) + '">' + name + '</button>';
        }).join('') + '</div>'
      : '';
    return '<form class="doke-system-dialog__surface" method="dialog">'
      + '<header class="doke-system-dialog__header"><h2 class="doke-system-dialog__title" id="image-crop-title">' + preset.title + '</h2>'
      + '<button class="doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-crop-cancel aria-label="Fechar">'
      + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg></button></header>'
      + '<div class="image-crop__stage' + (preset.round ? ' image-crop__stage--round' : '') + '" tabindex="0" aria-label="Arraste para posicionar. Use as setas, mais e menos.">'
      + '<canvas></canvas></div>'
      + chips
      + '<div class="image-crop__tools"><input type="range" min="1" max="4" step="0.01" value="1" aria-label="Aproximar">'
      + '<button type="button" class="doke-btn doke-btn--ghost doke-btn--sm" data-crop-rotate>Girar</button></div>'
      + '<footer class="doke-system-dialog__actions">'
      + '<button class="doke-btn doke-btn--outline" type="button" data-crop-cancel>Cancelar</button>'
      + '<button class="doke-btn doke-btn--primary doke-btn--pill" type="button" data-crop-apply>Aplicar</button>'
      + '</footer></form>';
  }

  /** Abre o ajuste. Devolve o arquivo recortado, ou null se a pessoa desistir. */
  function open(file, preset) {
    preset = preset || FREE;
    return ensureStyles().then(function () { return load(file); }).then(function (source) {
      return new Promise(function (resolve) {
        var image = source.image;
        var dialog = document.createElement('dialog');
        dialog.className = 'doke-system-dialog image-crop';
        dialog.setAttribute('aria-labelledby', 'image-crop-title');
        dialog.innerHTML = markup(preset);
        var stage = dialog.querySelector('.image-crop__stage');
        var canvas = stage.querySelector('canvas');
        var zoomInput = dialog.querySelector('input[type="range"]');
        var turns = 0;
        var zoom = 1;
        var ratio = preset.ratios[0];
        // centro do recorte, em pixels da imagem já girada
        var x = 0;
        var y = 0;
        var pointers = new Map();
        var pinch = 0;

        function size() {
          return turns % 2
            ? { w: image.naturalHeight, h: image.naturalWidth }
            : { w: image.naturalWidth, h: image.naturalHeight };
        }

        // Área da imagem que entra no resultado.
        function crop() {
          var s = size();
          var r = ratio || s.w / s.h;
          var w = Math.min(s.w, s.h * r) / zoom;
          return { w: w, h: w / r };
        }

        function clamp() {
          var s = size();
          var c = crop();
          x = Math.min(Math.max(x, c.w / 2), s.w - c.w / 2);
          y = Math.min(Math.max(y, c.h / 2), s.h - c.h / 2);
        }

        function paint(target, width) {
          var s = size();
          var c = crop();
          var scale = width / c.w;
          var context = target.getContext('2d');
          target.width = Math.round(width);
          target.height = Math.round(c.h * scale);
          context.imageSmoothingQuality = 'high';
          context.scale(scale, scale);
          context.translate(c.w / 2 - x + s.w / 2, c.h / 2 - y + s.h / 2);
          context.rotate(turns * Math.PI / 2);
          context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
        }

        function draw() {
          clamp();
          paint(canvas, Math.min(1200, (stage.clientWidth || 480) * (root.devicePixelRatio || 1)));
        }

        function setZoom(value) {
          zoom = Math.min(4, Math.max(1, value));
          zoomInput.value = String(zoom);
          draw();
        }

        function center() {
          var s = size();
          x = s.w / 2;
          y = s.h / 2;
          setZoom(1);
        }

        function move(dx, dy) {
          var perPixel = crop().w / (canvas.getBoundingClientRect().width || 1);
          x -= dx * perPixel;
          y -= dy * perPixel;
          draw();
        }

        function distance() {
          var p = Array.from(pointers.values());
          return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        }

        function finish(result) {
          if (!dialog.isConnected) return;
          if (dialog.open) dialog.close();
          dialog.remove();
          URL.revokeObjectURL(source.url);
          resolve(result);
        }

        function apply() {
          var output = document.createElement('canvas');
          var width = Math.min(crop().w, preset.max, preset.max * (ratio || size().w / size().h));
          paint(output, Math.max(1, width));
          // PNG e WebP podem ter fundo transparente; JPEG não.
          var type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
          output.toBlob(function (blob) {
            if (!blob) return finish(file);
            var extension = blob.type.split('/')[1].replace('jpeg', 'jpg');
            var name = file.name.replace(/\.[^.]*$/, '') + '.' + extension;
            finish(new File([blob], name, { type: blob.type }));
          }, type, 0.9);
        }

        stage.addEventListener('pointerdown', function (event) {
          stage.setPointerCapture(event.pointerId);
          pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
          if (pointers.size === 2) pinch = distance();
          stage.classList.add('is-moving');
        });
        stage.addEventListener('pointermove', function (event) {
          var last = pointers.get(event.pointerId);
          if (!last) return;
          pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
          if (pointers.size === 1) return move(event.clientX - last.x, event.clientY - last.y);
          var next = distance();
          if (pinch) setZoom(zoom * next / pinch);
          pinch = next;
        });
        ['pointerup', 'pointercancel'].forEach(function (name) {
          stage.addEventListener(name, function (event) {
            pointers.delete(event.pointerId);
            pinch = 0;
            if (!pointers.size) stage.classList.remove('is-moving');
          });
        });
        stage.addEventListener('wheel', function (event) {
          event.preventDefault();
          setZoom(zoom * (event.deltaY < 0 ? 1.08 : 1 / 1.08));
        }, { passive: false });
        stage.addEventListener('keydown', function (event) {
          var step = { ArrowLeft: [12, 0], ArrowRight: [-12, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] }[event.key];
          if (step) move(step[0], step[1]);
          else if (event.key === '+' || event.key === '=') setZoom(zoom * 1.1);
          else if (event.key === '-') setZoom(zoom / 1.1);
          else return;
          event.preventDefault();
        });
        zoomInput.addEventListener('input', function (event) {
          event.stopPropagation();
          setZoom(Number(zoomInput.value));
        });
        dialog.addEventListener('click', function (event) {
          var chip = event.target.closest('[data-ratio]');
          if (chip) {
            ratio = preset.ratios[Number(chip.dataset.ratio)];
            dialog.querySelectorAll('[data-ratio]').forEach(function (item) {
              item.setAttribute('aria-pressed', String(item === chip));
            });
            center();
          } else if (event.target.closest('[data-crop-rotate]')) {
            turns = (turns + 1) % 4;
            center();
          } else if (event.target.closest('[data-crop-apply]')) apply();
          else if (event.target.closest('[data-crop-cancel]')) finish(null);
        });
        dialog.addEventListener('cancel', function (event) { event.preventDefault(); finish(null); });

        document.body.appendChild(dialog);
        dialog.showModal();
        center();
      });
    });
  }

  function cropAll(files, preset) {
    return files.reduce(function (chain, file) {
      return chain.then(function (done) {
        if (!done) return null;
        if (!TYPES.test(file.type)) return done.concat(file);
        // Arquivo ilegível segue como veio: quem valida é a página.
        return open(file, preset).catch(function () { return file; }).then(function (result) {
          return result ? done.concat(result) : null;
        });
      });
    }, Promise.resolve([]));
  }

  root.addEventListener('change', function (event) {
    var input = event.target;
    if (!input || input.type !== 'file' || passing.has(input)) return;
    var files = Array.from(input.files || []);
    if (!files.some(function (file) { return TYPES.test(file.type); })) return;
    var target = TARGETS.find(function (entry) { return input.matches(entry[0]); });
    if (!target || typeof DataTransfer !== 'function') return;

    event.stopImmediatePropagation();
    cropAll(files, target[1]).then(function (result) {
      if (!result) { input.value = ''; return; }
      var transfer = new DataTransfer();
      result.forEach(function (file) { transfer.items.add(file); });
      input.files = transfer.files;
      passing.add(input);
      try {
        input.dispatchEvent(new Event('change', { bubbles: true }));
      } finally {
        passing.delete(input);
      }
    });
  }, true);

  root.DokeImageCrop = Object.freeze({ open: open });
})();
