// "Meus itens" no perfil (à venda e para alugar); publicar e editar ficam em vender-produto.html. Quem pode publicar, ver e apagar é o banco que decide.
(function (root) {
  'use strict';
  if (root.KontratProfileProducts) return;

  const bucket = 'product-media';
  const formPage = 'vender-produto.html';
  const columns = 'id,seller_id,category_id,name,description,city,state,district,offers_pickup,offers_delivery,delivery_fee_cents,paused,review_status,updated_at,discount_percent,review_reason,mode,rental_day_cents,rental_week_cents,rental_month_cents,rental_deposit_cents,product_variants(id,label,price_cents,stock,sort_order),product_media(id,sort_order)';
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

  // Total do aluguel, igual à conta do banco (private.rental_price): semanas mais os dias que sobram, com o mês de teto.
  function rentalPrice(days, day, week, month) {
    const byWeek = week ? Math.floor(days / 7) * week + Math.min((days % 7) * day, week) : days * day;
    return month ? Math.min(byWeek, month) : byWeek;
  }

  // Preço com desconto, em centavos.
  const withDiscount = (cents, percent) => Math.round(cents * (100 - (percent || 0)) / 100);

  // Preço que se paga; com desconto, o antigo riscado e a porcentagem.
  function priceParts(cents, percent) {
    const parts = [document.createTextNode(money(withDiscount(cents, percent)))];
    if (percent) parts.push(node('s', 'product-price__was', money(cents)), node('em', 'product-price__off', '-' + percent + '%'));
    return parts;
  }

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
    const price = node('span');
    if (row.mode === 'rent') price.textContent = money(row.rental_day_cents) + ' por dia';
    else if (lowest === null) price.textContent = 'Sem preço';
    else price.append(prices.some((value) => value !== lowest) ? 'A partir de ' : '', ...priceParts(lowest, row.discount_percent));
    link.append(price, node('strong', '', row.name));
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

  const stockOf = (row) => row.product_variants.reduce((sum, v) => sum + v.stock, 0);

  // O que não está à venda normalmente, dito para quem vende: [texto, tom].
  function stateOf(row) {
    if (row.review_status === 'pending') return ['Em análise · só você vê', 'warning'];
    if (row.review_status === 'changes_requested') return ['Precisa de ajustes · edite e salve para reenviar', 'warning'];
    if (row.review_status === 'rejected') return ['Recusado · edite e salve para reenviar', 'danger'];
    if (row.review_status === 'removed') return ['Retirado pela Kontrat', 'danger'];
    if (row.paused) return ['Pausado · só você vê', 'neutral'];
    return row.mode !== 'rent' && stockOf(row) === 0 ? ['Esgotado', 'neutral'] : null;
  }

  const waysOf = (row, joiner) => [row.offers_pickup && 'Retirada', row.offers_delivery && 'entrega']
    .filter(Boolean).join(joiner).replace(/^e/, 'E');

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

  // Avisos e pausa de quem vende. O banco é quem pausa; aqui só se explica.
  async function standing(api, userId) {
    const [pause, warned] = await Promise.all([
      api.from('seller_suspensions').select('lifted_at').eq('user_id', userId),
      api.from('seller_penalties').select('created_at,lifted_at').eq('user_id', userId)
    ]);
    const since = Date.now() - 90 * 86400000;
    return {
      suspended: (pause.data || []).some((row) => !row.lifted_at),
      warnings: (warned.data || []).filter((row) => !row.lifted_at && Date.parse(row.created_at) > since).length
    };
  }

  async function mount(ownerId) {
    const section = document.getElementById('profile-products');
    const box = section?.querySelector('[data-profile-products]');
    if (!box || !ownerId || mounted.get(box) === ownerId) return;
    mounted.set(box, ownerId);

    const status = node('p', 'profile-products__status');
    status.setAttribute('role', 'status');
    const list = node('div', 'profile-products__list');
    const sides = node('div', 'profile-products__sides');
    sides.setAttribute('role', 'group');
    sides.setAttribute('aria-label', 'Tipo de item');
    sides.hidden = true;
    let side = '';
    const kindOf = (row) => row.mode === 'rent' ? 'rent' : 'sale';
    const sideButtons = [['sale', 'À venda'], ['rent', 'Para alugar']].map(([kind, label]) => {
      const chip = button('doke-btn doke-filter-chip', label, () => showSide(kind));
      chip.dataset.kind = kind;
      return chip;
    });
    sides.append(...sideButtons);
    function showSide(kind) {
      side = kind;
      sideButtons.forEach((chip) => {
        chip.setAttribute('aria-pressed', String(chip.dataset.kind === kind));
        chip.classList.toggle('is-active', chip.dataset.kind === kind);
      });
      [...list.children].forEach((item) => { item.hidden = !sides.hidden && item.dataset.kind !== kind; });
    }
    // A agenda aberta continua aberta, no mesmo mês, quando a lista se atualiza.
    const agendas = new Map();
    let requests = null;
    const empty = node('div', 'profile-surface-card doke-empty-state');
    empty.hidden = true;
    box.replaceChildren(sides, status, list, empty);

    const api = root.DokeSupabase?.getClient();
    if (!api) { status.textContent = 'Produtos indisponíveis agora.'; return; }
    const owner = (await api.auth.getSession()).data?.session?.user?.id === ownerId;
    const add = section.querySelector('[data-product-add]');
    // Para o dono, os filtros ficam no mesmo bloco do título e do botão de anunciar.
    const tools = section.querySelector('.profile-owner-section-tools');
    tools?.querySelector('.profile-products__sides')?.remove();
    if (owner && tools) tools.append(sides);
    let urls = new Map();

    async function act(task, failure) {
      status.textContent = '';
      try { await task(); await load(); } catch (error) {
        console.warn('[KontratProducts:action]', error);
        status.textContent = error?.message === 'DOKE_RENTAL_IN_PROGRESS' ? 'Há um aluguel aceito. Cancele-o antes de apagar.' : failure;
      }
    }

    // Estoque no próprio cartão. Com várias opções, o ajuste fica em Editar.
    function stockControl(row, redraw) {
      const box = node('div', 'profile-products__stock');
      box.append(node('span', 'profile-products__note', 'Estoque'));
      if (row.product_variants.length !== 1) {
        box.append(node('strong', '', String(stockOf(row))));
        return box;
      }
      const variant = row.product_variants[0];
      const value = node('strong', '', String(variant.stock));
      value.setAttribute('aria-live', 'polite');
      const steps = [['−', -1, 'Tirar uma unidade'], ['+', 1, 'Somar uma unidade']].map(([sign, delta, label]) => {
        const step = button('doke-icon-btn doke-icon-btn--flat profile-products__step', sign, async () => {
          const stock = variant.stock + delta;
          steps.forEach((other) => { other.disabled = true; });
          status.textContent = '';
          try {
            await setStock(api, variant, stock);
            variant.stock = stock;
            value.textContent = String(stock);
            redraw();
          } catch (error) {
            console.warn('[KontratProducts:stock]', error);
            if (error?.message === 'DOKE_STOCK_CHANGED') {
              const now = (await api.from('product_variants').select('stock').eq('id', variant.id)).data?.[0];
              if (now) { variant.stock = now.stock; value.textContent = String(now.stock); redraw(); }
              status.textContent = 'Uma venda mudou a quantidade. Confira.';
            } else status.textContent = 'Não foi possível mudar o estoque. Tente novamente.';
          }
          limit();
        });
        step.setAttribute('aria-label', label);
        return step;
      });
      const limit = () => { steps[0].disabled = variant.stock <= 0; steps[1].disabled = variant.stock >= 100000; };
      limit();
      box.append(steps[0], value, steps[1]);
      return box;
    }

    function card(row) {
      const item = node('article', 'profile-products__item');
      item.dataset.kind = kindOf(row);
      const cover = coverOf(row);
      const link = summary(row, cover && urls.get(pathOf(ownerId, cover.id)));
      const top = node('div', 'profile-products__top');
      const image = link.querySelector('img');
      if (image) {
        const photo = node('a', 'profile-products__photo');
        photo.href = link.href;
        photo.tabIndex = -1;
        photo.setAttribute('aria-hidden', 'true');
        photo.append(image);
        top.append(photo);
      }
      const info = node('div', 'profile-products__info');
      const state = node('small', 'profile-products__state');
      const drawState = () => {
        const current = owner ? stateOf(row) : null;
        state.hidden = !current;
        state.textContent = current ? current[0] : '';
        state.dataset.tone = current ? current[1] : '';
      };
      drawState();
      info.append(state, link, node('small', 'profile-products__note',
        [waysOf(row, ' e '), row.district || row.city].filter(Boolean).join(' · ')));
      if (owner && row.review_reason && row.review_status !== 'pending') info.append(node('small', 'profile-products__note', 'Motivo: ' + row.review_reason));
      const rental = owner && row.mode === 'rent' && row.review_status !== 'removed' && requests
        ? root.KontratRentalBox.situation(requests, row.id) : null;
      if (rental) {
        const line = node('p', 'profile-products__rental');
        // Item pausado ou em análise sem aluguel: o aviso de cima já diz tudo.
        if (rental.busy || !stateOf(row)) line.append(node('span', '', rental.text));
        if (rental.waiting) {
          const link = node('a', '', rental.waiting + (rental.waiting === 1 ? ' pedido esperando' : ' pedidos esperando'));
          link.href = 'pedidos.html?aba=vendas&tipo=alugueis';
          line.append(link);
        }
        info.append(line);
      }
      top.append(info);
      item.append(top);

      if (owner && row.review_status !== 'removed') {
        const foot = node('div', 'profile-products__actions');
        foot.append(...(row.mode === 'rent' ? [] : [stockControl(row, drawState)]),
          button('doke-btn doke-btn--tonal doke-btn--sm', 'Editar', () => root.location.assign(formPage + '?produto=' + row.id)),
          moreMenu(row.name, [
            // Só o que o público vê pode virar publicação, e só onde há a janela de publicar.
            ...(row.review_status === 'approved' && !row.paused && document.querySelector('[data-portfolio-dialog]')
              ? [['Publicar foto ou vídeo', false, () => root.DokeProfessionalPortfolio?.publishProduct({ id: row.id, name: row.name })]] : []),
            [!row.paused ? 'Pausar' : row.mode === 'rent' ? 'Voltar a alugar' : 'Voltar a vender', false, () => act(
              async () => must(await api.from('products').update({ paused: !row.paused }).eq('id', row.id)),
              'Não foi possível mudar. Tente novamente.')],
            ['Apagar', true, async () => {
              if (!await root.DokeDialog.confirm('O produto e as fotos são apagados.', { title: 'Apagar produto?', confirmText: 'Apagar', danger: true })) return;
              act(() => destroy(api, ownerId, row.id), 'Não foi possível apagar. Tente novamente.');
            }]
          ]));
        item.append(foot);
        if (rental) {
          if (!agendas.has(row.id)) agendas.set(row.id, root.KontratRentalBox.agenda(api, row.id, () => requests || []));
          const agenda = agendas.get(row.id);
          agenda.draw();
          foot.prepend(agenda.toggle);
          item.append(agenda.panel);
        }
      }
      return item;
    }

    async function load() {
      const { data, error } = await api.from('products').select(columns)
        .eq('seller_id', ownerId).order('created_at', { ascending: false });
      if (error) {
        status.textContent = '';
        empty.hidden = sides.hidden = true;
        root.KontratLoadFailed.show(list, 'Não foi possível carregar os produtos.', load);
        return;
      }
      // O admin enxerga tudo no banco; no perfil dos outros aparece só o que está à venda.
      const rows = owner ? data : data.filter((row) => row.review_status === 'approved' && !row.paused);
      urls = await signedUrls(api, rows);
      requests = null;
      if (owner && root.KontratRentalBox && rows.some((row) => row.mode === 'rent')) {
        try { requests = await root.KontratRentalBox.ownerRentals(api, ownerId); } catch (error) {
          console.warn('[KontratProducts:rentals]', error);
          status.textContent = 'Não foi possível carregar os aluguéis.';
        }
      }
      list.replaceChildren(...rows.map(card));
      const kinds = new Set(rows.map(kindOf));
      sides.hidden = kinds.size < 2;
      showSide(kinds.has(side) ? side : kinds.has('sale') ? 'sale' : 'rent');
      empty.hidden = rows.length > 0;
      empty.replaceChildren(node('h3', '', owner ? 'Nenhum item anunciado' : 'Nenhum produto informado'),
        node('p', '', owner ? 'Publique o primeiro: um produto para vender ou um item para alugar.'
          : 'Os produtos deste profissional aparecem aqui.'));
    }

    if (add && owner) {
      add.disabled = false;
      add.onclick = () => root.location.assign(formPage);
    }
    await load();
    if (owner) {
      root.KontratLiveReload?.watch(list, /^rental_/, load);
      const { suspended, warnings } = await standing(api, ownerId);
      if (suspended || warnings) list.before(node('p', 'profile-products__note', suspended
        ? 'Seus produtos e anúncios estão pausados. Eles voltam depois da análise da equipe.'
        : 'Aviso ' + warnings + ' de 3: a equipe decidiu a favor do cliente. No 3º em 90 dias, produtos e anúncios são pausados.'));
    }
  }

  async function setStock(api, variant, stock) {
    must(await api.rpc('set_product_variant_stock', {
      p_variant_id: variant.id, p_expected_stock: variant.stock, p_stock: stock
    }));
  }

  root.KontratProfileProducts = Object.freeze({ rentalPrice, standing, priceParts, withDiscount, mount, cents, money, bySort, pathOf, must, destroy, summary, coverOf, stockOf, waysOf, signedUrls, productPage, bucket, columns, setStock });
})(window);
