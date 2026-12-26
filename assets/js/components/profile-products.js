// Produtos do perfil: publicar e "Meus produtos". Quem pode publicar, ver e apagar é o banco que decide.
(function (root) {
  'use strict';
  if (root.KontratProfileProducts) return;

  const bucket = 'product-media';
  const columns = 'id,seller_id,category_id,name,description,city,state,district,offers_pickup,offers_delivery,delivery_fee_cents,paused,review_status,product_variants(id,label,price_cents,stock,sort_order),product_media(id,sort_order)';
  const mounted = new WeakMap();
  const pathOf = (sellerId, mediaId) => sellerId + '/' + mediaId;
  const money = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const bySort = (a, b) => a.sort_order - b.sort_order;

  // "1.234,50", "35" ou "35.5" em centavos; NaN quando não é um valor.
  function cents(text) {
    let value = String(text || '').replace(/[R$\s]/g, '');
    if (value.includes(',')) value = value.replace(/\./g, '').replace(',', '.');
    return /^\d+(\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : NaN;
  }

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function button(className, text, action) {
    const element = node('button', className, text);
    element.type = 'button';
    if (action) element.addEventListener('click', action);
    return element;
  }

  function field(label, tag, attributes, value) {
    const wrap = node('label', 'doke-system-dialog__field doke-field');
    const input = node(tag, attributes.type === 'file' ? 'doke-file-input' : tag === 'textarea' ? 'doke-textarea' : tag === 'select' ? 'doke-select' : 'doke-input');
    Object.entries(attributes).forEach(([name, val]) => input.setAttribute(name, val));
    if (value !== undefined && value !== null) input.value = value;
    wrap.append(node('span', '', label), input);
    return { wrap, input };
  }

  function check(label, checked) {
    const wrap = node('label', 'profile-products__check');
    const input = node('input', 'doke-checkbox');
    input.type = 'checkbox';
    input.checked = checked;
    wrap.append(input, node('span', '', label));
    return { wrap, input };
  }

  function variantRow(list, variant) {
    const row = node('div', 'profile-products__variant');
    row.dataset.variantId = variant?.id || '';
    const label = field('Tamanho, cor ou sabor', 'input', { maxlength: 60, placeholder: 'Único' },
      variant && variant.label !== 'Único' ? variant.label : '');
    const price = field('Preço (R$)', 'input', { inputmode: 'decimal', required: '' },
      variant ? (variant.price_cents / 100).toFixed(2).replace('.', ',') : '');
    const stock = field('Quantidade', 'input', { type: 'number', min: 0, max: 100000, required: '' }, variant ? variant.stock : 1);
    const remove = button('doke-btn doke-btn--ghost doke-btn--sm profile-products__remove', 'Tirar', () => {
      if (list.children.length > 1) row.remove();
    });
    row.append(label.wrap, price.wrap, stock.wrap, remove);
    list.append(row);
  }

  function readVariants(list) {
    return [...list.children].map((row, index) => {
      const [label, price, stock] = row.querySelectorAll('input');
      return { id: row.dataset.variantId, label: label.value.trim() || 'Único', price_cents: cents(price.value),
        stock: Number(stock.value), sort_order: index };
    });
  }

  function problemWith(data, variants, photos) {
    if (!data.offers_pickup && !data.offers_delivery) return 'Marque se o cliente retira ou se você entrega.';
    if (Number.isNaN(data.delivery_fee_cents)) return 'Confira o valor da entrega.';
    if (variants.some((v) => !(v.price_cents >= 100))) return 'O preço precisa ser de pelo menos R$ 1,00.';
    if (new Set(variants.map((v) => v.label.toLowerCase())).size !== variants.length) return 'Dê um nome diferente a cada opção.';
    if (!photos) return 'Escolha pelo menos uma foto.';
    if (photos > 8) return 'São no máximo 8 fotos.';
    return '';
  }

  function must(result) {
    if (result.error) throw result.error;
    return result;
  }

  async function uploadPhotos(api, ownerId, productId, files, start) {
    for (const [index, original] of files.entries()) {
      const id = root.crypto.randomUUID();
      const file = await root.DokePortfolioComposer.shrink(original);
      must(await api.storage.from(bucket).upload(pathOf(ownerId, id), file, { contentType: file.type }));
      const saved = await api.from('product_media').insert({ id, product_id: productId, sort_order: start + index });
      if (saved.error) {
        await api.storage.from(bucket).remove([pathOf(ownerId, id)]);
        throw saved.error;
      }
    }
  }

  // Produto novo: se algo falhar no meio, nada fica pela metade.
  async function create(api, ownerId, data, variants, files) {
    const id = root.crypto.randomUUID();
    must(await api.from('products').insert({ ...data, id, seller_id: ownerId }));
    try {
      must(await api.from('product_variants').insert(variants.map(({ id: _ignored, ...v }) => ({ ...v, product_id: id }))));
      await uploadPhotos(api, ownerId, id, files, 0);
    } catch (error) {
      await destroy(api, ownerId, id);
      throw error;
    }
  }

  async function update(api, ownerId, row, data, variants, files, dropped) {
    must(await api.from('products').update(data).eq('id', row.id));
    const kept = new Set(variants.map((v) => v.id).filter(Boolean));
    for (const old of row.product_variants) {
      if (!kept.has(old.id)) must(await api.from('product_variants').delete().eq('id', old.id));
    }
    for (const { id, ...v } of variants) {
      const changed = row.product_variants.find((old) => old.id === id);
      if (!changed) must(await api.from('product_variants').insert({ ...v, product_id: row.id }));
      else if (['label', 'price_cents', 'stock', 'sort_order'].some((key) => changed[key] !== v[key])) {
        // Só o que mudou: reenviar o nome igual mandaria o produto de volta para a revisão.
        const patch = { ...v };
        if (patch.label === changed.label) delete patch.label;
        must(await api.from('product_variants').update(patch).eq('id', id));
      }
    }
    for (const mediaId of dropped) {
      must(await api.from('product_media').delete().eq('id', mediaId));
      await api.storage.from(bucket).remove([pathOf(ownerId, mediaId)]);
    }
    const last = Math.max(-1, ...row.product_media.map((m) => m.sort_order));
    await uploadPhotos(api, ownerId, row.id, files, last + 1);
  }

  async function destroy(api, ownerId, productId) {
    const media = await api.from('product_media').select('id').eq('product_id', productId);
    must(await api.from('products').delete().eq('id', productId));
    const paths = (media.data || []).map((m) => pathOf(ownerId, m.id));
    if (paths.length) await api.storage.from(bucket).remove(paths);
  }

  // O formulário é o diálogo padrão do site; nasce a cada abertura e some ao fechar.
  async function openForm(api, ownerId, opener, done, row, urls) {
    const categories = await api.from('product_categories').select('id,name').order('sort_order');
    const dialog = node('dialog', 'doke-system-dialog');
    const form = node('form', 'doke-system-dialog__surface doke-system-dialog__surface--wide');
    const header = node('header', 'doke-system-dialog__header');
    header.append(node('h2', 'doke-system-dialog__title', row ? 'Editar produto' : 'Vender um produto'));
    const name = field('Nome do produto', 'input', { maxlength: 120, minlength: 3, required: '' }, row?.name);
    const category = field('Categoria', 'select', { required: '' });
    (categories.data || []).forEach((item) => category.input.append(new Option(item.name, item.id)));
    if (row) category.input.value = row.category_id;
    const description = field('Descrição', 'textarea', { maxlength: 4000, minlength: 10, rows: 4, required: '' }, row?.description);
    const variants = node('div', 'profile-products__variants');
    if (row) [...row.product_variants].sort(bySort).forEach((v) => variantRow(variants, v));
    else variantRow(variants);
    const addVariant = button('doke-btn doke-btn--tonal doke-btn--sm profile-products__add', 'Adicionar outra opção', () => {
      if (variants.children.length < 30) variantRow(variants);
    });

    const dropped = new Set();
    const current = node('div', 'profile-products__photos');
    [...(row?.product_media || [])].sort(bySort).forEach((media) => {
      const item = node('figure', 'profile-products__photo');
      const image = node('img');
      image.src = urls.get(pathOf(ownerId, media.id)) || '';
      image.alt = 'Foto do produto';
      item.append(image, button('doke-btn doke-btn--ghost doke-btn--sm', 'Tirar', () => { dropped.add(media.id); item.remove(); }));
      current.append(item);
    });
    const photos = field(row ? 'Adicionar fotos' : 'Fotos (até 8)', 'input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: '' });

    const city = field('Cidade', 'input', { maxlength: 80, minlength: 2, required: '' }, row?.city);
    const state = field('UF', 'input', { maxlength: 2, minlength: 2, required: '' }, row?.state);
    const district = field('Bairro (opcional)', 'input', { maxlength: 100 }, row?.district);
    const pickup = check('O cliente pode retirar', row ? row.offers_pickup : true);
    const delivery = check('Eu entrego', Boolean(row?.offers_delivery));
    const fee = field('Valor da entrega (R$)', 'input', { inputmode: 'decimal' },
      row ? (row.delivery_fee_cents / 100).toFixed(2).replace('.', ',') : '0,00');
    fee.wrap.hidden = !delivery.input.checked;
    delivery.input.addEventListener('change', () => { fee.wrap.hidden = !delivery.input.checked; });

    const status = node('p', 'doke-system-dialog__message');
    status.setAttribute('role', 'status');
    const footer = node('footer', 'doke-system-dialog__actions');
    const submit = node('button', 'doke-btn doke-btn--primary', row ? 'Salvar' : 'Publicar');
    submit.type = 'submit';
    footer.append(button('doke-btn doke-btn--tonal', 'Cancelar', () => dialog.close()), submit);
    form.append(header, name.wrap, category.wrap, description.wrap, variants, addVariant, current, photos.wrap,
      city.wrap, state.wrap, district.wrap, pickup.wrap, delivery.wrap, fee.wrap,
      node('p', 'doke-system-dialog__message', 'A Kontrat confere o produto antes de ele aparecer para os outros.'), status, footer);
    dialog.append(form);
    document.body.append(dialog);
    dialog.addEventListener('close', () => { dialog.remove(); opener.focus({ preventScroll: true }); }, { once: true });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = {
        category_id: category.input.value, name: name.input.value.trim(), description: description.input.value.trim(),
        city: city.input.value.trim(), state: state.input.value.trim().toUpperCase(), district: district.input.value.trim() || null,
        offers_pickup: pickup.input.checked, offers_delivery: delivery.input.checked,
        delivery_fee_cents: delivery.input.checked ? cents(fee.input.value || '0') : 0
      };
      const list = readVariants(variants);
      const files = [...photos.input.files];
      const problem = problemWith(data, list, files.length + current.children.length);
      if (problem) { status.textContent = problem; return; }
      submit.disabled = true;
      status.textContent = 'Enviando…';
      try {
        if (row) await update(api, ownerId, row, data, list, files, [...dropped]);
        else await create(api, ownerId, data, list, files);
        dialog.close();
        done();
      } catch (error) {
        console.warn('[KontratProducts:save]', error);
        status.textContent = 'Não foi possível salvar. Confira os campos e as fotos (até 5 MB cada).';
        submit.disabled = false;
        // Numa edição parte pode ter sido salva: a lista volta a mostrar o que o banco tem.
        if (row) done();
      }
    });
    dialog.showModal();
    root.DokeLiteSelect?.enhance(category.input);
  }

  function stateOf(row) {
    if (row.review_status === 'pending') return 'Em análise. Só você vê.';
    if (row.review_status === 'rejected') return 'Recusado. Edite e salve para enviar de novo.';
    if (row.review_status === 'removed') return 'Retirado pela Kontrat.';
    if (row.paused) return 'Pausado. Só você vê.';
    return row.product_variants.every((v) => v.stock === 0) ? 'Esgotado' : '';
  }

  async function mount(ownerId) {
    const section = document.getElementById('profile-products');
    const box = section?.querySelector('[data-profile-products]');
    if (!box || !ownerId || mounted.get(box) === ownerId) return;
    mounted.set(box, ownerId);

    const status = node('p', 'profile-products__status');
    status.setAttribute('role', 'status');
    const list = node('div', 'profile-products__list');
    const empty = node('div', 'profile-surface-card doke-empty-state');
    empty.hidden = true;
    box.replaceChildren(status, list, empty);

    const api = root.DokeSupabase?.getClient();
    if (!api) { status.textContent = 'Produtos indisponíveis agora.'; return; }
    const owner = (await api.auth.getSession()).data?.session?.user?.id === ownerId;
    const add = section.querySelector('[data-product-add]');
    let urls = new Map();

    async function act(task, failure) {
      status.textContent = '';
      try { await task(); await load(); } catch (error) {
        console.warn('[KontratProducts:action]', error);
        status.textContent = failure;
      }
    }

    function card(row) {
      const item = node('article', 'profile-surface-card profile-products__item');
      const cover = [...row.product_media].sort(bySort)[0];
      const url = cover && urls.get(pathOf(ownerId, cover.id));
      if (url) {
        const image = node('img');
        image.src = url;
        image.alt = row.name;
        image.loading = 'lazy';
        item.append(image);
      }
      const prices = row.product_variants.map((v) => v.price_cents);
      const lowest = prices.length ? Math.min(...prices) : null;
      item.append(node('strong', '', row.name),
        node('span', '', lowest === null ? 'Sem preço' : (prices.some((p) => p !== lowest) ? 'A partir de ' : '') + money(lowest)));
      const state = stateOf(row);
      if (state) item.append(node('small', 'profile-products__state', state));
      if (owner && row.review_status !== 'removed') {
        const actions = node('div', 'profile-products__actions');
        const edit = button('doke-btn doke-btn--tonal doke-btn--sm', 'Editar', () => openForm(api, ownerId, edit, load, row, urls));
        actions.append(edit,
          button('doke-btn doke-btn--tonal doke-btn--sm', row.paused ? 'Voltar a vender' : 'Pausar', () => act(
            async () => must(await api.from('products').update({ paused: !row.paused }).eq('id', row.id)),
            'Não foi possível mudar. Tente novamente.')),
          button('doke-btn doke-btn--ghost doke-btn--sm', 'Apagar', async () => {
            if (!await root.DokeDialog.confirm('O produto e as fotos são apagados.', { title: 'Apagar produto?', confirmText: 'Apagar', danger: true })) return;
            act(() => destroy(api, ownerId, row.id), 'Não foi possível apagar. Tente novamente.');
          }));
        item.append(actions);
      }
      return item;
    }

    async function load() {
      const { data, error } = await api.from('products').select(columns)
        .eq('seller_id', ownerId).order('created_at', { ascending: false });
      if (error) { status.textContent = 'Não foi possível carregar os produtos.'; return; }
      // O admin enxerga tudo no banco; no perfil dos outros aparece só o que está à venda.
      const rows = owner ? data : data.filter((row) => row.review_status === 'approved' && !row.paused);
      const paths = rows.flatMap((row) => row.product_media.map((m) => pathOf(ownerId, m.id)));
      const signed = paths.length ? await api.storage.from(bucket).createSignedUrls(paths, 3600) : { data: [] };
      urls = new Map((signed.data || []).map((file) => [file.path, file.signedUrl]));
      list.replaceChildren(...rows.map(card));
      empty.hidden = rows.length > 0;
      empty.replaceChildren(node('h3', '', owner ? 'Nenhum produto à venda' : 'Nenhum produto informado'),
        node('p', '', owner ? 'Publique o primeiro: a foto, o preço e quanto você tem.'
          : 'Os produtos deste profissional aparecem aqui.'));
    }

    if (add && owner) {
      add.disabled = false;
      add.onclick = () => openForm(api, ownerId, add, load);
    }
    await load();
  }

  root.KontratProfileProducts = Object.freeze({ mount, cents });
})(window);
