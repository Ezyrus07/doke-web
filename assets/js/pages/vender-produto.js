// Publicar ou editar um produto, com a prévia ao lado. Quem pode salvar é o banco que decide.
(function (root) {
  'use strict';

  const form = document.querySelector('[data-product-form]');
  const products = root.KontratProfileProducts;
  if (!form || !products) return;

  const { bucket, columns, cents, bySort, pathOf, must, destroy, setStock } = products;
  const back = 'perfil-profissional.html#profile-products';
  const find = (selector) => document.querySelector(selector);
  const variants = find('[data-product-variants]');
  const photoList = find('[data-product-photos]');
  const picker = find('[data-product-files]');
  const status = find('[data-product-status]');
  const next = find('[data-step-next]');
  const back_ = find('[data-step-back]');
  let step = 1;
  const chosen = []; // fotos escolhidas agora: { file, url }
  const dropped = new Set(); // fotos já salvas que a pessoa tirou
  let saved = []; // fotos já salvas: { id, url }
  let row = null;
  let seller = null; // como o cliente vê quem vende
  // Pedido de ajuste ou recusa: salvar manda de volta para a análise.
  const returned = () => ['changes_requested', 'rejected'].includes(row?.review_status);

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  // Depois de enviado não há o que refazer aqui: a janela leva ao perfil, ou ao anúncio de quem só aluga.
  let submitDialog = null;
  const renting = () => form.elements.namedItem('mode').value === 'rent';
  let canSell = true;
  let createdId = '';

  // Vender e alugar usam o mesmo formulário: aparece só o que vale para o tipo escolhido.
  function applyMode() {
    const rent = renting();
    document.querySelectorAll('[data-sale-only]').forEach((element) => { element.hidden = rent; });
    document.querySelectorAll('[data-rent-only]').forEach((element) => { element.hidden = !rent; });
    find('[data-product-mode]').querySelectorAll('button').forEach((button) => {
      const active = button.dataset.mode === (rent ? 'rent' : 'sale');
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    form.elements.namedItem('name').placeholder = rent ? 'Ex.: Furadeira de impacto' : 'Ex.: Bolo de pote de chocolate';
    form.elements.namedItem('description').placeholder = rent ? 'O que vai junto e em que estado está' : 'Do que é feito, tamanho e prazo para ficar pronto';
    if (!row) find('[data-product-title]').textContent = rent ? 'Alugar um item' : 'Vender um produto';
  }

  const sending = (title) => submitDialog.pending(title, 'Não feche a página.');

  function ready() {
    document.querySelector('[data-post-service-access-pending]')?.setAttribute('hidden', '');
  }

  // Só a falha de conexão ganha o botão: nos outros motivos, tentar de novo não muda nada.
  function block(message, offline = false) {
    ready();
    find('[data-product-retry]').hidden = !offline;
    find('[data-product-blocked-message]').textContent = message;
    find('[data-product-blocked]').hidden = false;
    document.documentElement.dataset.professionalAccessState = 'denied';
    document.querySelectorAll('[data-post-service-guard-ready]').forEach((element) => { element.hidden = true; });
  }

  function show(number) {
    step = number;
    document.querySelectorAll('[data-step-panel]').forEach((panel) => {
      const active = Number(panel.dataset.stepPanel) === step;
      panel.hidden = !active;
      panel.classList.toggle('is-active', active);
    });
    document.querySelectorAll('[data-step-error]').forEach((error) => { error.hidden = true; });
    find('[data-step-exit]').hidden = step > 1;
    back_.hidden = step === 1;
    next.textContent = step < 4 ? 'Continuar' : !row ? 'Publicar' : returned() ? 'Salvar e reenviar' : 'Salvar';
    root.DokeGuidedProgress?.update(form.closest('.doke-guided-content'), step, 4);
    preview();
  }

  function variantRow(variant) {
    const line = node('div', 'product-form__variant');
    line.dataset.variantId = variant?.id || '';
    const add = (label, name, attributes, value) => {
      const wrap = node('label', 'post-service-field doke-field');
      const input = node('input', 'doke-input');
      input.name = name;
      Object.entries(attributes).forEach(([key, val]) => input.setAttribute(key, val));
      input.value = value;
      wrap.append(node('span', '', label), input);
      line.append(wrap);
    };
    add('Tamanho, cor ou sabor', 'label', { maxlength: 60, placeholder: 'Único' }, variant && variant.label !== 'Único' ? variant.label : '');
    add('Preço (R$)', 'price', { inputmode: 'decimal' }, variant ? (variant.price_cents / 100).toFixed(2).replace('.', ',') : '');
    add('Quantidade', 'stock', { type: 'number', min: 0, max: 100000 }, variant ? variant.stock : 1);
    // A quantidade já salva vem sempre do banco: um rascunho antigo desfaria vendas.
    if (variant) line.querySelector('[name=stock]').dataset.autosave = 'off';
    const remove = node('button', 'doke-btn doke-btn--ghost doke-btn--sm product-form__remove', 'Tirar');
    remove.type = 'button';
    remove.addEventListener('click', () => { if (variants.children.length > 1) { line.remove(); preview(); } });
    line.append(remove);
    variants.append(line);
  }

  const readVariants = () => [...variants.children].map((line, index) => ({
    id: line.dataset.variantId,
    label: line.querySelector('[name=label]').value.trim() || 'Único',
    price_cents: cents(line.querySelector('[name=price]').value),
    stock: Number(line.querySelector('[name=stock]').value),
    sort_order: index
  }));

  // Vazio ou zero é entrega grátis.
  const fee = (text) => (/^0*([.,]0{1,2})?$/.test(text) ? 0 : cents(text));

  function readData() {
    const value = (name) => form.elements.namedItem(name).value.trim();
    const shared = {
      category_id: value('category_id'), name: value('name'), description: value('description'),
      city: value('city'), state: value('state').toUpperCase(), district: value('district') || null
    };
    // Aluguel: começa só com retirada no local.
    if (renting()) return { ...shared, offers_pickup: true, offers_delivery: false, discount_percent: 0, delivery_fee_cents: 0,
      rental_day_cents: cents(value('rental_day')),
      rental_week_cents: value('rental_week') ? cents(value('rental_week')) : null,
      rental_month_cents: value('rental_month') ? cents(value('rental_month')) : null,
      rental_deposit_cents: cents(value('rental_deposit')) };
    const delivery = form.elements.namedItem('offers_delivery').checked;
    return {
      ...shared,
      offers_pickup: form.elements.namedItem('offers_pickup').checked, offers_delivery: delivery,
      discount_percent: Number(value('discount') || 0),
      delivery_fee_cents: delivery ? fee(value('delivery_fee')) : 0
    };
  }

  const photos = () => [...saved.filter((photo) => !dropped.has(photo.id)), ...chosen];

  function drawPhotos() {
    photoList.replaceChildren(...photos().map((photo) => {
      const item = node('figure', 'product-form__photo');
      const image = node('img');
      image.src = photo.url;
      image.alt = 'Foto do produto';
      const remove = node('button', 'doke-btn doke-btn--ghost doke-btn--sm', 'Tirar');
      remove.type = 'button';
      remove.addEventListener('click', () => {
        if (photo.id) dropped.add(photo.id);
        else { URL.revokeObjectURL(photo.url); chosen.splice(chosen.indexOf(photo), 1); }
        drawPhotos();
        preview();
      });
      item.append(image, remove);
      return item;
    }));
  }

  // O mesmo anúncio que o cliente abre, montado com o que está no formulário.
  function previewAd(data, list) {
    const media = photos().map((photo, index) => ({ id: 'foto' + index, sort_order: index, url: photo.url }));
    const draft = { ...data, mode: renting() ? 'rent' : 'sale', seller_id: 'previa', product_media: media, product_variants: list.filter((v) => v.price_cents >= 0),
      discount_percent: data.discount_percent > 0 && data.discount_percent <= 90 ? data.discount_percent : 0 };
    const buy = node('button', 'doke-btn doke-btn--primary', renting() ? 'Pedir para alugar' : 'Comprar');
    buy.type = 'button';
    buy.disabled = true;
    const { layout, about } = root.KontratProductView.build(draft, {
      urls: new Map(media.map((m) => [pathOf('previa', m.id), m.url])), person: seller, actions: [buy]
    });
    layout.classList.add('product-view--preview');
    about.classList.add('is-preview');
    // Sair da página aqui perderia o que foi digitado.
    layout.querySelector('.product-view__seller').inert = true;
    find('[data-preview-ad]').replaceChildren(layout, about);
  }

  function preview() {
    applyMode();
    const data = readData();
    if (step === 4) previewAd(data, readVariants());
    find('[data-product-shipping]').hidden = renting() || !data.offers_delivery;
  }

  // O que falta: [etapa, mensagem, campo].
  function problem(data, list) {
    const field = (name) => form.elements.namedItem(name);
    const inVariant = (name, index) => variants.children[index].querySelector('[name=' + name + ']');
    if (data.name.length < 3) return [1, 'Dê um nome ao produto.', field('name')];
    if (data.description.length < 10) return [1, 'Descreva o produto com pelo menos 10 letras.', field('description')];
    if (renting()) {
      list = [];
      if (!(data.rental_day_cents >= 100 && data.rental_day_cents <= 10000000)) return [2, 'O preço por dia precisa ser de pelo menos R$ 1,00.', field('rental_day')];
      const day = data.rental_day_cents;
      const week = data.rental_week_cents;
      if (week !== null && !(week >= day && week <= day * 7)) return [2, 'A semana precisa ficar entre 1 e 7 diárias.', field('rental_week')];
      if (data.rental_month_cents !== null && !(data.rental_month_cents >= (week || day) && data.rental_month_cents <= day * 30)) {
        return [2, 'O mês não pode ser menor que a semana nem passar de 30 diárias.', field('rental_month')];
      }
      if (!(data.rental_deposit_cents >= 0 && data.rental_deposit_cents <= 10000000)) return [2, 'Informe a caução. Pode ser 0.', field('rental_deposit')];
    }
    const cheap = list.findIndex((v) => !(v.price_cents >= 100));
    if (cheap >= 0) return [2, 'O preço precisa ser de pelo menos R$ 1,00.', inVariant('price', cheap)];
    const stock = list.findIndex((v) => !(Number.isInteger(v.stock) && v.stock >= 0 && v.stock <= 100000));
    if (stock >= 0) return [2, 'Confira a quantidade.', inVariant('stock', stock)];
    if (new Set(list.map((v) => v.label.toLowerCase())).size !== list.length) return [2, 'Dê um nome diferente a cada opção.', inVariant('label', list.length - 1)];
    if (!(Number.isInteger(data.discount_percent) && data.discount_percent >= 0 && data.discount_percent <= 90)) {
      return [2, 'O desconto vai de 0 a 90%.', field('discount')];
    }
    if (data.city.length < 2) return [2, 'Informe a cidade.', field('city')];
    if (!/^[A-Z]{2}$/.test(data.state)) return [2, 'Informe a UF com duas letras.', field('state')];
    if (!data.offers_pickup && !data.offers_delivery) return [2, 'Marque se o cliente retira ou se você envia.', field('offers_pickup')];
    if (!(data.delivery_fee_cents >= 0 && data.delivery_fee_cents <= 100000)) return [2, 'A entrega vai de 0 a 1.000,00.', field('delivery_fee')];
    if (!photos().length) return [3, 'Escolha pelo menos uma foto.', picker];
    return null;
  }

  async function uploadPhotos(api, ownerId, productId, start) {
    for (const [index, photo] of chosen.entries()) {
      sending(chosen.length > 1 ? 'Enviando foto ' + (index + 1) + ' de ' + chosen.length + '…' : 'Enviando a foto…');
      const id = root.crypto.randomUUID();
      const file = await root.DokePortfolioComposer.shrink(photo.file);
      must(await api.storage.from(bucket).upload(pathOf(ownerId, id), file, { contentType: file.type }));
      const result = await api.from('product_media').insert({ id, product_id: productId, sort_order: start + index });
      if (result.error) {
        await api.storage.from(bucket).remove([pathOf(ownerId, id)]);
        throw result.error;
      }
    }
  }

  // Produto novo: se algo falhar no meio, nada fica pela metade.
  async function create(api, ownerId, data, list) {
    const id = root.crypto.randomUUID();
    const rent = renting();
    must(await api.from('products').insert({ ...data, ...(rent && { mode: 'rent' }), id, seller_id: ownerId }));
    try {
      if (!rent) must(await api.from('product_variants').insert(list.map(({ id: _ignored, ...v }) => ({ ...v, product_id: id }))));
      await uploadPhotos(api, ownerId, id, 0);
    } catch (error) {
      await destroy(api, ownerId, id);
      throw error;
    }
    createdId = id;
  }

  // Uma venda mudou o estoque depois que a tela abriu.
  const STOCK_CHANGED = 'DOKE_STOCK_CHANGED';

  async function update(api, ownerId, data, list) {
    // Confere antes de gravar qualquer coisa: a quantidade digitada vale sobre a que a pessoa viu.
    const retyped = list.filter((v) => row.product_variants.some((old) => old.id === v.id && old.stock !== v.stock));
    if (retyped.length) {
      const now = must(await api.from('product_variants').select('id,stock').in('id', retyped.map((v) => v.id))).data;
      const stale = retyped.some((v) => now.find((current) => current.id === v.id)?.stock
        !== row.product_variants.find((old) => old.id === v.id).stock);
      if (stale) throw new Error(STOCK_CHANGED);
    }
    must(await api.from('products').update(data).eq('id', row.id));
    const kept = new Set(list.map((v) => v.id).filter(Boolean));
    for (const old of row.product_variants) {
      if (!kept.has(old.id)) must(await api.from('product_variants').delete().eq('id', old.id));
    }
    for (const { id, ...v } of list) {
      const before = row.product_variants.find((old) => old.id === id);
      if (!before) must(await api.from('product_variants').insert({ ...v, product_id: row.id }));
      else {
        if (v.stock !== before.stock) await setStock(api, before, v.stock);
        // A edição de preço nunca reenvia uma quantidade que pode ter mudado.
        const fields = ['label', 'price_cents', 'sort_order'].filter((key) => before[key] !== v[key]);
        if (fields.length) {
          const patch = Object.fromEntries(fields.map((key) => [key, v[key]]));
          const result = must(await api.from('product_variants').update(patch).eq('id', id).select('id'));
          if (!result.data?.length) throw new Error('sem permissão para editar a opção');
        }
      }
    }
    for (const mediaId of dropped) {
      must(await api.from('product_media').delete().eq('id', mediaId));
      await api.storage.from(bucket).remove([pathOf(ownerId, mediaId)]);
    }
    await uploadPhotos(api, ownerId, row.id, Math.max(-1, ...row.product_media.map((m) => m.sort_order)) + 1);
    if (returned()) must(await api.rpc('resubmit_product', { p_id: row.id }));
  }

  async function start() {
    const api = root.DokeSupabase?.getClient();
    if (!api) return block('Não foi possível carregar.', true);
    const ownerId = (await api.auth.getSession()).data?.session?.user?.id;
    if (ownerId) api.from('user_profiles').select('user_id,username,avatar_url').in('user_id', [ownerId]).then((found) => { seller = found.data?.[0] || null; preview(); });
    if (!ownerId) return block('Entre na sua conta para vender um produto.');
    const allowed = await api.rpc('can_sell_products', { p_user_id: ownerId });
    if (allowed.error) return block('Não foi possível conferir sua conta.', true);
    canSell = Boolean(allowed.data);
    // Sem perfil profissional ainda dá para alugar; conta pausada não anuncia nada.
    if (!canSell && (await root.KontratProfileProducts.standing(api, ownerId)).suspended) {
      return block('Seus produtos estão pausados. A equipe vai analisar.');
    }

    const categories = await api.from('product_categories').select('id,name').order('sort_order');
    if (categories.error) return block('Não foi possível carregar as categorias.', true);
    const category = form.elements.namedItem('category_id');
    (categories.data || []).forEach((item) => category.append(new Option(item.name, item.id)));

    const productId = new URLSearchParams(root.location.search).get('produto');
    if (productId) {
      const result = await api.from('products').select(columns).eq('seller_id', ownerId).eq('id', productId);
      row = result.data?.[0];
      if (!row || row.review_status === 'removed') return block('Este produto não pode ser editado.');
      if (row.mode !== 'rent' && !canSell) return block('Para vender, seu perfil profissional precisa estar ativo.');
      find('[data-product-title]').textContent = row.mode === 'rent' ? 'Editar aluguel' : 'Editar produto';
      find('[data-product-mode]').hidden = true;
      form.elements.namedItem('mode').value = row.mode || 'sale';
      const asText = (value) => (Number.isInteger(value) ? (value / 100).toFixed(2).replace('.', ',') : '');
      form.elements.namedItem('rental_day').value = asText(row.rental_day_cents);
      form.elements.namedItem('rental_week').value = asText(row.rental_week_cents);
      form.elements.namedItem('rental_month').value = asText(row.rental_month_cents);
      form.elements.namedItem('rental_deposit').value = asText(row.rental_deposit_cents);
      ['name', 'description', 'category_id', 'city', 'state', 'district'].forEach((name) => {
        form.elements.namedItem(name).value = row[name] || '';
      });
      form.elements.namedItem('discount').value = row.discount_percent || '';
      if (row.review_reason && returned()) {
        const note = find('[data-product-review]');
        note.textContent = 'O que ajustar: ' + row.review_reason;
        note.hidden = false;
      }
      form.elements.namedItem('offers_pickup').checked = row.offers_pickup;
      form.elements.namedItem('offers_delivery').checked = row.offers_delivery;
      form.elements.namedItem('delivery_fee').value = row.delivery_fee_cents ? (row.delivery_fee_cents / 100).toFixed(2).replace('.', ',') : '';
      if (row.mode !== 'rent') [...row.product_variants].sort(bySort).forEach(variantRow);
      const media = [...row.product_media].sort(bySort);
      const signed = media.length ? await api.storage.from(bucket).createSignedUrls(media.map((m) => pathOf(ownerId, m.id)), 3600) : { data: [] };
      const urls = new Map((signed.data || []).map((file) => [file.path, file.signedUrl]));
      saved = media.map((m) => ({ id: m.id, url: urls.get(pathOf(ownerId, m.id)) || '' }));
    } else {
      variantRow();
      // Produto novo começa com a cidade do endereço salvo; o que a pessoa escrever fica.
      root.Doke?.services?.postalCode?.accountAddress?.().then((address) => {
        ['city', 'state', 'district'].forEach((name) => {
          const field = form.elements.namedItem(name);
          if (address?.[name] && !field.value) field.value = address[name];
        });
      });
      if (new URLSearchParams(root.location.search).get('tipo') === 'aluguel') form.elements.namedItem('mode').value = 'rent';
      if (!canSell) {
        form.elements.namedItem('mode').value = 'rent';
        find('[data-product-mode] [data-mode="sale"]').disabled = true;
        find('[data-mode-note]').hidden = false;
      }
    }
    // Quem só aluga não tem a lista de produtos no perfil profissional.
    if (!canSell) {
      const exit = find('[data-step-exit]');
      exit.href = 'produtos.html';
      exit.textContent = 'Voltar à loja';
    }
    const after = () => (canSell ? back : createdId || row ? products.productPage(createdId || row.id) : 'produtos.html');
    submitDialog = root.KontratSubmitDialog.create(form.parentElement, {
      href: canSell ? back : 'produtos.html', onClose: () => root.location.assign(after()),
      ...(!canSell && { action: 'Ver anúncio', onAction: () => root.location.assign(after()) })
    });
    find('[data-product-mode]').addEventListener('click', (event) => {
      const chosenMode = event.target.closest('[data-mode]');
      if (!chosenMode || chosenMode.disabled) return;
      form.elements.namedItem('mode').value = chosenMode.dataset.mode;
      preview();
    });

    // O mesmo sinal que o Anunciar serviço usa para mostrar o formulário.
    ready();
    document.documentElement.dataset.professionalAccessState = 'allowed';
    document.querySelectorAll('[data-post-service-guard-ready]').forEach((element) => { element.hidden = false; });
    root.DokeLiteSelect?.enhance(category);
    drawPhotos();
    show(1);
    back_.addEventListener('click', () => show(step - 1));

    form.addEventListener('input', preview);
    form.addEventListener('change', preview);
    picker.addEventListener('change', () => {
      [...picker.files].forEach((file) => {
        if (photos().length < 8) chosen.push({ file, url: URL.createObjectURL(file) });
      });
      status.textContent = photos().length === 8 ? 'São no máximo 8 fotos.' : '';
      picker.value = '';
      drawPhotos();
      preview();
    });
    find('[data-product-add-variant]').addEventListener('click', () => {
      if (variants.children.length < 30) { variantRow(); preview(); }
    });

    // Continuar e Publicar são o mesmo botão: Enter também avança.
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (next.disabled) return;
      const data = readData();
      const list = renting() ? [] : readVariants();
      const found = problem(data, list);
      if (found && (found[0] <= step)) {
        show(found[0]);
        const error = find('[data-step-error="' + found[0] + '"]');
        error.textContent = found[1];
        error.hidden = false;
        return found[2].focus();
      }
      if (step < 4) return show(step + 1);
      sending(renting() ? 'Enviando o item…' : 'Enviando o produto…');
      next.disabled = true;
      back_.disabled = true;
      try {
        if (row) await update(api, ownerId, data, list);
        else await create(api, ownerId, data, list);
        root.DokeFormAutosave?.clear(form);
        // Uma edição pequena continua aprovada; o banco diz em que estado ficou.
        const state = row ? (await api.from('products').select('review_status').eq('id', row.id)).data?.[0]?.review_status : 'pending';
        const thing = renting() ? 'Item' : 'Produto';
        if (state === 'approved') submitDialog.success('Alterações salvas', 'O ' + thing.toLowerCase() + ' continua na loja.');
        else submitDialog.success(thing + ' enviado para análise', 'Ele aparece na loja somente depois da aprovação.');
      } catch (error) {
        console.warn('[KontratProducts:save]', error);
        submitDialog.hide();
        // Numa edição parte pode ter sido salva: recarregar mostra o que o banco tem.
        status.textContent = error.message === STOCK_CHANGED ? 'Uma venda mudou a quantidade enquanto você editava. Atualize a página e confira.'
          : row ? 'Parte pode não ter sido salva. Atualize a página e confira.'
          : 'Não foi possível salvar. Confira os campos e as fotos (até 5 MB cada).';
        next.disabled = Boolean(row);
        back_.disabled = false;
      }
    });
  }

  find('[data-product-retry]').addEventListener('click', () => root.location.reload());
  start().catch((error) => {
    console.warn('[KontratProducts:start]', error);
    block('Não foi possível abrir o formulário.', true);
  });
})(window);
