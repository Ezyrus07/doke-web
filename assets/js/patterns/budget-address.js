(() => {
  if (window.KontratBudgetAddress) return;

  function mount(root, { read, save, onSubmit, approximate = false, city = "", state = "", lock = () => {}, unlock = () => {} }) {
    const fields = [
      [["titulo", "Nome do endereço"], ["bairro", "Bairro"]],
      [["rua", "Rua"], ["numero", "Número"]],
      [["cidade", "Cidade"], ["uf", "UF"]],
      [["complemento", "Complemento", false], ["referencia", "Referência", false]],
      [["cep", "CEP", false]]
    ];
    const locationFields = approximate
      ? [[["bairro", "Bairro"], ["cep", "CEP", false]], [["cidade", "Cidade"], ["uf", "UF"]]]
      : fields;
    const rows = locationFields.map(pair => `<div class="doke-system-dialog__row">${pair.map(([name, label, required = true]) =>
      `<label class="doke-system-dialog__field doke-field"><span>${label}</span><input class="doke-input" name="${name}"${required ? ' required' : ''}${name === 'uf' ? ' maxlength="2"' : ''}${name === 'titulo' ? ' autofocus' : ''}></label>`
    ).join('')}</div>`).join('');
    const dialog = document.createElement("dialog");
    dialog.className = "doke-system-dialog";
    dialog.dataset.addressModal = "";
    dialog.setAttribute("aria-label", "Endereço do atendimento");
    dialog.innerHTML = `
      <form class="doke-system-dialog__surface doke-system-dialog__surface--wide" data-address-form>
        <header class="doke-system-dialog__header">
          <h2 class="doke-system-dialog__title">Endereço do atendimento</h2>
          <button class="doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-close-address-modal aria-label="Fechar">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"></path></svg>
          </button>
        </header>
        <p class="doke-system-dialog__message">Use um endereço salvo ou ajuste os dados para este orçamento.</p>
        ${rows}
        ${approximate ? "" : `<label class="doke-system-dialog__check"><input class="doke-checkbox" name="padrao" type="checkbox" checked>Salvar como endereço padrão</label>`}
        <footer class="doke-system-dialog__actions">
          <button class="doke-btn doke-btn--outline" type="button" data-close-address-modal>Cancelar</button>
          <button class="doke-btn doke-btn--primary doke-btn--pill" type="submit">Salvar endereço</button>
        </footer>
      </form>`;
    root.appendChild(dialog);
    const form = dialog.querySelector("form");
    const buttons = [...root.querySelectorAll("[data-open-address-modal]")];
    let opener;
    function open(event) {
      if (dialog.open) return;
      const current = document.activeElement;
      opener = event?.currentTarget || (root.contains(current) && current !== root ? current : buttons[0]);
      const address = read() || { cidade: city, uf: state };
      form.reset();
      for (const [name] of locationFields.flat()) form.elements.namedItem(name).value = address[name] || "";
      lock();
      dialog.showModal();
      if (buttons.includes(opener)) opener.setAttribute("aria-expanded", "true");
    }
    buttons.forEach(button => {
      button.setAttribute("aria-haspopup", "dialog");
      button.setAttribute("aria-expanded", "false");
      button.addEventListener("click", open);
    });
    dialog.querySelectorAll("[data-close-address-modal]").forEach(button => button.addEventListener("click", () => dialog.close()));
    dialog.addEventListener("close", () => {
      unlock();
      if (buttons.includes(opener)) opener.setAttribute("aria-expanded", "false");
      if (opener?.isConnected) opener.focus({ preventScroll: true });
      opener = null;
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      onSubmit();
      const data = new FormData(form);
      const address = Object.fromEntries(locationFields.flat().map(([name]) => [name, String(data.get(name) || "")]));
      address.titulo ||= "Endereço salvo";
      address.cidade ||= city;
      address.uf = (address.uf || state).toUpperCase();
      save(address, data.has("padrao"));
      dialog.close();
    });
    return { open };
  }

  async function prefillLocation({ read, save, readStored }) {
    const session = window.Doke?.session;
    const owner = session?.getCurrentUser?.()?.id;
    if (!owner) return;

    // O que está no aparelho só vale para o dono; o da conta vale em qualquer aparelho.
    const mine = window.localStorage.getItem('doke.address-owner.v1') === owner;
    const stored = mine ? readStored() : null;
    const postal = window.Doke?.services?.postalCode;
    const account = stored ? null : await postal?.accountAddress?.();
    if (session.getCurrentUser()?.id !== owner) return;
    const profile = account || (mine ? postal?.savedAddress?.() : null);
    const initial = stored || (profile?.postalCode || profile?.city ? {
      cep: profile.postalCode, rua: profile.street, numero: profile.number, complemento: profile.complement,
      bairro: profile.district, cidade: profile.city, uf: profile.state
    } : null);
    if (read() || !initial) return;
    save(initial);

    if (!initial.cep || initial.bairro || typeof postal?.lookup !== 'function') return;
    try {
      const result = await postal.lookup(initial.cep);
      if (read() !== initial || session.getCurrentUser()?.id !== owner) return;
      save({
        ...initial,
        rua: initial.rua || result.street,
        bairro: initial.bairro || result.neighborhood,
        cidade: initial.cidade || result.city,
        uf: initial.uf || result.state
      });
    } catch {
      // A pessoa pode preencher a localização manualmente se o CEP estiver indisponível.
    }
  }

  window.KontratBudgetAddress = Object.freeze({ mount, prefillLocation });
})();
