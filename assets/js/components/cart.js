// Carrinho, endereço de entrega e pedido. Preço, estoque e o que está à venda são lidos do banco a cada abertura;
// ao pedir, o banco confere tudo de novo.
(function (root) {
  'use strict';

  const products = root.KontratProfileProducts;
  if (!products || root.KontratCart) return;
  const { columns, coverOf, pathOf, signedUrls, priceParts, withDiscount, money } = products;

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function button(style, text, action) {
    const element = node('button', 'doke-btn doke-btn--' + style, text);
    element.type = 'button';
    if (action) element.addEventListener('click', action);
    return element;
  }

  const changedCart = () => document.dispatchEvent(new CustomEvent('doke:cart-changed'));
  const rows = (result) => { if (result.error) throw result.error; return result.data || []; };
  const viewerId = async (api) => (await api.auth.getSession()).data?.session?.user?.id;

  // 'added', 'already' (essa opção já estava lá) ou o erro do banco.
  async function add(api, variantId) {
    const { error } = await api.from('cart_items').insert({ variant_id: variantId });
    if (!error) { changedCart(); return 'added'; }
    if (error.code === '23505') return 'already';
    throw error;
  }

  async function read(api) {
    const items = rows(await api.from('cart_items').select('variant_id,quantity,created_at').order('created_at'));
    if (!items.length) return [];
    const variants = rows(await api.from('product_variants').select('id,product_id').in('id', items.map((item) => item.variant_id)));
    const found = variants.length ? rows(await api.from('products').select(columns).in('id', variants.map((v) => v.product_id))) : [];
    return items.map((item) => {
      const link = variants.find((v) => v.id === item.variant_id);
      const row = link && found.find((product) => product.id === link.product_id);
      const variant = row?.product_variants.find((v) => v.id === item.variant_id);
      const sold = row && variant && row.review_status === 'approved' && !row.paused;
      return { ...item, row: sold ? row : null, variant: sold ? variant : null };
    });
  }

  // Aviso dentro do item, um por vez.
  function fail(info, text) {
    info.querySelector('[role="alert"]')?.remove();
    const failed = node('small', 'cart__warning', text);
    failed.setAttribute('role', 'alert');
    info.append(failed);
  }

  function line(api, item, urls, changed) {
    // O que impede o pedido fica marcado: saiu da loja ou pede mais do que há.
    const box = node('li', 'cart__item' + (!item.row || item.quantity > item.variant.stock ? ' cart__item--problem' : ''));
    const info = node('div', 'cart__info');
    const remove = button('tonal doke-btn--sm', 'Remover', async () => {
      remove.disabled = true;
      try { rows(await api.from('cart_items').delete().eq('variant_id', item.variant_id)); await changed(); }
      catch (error) {
        console.warn('[KontratCart:remove]', error);
        remove.disabled = false;
        fail(info, 'Não foi possível remover. Tente de novo.');
      }
    });
    if (!item.row) {
      info.append(node('strong', '', 'Produto indisponível'), node('small', '', 'Saiu da loja.'));
      box.append(node('span', 'cart__photo'), info, remove);
      return box;
    }
    const { row, variant } = item;
    const cover = coverOf(row);
    const url = cover && urls.get(pathOf(row.seller_id, cover.id));
    const photo = node(url ? 'img' : 'span', 'cart__photo');
    if (url) { photo.src = url; photo.alt = ''; }
    const name = node('a', 'cart__name', row.name);
    name.href = 'produto.html?id=' + row.id;
    const price = node('span', 'cart__price');
    price.append(...priceParts(variant.price_cents, row.discount_percent));
    info.append(name);
    if (row.product_variants.length > 1) info.append(node('small', '', variant.label));
    info.append(price);

    const max = Math.min(variant.stock, 99);
    const stepper = node('div', 'cart__stepper');
    stepper.setAttribute('role', 'group');
    stepper.setAttribute('aria-label', 'Quantidade de ' + row.name);
    const set = async (quantity) => {
      stepper.querySelectorAll('button').forEach((control) => { control.disabled = true; });
      const controls = [...stepper.querySelectorAll('button')];
      const was = controls.map((control, index) => index === 0 ? item.quantity <= 1 : item.quantity >= max);
      try {
        rows(await api.from('cart_items').update({ quantity }).eq('variant_id', item.variant_id));
        await changed();
      } catch (error) {
        console.warn('[KontratCart:quantity]', error);
        controls.forEach((control, index) => { control.disabled = was[index]; });
        fail(info, 'Não foi possível mudar. Tente de novo.');
      }
    };
    if (max) {
      const less = button('tonal doke-btn--sm', '−', () => set(Math.min(item.quantity - 1, max)));
      less.setAttribute('aria-label', 'Diminuir');
      less.disabled = item.quantity <= 1;
      const more = button('tonal doke-btn--sm', '+', () => set(item.quantity + 1));
      more.setAttribute('aria-label', 'Aumentar');
      more.disabled = item.quantity >= max;
      stepper.append(less, node('span', '', String(Math.min(item.quantity, max))), more);
      if (item.quantity > max) info.append(node('small', 'cart__warning', 'Só há ' + max + ' agora.'));
    } else info.append(node('small', 'cart__warning', 'Esgotado.'));
    box.append(photo, info, stepper, remove);
    return box;
  }

  const FIELDS = [
    ['recipient', 'Quem recebe', 80, 'name', 3],
    ['postal_code', 'CEP', 9, 'postal-code', 8],
    ['street', 'Rua', 120, 'address-line1', 2],
    ['number', 'Número', 20, 'off', 1],
    ['complement', 'Complemento (opcional)', 80, 'address-line2', 0],
    ['district', 'Bairro', 100, 'address-level3', 2],
    ['city', 'Cidade', 80, 'address-level2', 2],
    ['state', 'Estado (sigla)', 2, 'address-level1', 2]
  ];

  // Primeiro endereço: o formulário começa com o que a conta e o navegador já sabem. Sem isso, começa vazio.
  async function known(api, viewer) {
    const place = root.Doke?.services?.postalCode?.savedAddress?.() || {};
    const one = async (table, column, key) => (await api.from(table).select(column).eq(key, viewer)).data?.[0]?.[column];
    const [name, settings] = await Promise.all([one('user_profiles', 'display_name', 'user_id'), one('users', 'settings', 'id')]);
    return {
      recipient: name, postal_code: place.postalCode || settings?.postalCode, street: place.street, number: place.number,
      complement: place.complement, district: place.district, city: place.city, state: place.state
    };
  }

  function addressForm(api, viewer, saved, done, start = saved) {
    const form = node('form', 'cart__form');
    form.noValidate = true;
    const inputs = {};
    FIELDS.forEach(([key, label, length, autocomplete]) => {
      const wrap = node('label', 'doke-field cart__field cart__field--' + key);
      const input = node('input', 'doke-input');
      input.name = key;
      input.maxLength = length;
      input.autocomplete = autocomplete;
      if (key === 'postal_code') input.inputMode = 'numeric';
      input.value = start?.[key] || '';
      wrap.append(node('span', '', label), input);
      inputs[key] = input;
      form.append(wrap);
    });
    const error = node('p', 'cart__warning cart__form-error');
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const say = (text) => { error.textContent = text; error.hidden = false; };
    const save = button('primary', 'Salvar endereço');
    save.type = 'submit';
    const actions = node('div', 'cart__form-actions');
    if (saved) actions.append(button('ghost', 'Cancelar', () => done(saved)));
    actions.append(save);
    form.append(error, actions);

    // O CEP completa rua, bairro e cidade; o que a pessoa escreveu fica.
    const filled = { ...saved };
    const complete = async (typing) => {
      const cep = inputs.postal_code.value.replace(/\D/g, '');
      const service = root.Doke?.services?.postalCode;
      if (cep.length !== 8 || !service) return;
      try {
        const found = await service.lookup(cep);
        if (inputs.postal_code.value.replace(/\D/g, '') !== cep) return;
        [['street', found.street], ['district', found.neighborhood], ['city', found.city], ['state', found.state]]
          .forEach(([key, value]) => {
            const current = inputs[key].value;
            if (value && (!current || current === filled[key])) inputs[key].value = filled[key] = value;
          });
        error.hidden = true;
        // O foco só anda quando foi a pessoa que digitou o CEP.
        if (typing && (!form.contains(document.activeElement) || document.activeElement === inputs.postal_code)) inputs.number.focus();
      } catch (failure) { if (inputs.postal_code.value.replace(/\D/g, '') === cep) say(failure.message); }
    };
    inputs.postal_code.addEventListener('input', () => complete(true));
    // CEP que já veio preenchido completa a rua sozinho.
    if (!saved && !inputs.street.value) complete(false);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = {};
      for (const [key, label, , , min] of FIELDS) {
        let value = inputs[key].value.trim();
        if (key === 'postal_code') value = value.replace(/\D/g, '');
        if (key === 'state') value = value.toUpperCase();
        if (value.length < min || (key === 'state' && !/^[A-Z]{2}$/.test(value))) {
          say('Confira o campo "' + label + '".');
          inputs[key].focus();
          return;
        }
        data[key] = value || null;
      }
      error.hidden = true;
      save.disabled = true;
      // Sem upsert: a linha é uma por pessoa, então grava por cima quando já existe.
      const table = api.from('delivery_addresses');
      const result = saved ? await table.update({ ...data, updated_at: new Date().toISOString() }).eq('user_id', viewer)
        : await table.insert(data);
      if (result.error) {
        console.warn('[KontratCart:address]', result.error);
        save.disabled = false;
        say('Não foi possível salvar o endereço. Atualize a página e confira.');
        return;
      }
      done(data);
    });
    return form;
  }

  function addressBox(api, viewer, saved, changed, start) {
    const box = node('section', 'cart__card');
    const show = (address) => {
      saved = address;
      box.replaceChildren(node('h2', '', 'Endereço de entrega'));
      if (!address) { box.append(addressForm(api, viewer, null, show, start)); return; }
      changed();
      const cep = address.postal_code.replace(/^(\d{5})/, '$1-');
      box.append(
        node('p', '', address.recipient),
        node('p', 'cart__muted', [address.street + ', ' + address.number, address.complement, address.district].filter(Boolean).join(' · ')),
        node('p', 'cart__muted', address.city + ', ' + address.state + ' · ' + cep),
        button('tonal doke-btn--sm', 'Alterar', () => box.replaceChildren(node('h2', '', 'Endereço de entrega'), addressForm(api, viewer, saved, show))));
    };
    show(saved);
    return box;
  }

  function empty(text, href, label) {
    const box = node('div', 'doke-empty-state');
    const link = node('a', 'doke-btn doke-btn--primary', label);
    link.href = href;
    box.append(node('h3', '', text), link);
    return box;
  }

  const FAILURES = {
    DOKE_CART_CHANGED: 'O carrinho mudou. Confira os itens e o total antes de pedir de novo.',
    DOKE_ORDER_TOTAL_LIMIT: 'O total excede o limite de um pedido. Ajuste as quantidades.',
    DOKE_CART_UNAVAILABLE: 'Um item saiu da loja ou acabou. Confira o carrinho.',
    DOKE_DELIVERY_OUT_OF_AREA: 'A entrega é só na cidade de quem vende. Escolha retirar ou use outro endereço.',
    DOKE_ADDRESS_REQUIRED: 'Salve o endereço de entrega primeiro.',
    DOKE_ORDER_METHOD_UNAVAILABLE: 'Os itens de um vendedor não têm a mesma forma de entrega. Peça um de cada vez.',
    DOKE_ORDER_LIMIT: 'Você tem muitos pedidos abertos. Cancele algum para pedir outro.'
  };
  const go = (address) => { if (root.DokeNavigate) root.DokeNavigate(address); else root.location.assign(address); };

  // Enquanto o banco responde, o desenho do carrinho já ocupa o lugar: itens de um lado, total do outro.
  function skeleton() {
    const bar = (name) => node('span', 'doke-skeleton-line cart-skeleton__' + name);
    const layout = node('div', 'cart');
    layout.setAttribute('aria-busy', 'true');
    const list = node('ul', 'cart__list');
    for (let index = 0; index < 2; index += 1) {
      const item = node('li', 'cart__item');
      const info = node('div', 'cart__info');
      info.append(bar('name'), bar('price'));
      item.append(bar('photo'), info, bar('stepper'), bar('remove'));
      list.append(item);
    }
    const side = node('div', 'cart__side');
    const summary = node('section', 'cart__card');
    summary.append(bar('total'), bar('text'), bar('button'));
    side.append(summary);
    side.setAttribute('aria-hidden', 'true');
    list.setAttribute('aria-hidden', 'true');
    layout.append(node('span', 'sr-only', 'Carregando o carrinho…'), list, side);
    return layout;
  }

  async function render(container, api) {
    container.replaceChildren(skeleton());
    const viewer = await viewerId(api);
    if (!viewer) { container.replaceChildren(empty('Entre para ver o seu carrinho', 'auth/login.html?next=' + encodeURIComponent(root.location.pathname + root.location.search), 'Entrar')); return; }
    const saved = rows(await api.from('delivery_addresses').select('*').eq('user_id', viewer))[0] || null;
    const list = node('ul', 'cart__list');
    const summary = node('section', 'cart__card cart__summary');
    let hasAddress = Boolean(saved);
    const start = saved ? null : await known(api, viewer).catch(() => null);
    const address = addressBox(api, viewer, saved, () => { hasAddress = true; }, start);
    // `chosen` é o que a pessoa marcou; `pickup` é o que vale para os itens de agora.
    const chosen = new Set();
    const pickup = new Set();
    const names = new Map();
    let problem = '';
    // Refaz a conta quando a forma de receber muda.
    let recount = () => {};
    // Um vendedor faz uma entrega só: vale o maior valor entre os itens dele.
    const feeOf = (sold) => Math.max(0, ...sold.map((row) => row.delivery_fee_cents || 0));

    // Como receber de cada vendedor: só há escolha quando todos os itens dele permitem as duas formas.
    function way(seller, sold, alone) {
      const who = names.get(seller) ? '@' + names.get(seller) : 'o vendedor';
      const delivers = sold.every((row) => row.offers_delivery), picks = sold.every((row) => row.offers_pickup);
      const box = node('fieldset', 'cart__way');
      // Com um vendedor só, o nome já está em cima da lista.
      box.append(node('legend', '', alone ? 'Como receber' : 'De ' + who));
      if (!delivers || (picks && chosen.has(seller))) pickup.add(seller); else pickup.delete(seller);
      const fee = feeOf(sold);
      const delivery = 'Entrega na cidade (' + (fee ? money(fee) : 'grátis') + ')';
      if (delivers && picks) {
        [['delivery', delivery], ['pickup', 'Retirar']].forEach(([value, label]) => {
          const option = node('label', 'cart__way-option');
          const input = node('input');
          input.type = 'radio';
          input.name = 'way-' + seller;
          input.checked = (value === 'pickup') === pickup.has(seller);
          input.addEventListener('change', () => {
            [chosen, pickup].forEach((set) => (value === 'pickup' ? set.add(seller) : set.delete(seller)));
            recount();
          });
          option.append(input, node('span', '', label));
          box.append(option);
        });
      } else box.append(node('p', 'cart__muted', delivers ? delivery : picks ? 'Só retirada' : 'Formas de entrega diferentes: peça um item de cada vez.'));
      return box;
    }

    // Mudar um item redesenha só a lista e o total; o endereço digitado continua lá.
    async function refresh() {
      const items = await read(api);
      changedCart();
      if (!items.length) { container.replaceChildren(empty('Seu carrinho está vazio', 'produtos.html', 'Ver produtos')); return; }
      const found = items.filter((item) => item.row);
      const urls = found.length ? await signedUrls(api, found.map((item) => item.row)) : new Map();
      const total = found.reduce((sum, item) => sum
        + withDiscount(item.variant.price_cents, item.row.discount_percent) * Math.min(item.quantity, item.variant.stock), 0);
      const amount = node('div');
      const sellers = [...new Set(found.map((item) => item.row.seller_id))];
      const unknown = sellers.filter((id) => !names.has(id));
      if (unknown.length) rows(await api.from('user_profiles').select('user_id,username').in('user_id', unknown))
        .forEach((person) => names.set(person.user_id, person.username));
      const draw = (item) => line(api, item, urls, refresh);
      list.replaceChildren(...sellers.flatMap((id) => [
        node('li', 'cart__seller', names.get(id) ? '@' + names.get(id) : 'Vendedor'),
        ...found.filter((item) => item.row.seller_id === id).map(draw)
      ]), ...items.filter((item) => !item.row).map(draw));
      const note = node('p', 'cart__warning');
      note.setAttribute('role', 'alert');
      note.textContent = problem;
      note.hidden = !problem;
      const say = (text) => { note.textContent = text; note.hidden = false; };
      // Item fora da loja ou acima do estoque impede o pedido: o banco recusaria.
      const blocked = items.some((item) => !item.row || item.quantity > item.variant.stock);
      const finish = button('primary', 'Fazer pedido', async () => {
        const mine = delivered();
        if (mine.length && !hasAddress) { say('Salve o endereço de entrega primeiro.'); return; }
        finish.disabled = true;
        if (root.KontratCpf && !(await root.KontratCpf.ensure())) { finish.disabled = false; return; }
        note.hidden = true;
        problem = '';
        const orders = 'produtos.html?ver=pedidos';
        const sending = root.KontratSubmitDialog?.create(container,
          { href: orders, action: 'Ver meu pedido', onAction: () => go(orders), onClose: () => go(orders) });
        sending?.pending('Enviando o pedido…', 'Não feche a página.');
        const checkout = {
          items: found.map(({ variant, quantity, row }) => [
            variant.id, quantity, withDiscount(variant.price_cents, row.discount_percent)
          ]).sort(([left], [right]) => left.localeCompare(right)),
          shipping: Object.fromEntries(sellers.map((id) => [id, pickup.has(id)
            ? ['pickup', 0] : ['delivery', feeOf(soldBy(id))]]))
        };
        const { error } = await api.rpc('create_product_orders', { p_checkout: checkout });
        if (!error) {
          changedCart();
          if (!sending) { go(orders); return; }
          sending.success(sellers.length > 1 ? 'Pedidos enviados! 🎉' : 'Pedido enviado! 🎉',
            'Quem vende já foi avisado.');
          return;
        }
        sending?.hide();
        console.warn('[KontratCart:order]', error);
        problem = FAILURES[String(error.message).match(/DOKE_[A-Z_]+/)?.[0]] || 'Não foi possível fazer o pedido. Confira em "Meus pedidos" antes de tentar de novo.';
        await refresh();
      });
      finish.disabled = blocked;
      const soldBy = (id) => found.filter((item) => item.row.seller_id === id).map((item) => item.row);
      const delivered = () => sellers.filter((id) => !pickup.has(id) && soldBy(id).some((row) => row.offers_delivery));
      const shipping = () => delivered().reduce((sum, id) => sum + feeOf(soldBy(id)), 0);
      recount = () => {
        const row = (label, value, name) => {
          const line = node('p', name);
          line.append(node('span', '', label), node('strong', '', money(value)));
          return line;
        };
        const extra = shipping();
        amount.replaceChildren(...(extra ? [row('Produtos', total, 'cart__subtotal'), row('Entrega', extra, 'cart__subtotal')] : []),
          row(extra ? 'Total' : 'Produtos', total + extra, 'cart__total'));
      };
      summary.replaceChildren(amount, ...sellers.map((id) => way(id, found.filter((item) => item.row.seller_id === id).map((item) => item.row), sellers.length === 1)),
        node('p', 'cart__muted', sellers.length > 1 ? 'Sai um pedido para cada vendedor. O pagamento pelo site ainda está sendo preparado.'
          : 'O pagamento pelo site ainda está sendo preparado.'), note, finish);
      recount();
      if (blocked) summary.append(node('p', 'cart__muted', 'Ajuste os itens em vermelho para pedir.'));
      if (!list.isConnected) {
        const layout = node('div', 'cart');
        const side = node('div', 'cart__side');
        // O endereço vem antes do total: o botão de pedir é o último passo.
        side.append(address, summary);
        layout.append(list, side);
        container.replaceChildren(layout);
      }
    }
    await refresh();
  }

  root.KontratCart = Object.freeze({ add, render });
})(window);
