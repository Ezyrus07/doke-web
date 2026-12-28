// Conferência de produtos no admin: fila, o anúncio como o cliente vê e a decisão. Quem decide é o banco.
(function (root) {
  'use strict';
  const products = root.KontratProfileProducts;
  if (root.KontratAdminProducts || !products || !root.KontratProductView) return;
  const { columns, bySort, pathOf, signedUrls, priceParts } = products;

  const node = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  };
  const button = (style, text, action) => {
    const el = node('button', 'doke-btn doke-btn--' + style, text);
    el.type = 'button';
    el.addEventListener('click', action);
    return el;
  };
  const empty = (list, text) => {
    const box = node('div', 'doke-empty-state doke-empty-state--compact');
    box.append(node('p', '', text));
    list.replaceChildren(box);
  };
  const states = { pending: 'Em análise', approved: 'Na loja', changes_requested: 'Aguardando ajustes', rejected: 'Recusado', removed: 'Retirado' };

  // O banco confere a versão e a etapa antes de registrar a decisão.
  const REFUSED = {
    DOKE_PRODUCT_CHANGED: 'O anúncio mudou enquanto você olhava. Abra de novo para conferir.',
    DOKE_PRODUCT_REVIEW_STATE: 'A situação do anúncio mudou. Confira a fila atualizada.',
    DOKE_PRODUCT_INCOMPLETE: 'O anúncio está sem foto ou sem opção de preço. Peça ajustes.'
  };

  // Resumo na fila; a decisão é com o anúncio inteiro na tela.
  function card(row, person, urls, open) {
    const item = node('article', 'admin-product');
    const cover = [...row.product_media].sort(bySort)[0];
    const url = cover && urls.get(pathOf(row.seller_id, cover.id));
    const photo = node(url ? 'img' : 'span', 'admin-product__photo');
    if (url) { photo.src = url; photo.alt = 'Foto de ' + row.name; }
    const info = node('div', 'admin-product__info');
    const price = node('p', 'admin-list-item__copy', ['@' + (person?.username || 'usuário'), row.city + ', ' + row.state].join(' · ') + ' · ');
    const cheapest = Math.min(...row.product_variants.map((v) => v.price_cents));
    if (row.mode === 'rent') price.append('Aluguel · ' + products.money(row.rental_day_cents) + ' por dia · caução ' + products.money(row.rental_deposit_cents));
    else if (Number.isFinite(cheapest)) price.append(...priceParts(cheapest, row.discount_percent));
    const actions = node('div', 'admin-list-item__actions');
    actions.append(button('primary doke-btn--sm', row.review_status === 'pending' ? 'Analisar' : 'Ver anúncio', open));
    info.append(node('h3', 'admin-list-item__title', row.name), price, actions);
    item.append(photo, info);
    return item;
  }

  // Lado a lado quando cabe, para a lista não ficar comprida.
  const grid = (items) => {
    const box = node('div', 'admin-products__grid');
    box.append(...items);
    return box;
  };

  // O admin não sai do painel: o anúncio abre aqui, com a decisão em cima.
  async function analyze(api, list, row, person, urls) {
    const category = (await api.from('product_categories').select('id,name').eq('id', row.category_id)).data?.[0]?.name;
    const box = node('section', 'product-view__review');
    const actions = node('div', 'product-view__review-actions');
    box.append(node('h3', '', 'Análise do anúncio'), node('p', '', [states[row.review_status], category].filter(Boolean).join(' · ')));
    if (row.review_reason) box.append(node('p', '', 'Último motivo enviado: ' + row.review_reason));

    const decide = async (decision, title, label) => {
      let reason = null;
      if (decision !== 'approved') {
        reason = await root.DokeDialog.prompt('Quem vende recebe este texto.', '',
          { title, label: 'Motivo', required: true, minLength: 10, maxLength: 500, confirmText: label, danger: decision !== 'changes_requested' });
        if (reason === null) return;
      }
      const { error } = await api.rpc('review_product', { p_id: row.id, p_decision: decision, p_reason: reason, p_seen: row.updated_at });
      if (error) {
        const known = REFUSED[String(error.message).match(/DOKE_[A-Z_]+/)?.[0]];
        await root.DokeDialog.alert(known || 'Não foi possível concluir. Atualize a página e tente de novo.');
        if (known) await render();
        return;
      }
      await render();
    };
    const choices = row.review_status === 'approved' ? [['Retirar da loja', 'tonal', 'removed', 'Por que retirar da loja?']]
      : [['Aprovar', 'primary', 'approved'], ['Pedir ajustes', 'tonal', 'changes_requested', 'O que precisa ajustar?'],
        ['Recusar', 'ghost', 'rejected', 'Por que recusar?']];
    actions.append(...choices.map(([label, style, decision, title]) => button(style, label, () => decide(decision, title, label))));
    box.append(actions);

    const { layout, about } = root.KontratProductView.build(row, { urls, person });
    layout.classList.add('product-view--preview');
    about.classList.add('is-preview');
    layout.querySelector('.product-view__seller').inert = true;
    const back = button('ghost doke-btn--sm admin-product__back', 'Voltar à fila', render);
    list.replaceChildren(back, box, layout, about);
    back.scrollIntoView({ block: 'nearest' });
  }

  // Cada lista cresce de 50 em 50.
  const shown = { pending: 50, approved: 50 };

  async function render() {
    const list = document.querySelector('[data-admin-products]');
    const tab = document.querySelector('[data-admin-tab="products"]');
    const api = root.DokeSupabase?.getClient();
    if (!list || !api) return;
    // A aba só existe para quem pode conferir.
    const allowed = (await api.rpc('can_review_products')).data === true;
    if (tab) tab.hidden = !allowed;
    if (!allowed) return empty(list, 'Só o admin confere produtos.');
    // Na fila, quem espera há mais tempo vem primeiro; na loja, o mais novo.
    const ask = (status) => api.from('products').select(columns, { count: 'exact' }).eq('review_status', status)
      .order('created_at', { ascending: status === 'pending' }).limit(shown[status]);
    const [pending, approved] = await Promise.all([ask('pending'), ask('approved')]);
    if (pending.error || approved.error) return empty(list, 'Não foi possível carregar os produtos.');
    const count = document.querySelector('[data-admin-stat="products"]');
    const waiting = pending.count ?? pending.data.length;
    if (count) { count.textContent = String(waiting); count.hidden = !waiting; }

    const rows = [...pending.data, ...approved.data];
    const urls = rows.length ? await signedUrls(api, rows) : new Map();
    const people = rows.length ? (await api.from('user_profiles').select('user_id,username,avatar_url').in('user_id', rows.map((row) => row.seller_id))).data || [] : [];
    const items = (group) => group.map((row) => {
      const person = people.find((p) => p.user_id === row.seller_id);
      return card(row, person, urls, () => analyze(api, list, row, person, urls));
    });
    const more = (status, result) => (result.count ?? 0) > result.data.length
      ? [button('tonal doke-btn--sm', 'Mostrar mais', () => { shown[status] += 50; return render(); })] : [];
    if (pending.data.length) list.replaceChildren(grid(items(pending.data)), ...more('pending', pending));
    else empty(list, 'Nenhum produto esperando.');
    if (approved.data.length) list.append(node('h3', 'admin-panel__title', 'Na loja'), grid(items(approved.data)), ...more('approved', approved));
  }

  root.KontratAdminProducts = Object.freeze({ render });
  document.addEventListener('doke:route-ready', render);
  render();
})(window);
