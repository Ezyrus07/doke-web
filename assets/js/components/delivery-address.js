// Endereço de entrega: o mesmo cartão e formulário no carrinho e em Configurações.
// delivery_addresses tem o endereço em uso; saved_addresses, os outros. O banco só mostra e grava os da própria conta.
(function (root) {
  'use strict';
  if (root.KontratDeliveryAddress) return;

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

  function pin() {
    const icon = node('span', 'delivery-address__pin');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 21s6.5-5.7 6.5-11a6.5 6.5 0 1 0-13 0c0 5.3 6.5 11 6.5 11Z"></path><circle cx="12" cy="10" r="2.4"></circle></svg>';
    return icon;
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

  // store grava em outro lugar (um endereço a mais) e back devolve o Cancelar quando não há o que editar.
  function addressForm(api, viewer, saved, done, { start = saved, store, back } = {}) {
    const form = node('form', 'delivery-address__form');
    form.noValidate = true;
    const inputs = {};
    FIELDS.forEach(([key, label, length, autocomplete]) => {
      const wrap = node('label', 'doke-field delivery-address__field delivery-address__field--' + key);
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
    const error = node('p', 'delivery-address__error');
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const say = (text) => { error.textContent = text; error.hidden = false; };
    const save = button('primary', 'Salvar endereço');
    save.type = 'submit';
    const actions = node('div', 'delivery-address__actions');
    if (saved || back) actions.append(button('ghost', 'Cancelar', () => (back ? back() : done(saved))));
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
      const result = store ? await store(data)
        : saved ? await table.update({ ...data, updated_at: new Date().toISOString() }).eq('user_id', viewer)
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

  function summary(address, ...actions) {
    const card = node('div', 'delivery-address__saved');
    const lines = node('div', 'delivery-address__lines');
    lines.append(
      node('p', 'delivery-address__name', address.recipient),
      node('p', '', [address.street + ', ' + address.number, address.complement].filter(Boolean).join(' · ')),
      node('p', 'delivery-address__muted', address.district + ' · ' + address.city + ' - ' + address.state),
      node('p', 'delivery-address__muted', 'CEP ' + address.postal_code.replace(/^(\d{5})/, '$1-')));
    const side = node('div', 'delivery-address__choices');
    side.append(...actions);
    card.append(pin(), lines, side);
    return card;
  }

  // Os outros endereços guardados. Se o banco não responder por eles, a tela fica só com o em uso.
  async function others(api, viewer, area, use, add) {
    const result = await api.from('saved_addresses').select('*').eq('user_id', viewer).order('updated_at', { ascending: false });
    if (result.error) return;
    const error = node('p', 'delivery-address__error');
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const say = (text) => { error.textContent = text; error.hidden = false; };
    const cards = result.data.map((address) => {
      const choose = button('tonal doke-btn--sm', 'Usar este', async () => {
        choose.disabled = true;
        const done = await api.rpc('use_saved_address', { p_address: address.id });
        if (!done.error) return use(address);
        choose.disabled = false;
        say('Não foi possível trocar o endereço. Tente de novo.');
      });
      // Apagar não tem volta: pede o segundo toque no mesmo botão.
      const remove = button('ghost doke-btn--sm', 'Apagar', async () => {
        if (remove.textContent === 'Apagar') { remove.textContent = 'Apagar mesmo?'; return; }
        remove.disabled = true;
        const done = await api.from('saved_addresses').delete().eq('id', address.id);
        if (!done.error) return others(api, viewer, area, use, add);
        remove.disabled = false;
        say('Não foi possível apagar o endereço. Tente de novo.');
      });
      return summary(address, choose, remove);
    });
    area.replaceChildren(...cards, error);
    // Com mais de um na tela, diz qual vale.
    const lines = area.previousElementSibling.querySelector('.delivery-address__lines');
    lines.querySelector('.delivery-address__tag')?.remove();
    if (cards.length) lines.prepend(node('span', 'delivery-address__tag', 'Em uso'));
    if (result.data.length < 5) area.append(button('outline doke-btn--sm delivery-address__add', 'Adicionar outro endereço', add));
  }

  function box(api, viewer, saved, changed, start, modifier) {
    const card = node('section', modifier ? 'delivery-address ' + modifier : 'delivery-address');
    const title = () => node('h2', '', 'Endereço de entrega');
    const show = (address) => {
      saved = address;
      card.replaceChildren(title());
      if (!address) { card.append(addressForm(api, viewer, null, show, { start })); return; }
      changed();
      const area = node('div', 'delivery-address__others');
      card.append(summary(address, button('outline doke-btn--sm', 'Alterar',
        () => card.replaceChildren(title(), addressForm(api, viewer, saved, show)))), area);
      // Um endereço a mais entra como guardado e já passa a ser o usado.
      const store = async (data) => {
        const added = await api.from('saved_addresses').insert(data).select('id');
        return added.error ? added : api.rpc('use_saved_address', { p_address: added.data[0].id });
      };
      const add = () => card.replaceChildren(title(), addressForm(api, viewer, null, show, { store, back: () => show(saved) }));
      others(api, viewer, area, show, add).catch((failure) => console.warn('[KontratAddress]', failure));
    };
    show(saved);
    return card;
  }

  // Configurações: lê o endereço salvo uma vez por tela; se falhar, oferece tentar de novo.
  async function mount(container) {
    if (!container || container.dataset.addressState) return;
    container.dataset.addressState = 'loading';
    const bars = node('div', 'delivery-address__loading');
    bars.setAttribute('aria-label', 'Carregando o endereço');
    bars.append(node('span', 'doke-skeleton-line'), node('span', 'doke-skeleton-line'), node('span', 'doke-skeleton-line'));
    container.replaceChildren(bars);
    try {
      const api = root.DokeSupabase?.getClient();
      const viewer = api && (await api.auth.getSession()).data?.session?.user?.id;
      if (!viewer) throw new Error('DOKE_ADDRESS_SESSION');
      const result = await api.from('delivery_addresses').select('*').eq('user_id', viewer);
      if (result.error) throw result.error;
      const saved = result.data?.[0] || null;
      const start = saved ? null : await known(api, viewer).catch(() => null);
      container.replaceChildren(box(api, viewer, saved, () => {}, start, 'delivery-address--flat'));
      container.dataset.addressState = 'ready';
    } catch (failure) {
      console.warn('[KontratAddress]', failure);
      const message = node('p', 'delivery-address__error', 'Não foi possível carregar o endereço.');
      message.setAttribute('role', 'alert');
      container.replaceChildren(message, button('tonal doke-btn--sm', 'Tentar de novo', () => mount(container)));
      delete container.dataset.addressState;
    }
  }

  root.KontratDeliveryAddress = Object.freeze({ box, known, mount });
}(window));
