// "Meus produtos" no perfil; publicar e editar ficam em vender-produto.html. Quem pode publicar, ver e apagar é o banco que decide.
(function (root) {
  'use strict';
  if (root.KontratProfileProducts) return;

  const bucket = 'product-media';
  const formPage = 'vender-produto.html';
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

  const productPage = (id) => 'produto.html?id=' + id;

  // Foto, nome e preço levam à página do produto.
  function summary(row, url) {
    const link = node('a', 'profile-products__link');
    link.href = productPage(row.id);
    if (url) {
      const image = node('img');
      image.src = url;
      image.alt = '';
      image.loading = 'lazy';
      link.append(image);
    }
    const prices = row.product_variants.map((v) => v.price_cents);
    const lowest = prices.length ? Math.min(...prices) : null;
    link.append(node('strong', '', row.name),
      node('span', '', lowest === null ? 'Sem preço' : (prices.some((value) => value !== lowest) ? 'A partir de ' : '') + money(lowest)));
    return link;
  }

  const coverOf = (row) => [...row.product_media].sort(bySort)[0];

  // Endereços temporários das fotos, num pedido só.
  async function signedUrls(api, rows) {
    const paths = rows.flatMap((row) => row.product_media.map((m) => pathOf(row.seller_id, m.id)));
    const signed = paths.length ? await api.storage.from(bucket).createSignedUrls(paths, 3600) : { data: [] };
    return new Map((signed.data || []).map((file) => [file.path, file.signedUrl]));
  }

  function must(result) {
    if (result.error) throw result.error;
    return result;
  }

  async function destroy(api, ownerId, productId) {
    const media = await api.from('product_media').select('id').eq('product_id', productId);
    must(await api.from('products').delete().eq('id', productId));
    const paths = (media.data || []).map((m) => pathOf(ownerId, m.id));
    if (paths.length) await api.storage.from(bucket).remove(paths);
  }

  // Selo curto do que não está à venda normalmente: [texto, tom].
  function stateOf(row) {
    if (row.review_status === 'pending') return ['Em análise', 'warning'];
    if (row.review_status === 'rejected') return ['Recusado', 'danger'];
    if (row.review_status === 'removed') return ['Retirado pela Kontrat', 'danger'];
    if (row.paused) return ['Pausado', 'neutral'];
    return row.product_variants.every((v) => v.stock === 0) ? ['Esgotado', 'neutral'] : null;
  }

  // Menu "•••" com o padrão do site; fecha ao clicar fora ou com Esc.
  function moreMenu(name, entries) {
    const wrap = node('div', 'profile-products__menu');
    const trigger = button('doke-icon-btn doke-icon-btn--flat doke-more-button profile-products__more', '•••');
    const menu = node('div', 'doke-menu profile-products__popover');
    trigger.setAttribute('aria-label', 'Mais ações: ' + name);
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    const close = () => {
      menu.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      document.removeEventListener('click', outside, true);
      document.removeEventListener('keydown', escape);
    };
    const outside = (event) => { if (!wrap.contains(event.target)) close(); };
    const escape = (event) => { if (event.key === 'Escape') { close(); trigger.focus(); } };
    trigger.addEventListener('click', () => {
      if (!menu.hidden) return close();
      menu.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      document.addEventListener('click', outside, true);
      document.addEventListener('keydown', escape);
    });
    entries.forEach(([label, danger, action]) => {
      const item = button('doke-menu__item' + (danger ? ' doke-menu__item--danger' : ''), label, () => { close(); action(); });
      item.setAttribute('role', 'menuitem');
      menu.append(item);
    });
    wrap.append(trigger, menu);
    return wrap;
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

    // Linha compacta: foto de um lado, informações e ações do outro.
    function card(row) {
      const item = node('article', 'profile-surface-card profile-products__item');
      const cover = coverOf(row);
      const link = summary(row, cover && urls.get(pathOf(ownerId, cover.id)));
      const image = link.querySelector('img');
      if (image) {
        const photo = node('a', 'profile-products__photo');
        photo.href = link.href;
        photo.tabIndex = -1;
        photo.setAttribute('aria-hidden', 'true');
        photo.append(image);
        item.append(photo);
      }
      const info = node('div', 'profile-products__info');
      const state = stateOf(row);
      if (state) info.append(node('small', 'profile-products__state profile-products__state--' + state[1], state[0]));
      info.append(link);
      if (owner) {
        const total = row.product_variants.reduce((sum, v) => sum + v.stock, 0);
        if (total > 0) info.append(node('small', 'profile-products__note', total + ' em estoque'));
        if (row.review_status === 'rejected') info.append(node('small', 'profile-products__note', 'Edite e salve para enviar de novo.'));
      }
      if (owner && row.review_status !== 'removed') {
        const actions = node('div', 'profile-products__actions');
        actions.append(
          button('doke-btn doke-btn--tonal doke-btn--sm', 'Editar', () => root.location.assign(formPage + '?produto=' + row.id)),
          moreMenu(row.name, [
            [row.paused ? 'Voltar a vender' : 'Pausar', false, () => act(
              async () => must(await api.from('products').update({ paused: !row.paused }).eq('id', row.id)),
              'Não foi possível mudar. Tente novamente.')],
            ['Apagar', true, async () => {
              if (!await root.DokeDialog.confirm('O produto e as fotos são apagados.', { title: 'Apagar produto?', confirmText: 'Apagar', danger: true })) return;
              act(() => destroy(api, ownerId, row.id), 'Não foi possível apagar. Tente novamente.');
            }]
          ]));
        info.append(actions);
      }
      item.append(info);
      return item;
    }

    async function load() {
      const { data, error } = await api.from('products').select(columns)
        .eq('seller_id', ownerId).order('created_at', { ascending: false });
      if (error) { status.textContent = 'Não foi possível carregar os produtos.'; return; }
      // O admin enxerga tudo no banco; no perfil dos outros aparece só o que está à venda.
      const rows = owner ? data : data.filter((row) => row.review_status === 'approved' && !row.paused);
      urls = await signedUrls(api, rows);
      list.replaceChildren(...rows.map(card));
      empty.hidden = rows.length > 0;
      empty.replaceChildren(node('h3', '', owner ? 'Nenhum produto à venda' : 'Nenhum produto informado'),
        node('p', '', owner ? 'Publique o primeiro: a foto, o preço e quanto você tem.'
          : 'Os produtos deste profissional aparecem aqui.'));
    }

    if (add && owner) {
      add.disabled = false;
      add.onclick = () => root.location.assign(formPage);
    }
    await load();
  }

  root.KontratProfileProducts = Object.freeze({ mount, cents, money, bySort, pathOf, must, destroy, summary, coverOf, signedUrls, productPage, bucket, columns });
})(window);
