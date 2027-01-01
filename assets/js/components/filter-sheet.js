/* Janela "Refinar busca", a mesma na Loja e no Início: sobe de baixo no celular, com categorias em botões,
   listas, caixas de marcar, Aplicar e Limpar. Quem abre diz o que aparece e o que fazer com a escolha. */
(() => {
  if (window.KontratFilterSheet) return;

  const CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>';

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  /* chips [{ id, name, on }]; multi deixa marcar várias; selects [{ name, label, options: [[valor, texto]], value }];
     checks [{ name, label, on }]. Sem onClear, Limpar vale como aplicar sem nada escolhido. */
  function open({ parent, chips = [], multi = false, selects = [], checks = [], onSelect, onApply, onClear }) {
    const dialog = node('dialog', 'doke-system-dialog filter-sheet');
    dialog.setAttribute('data-filter-sheet', '');
    dialog.setAttribute('aria-labelledby', 'kontrat-filter-sheet');
    dialog.innerHTML = '<form class="doke-system-dialog__surface" method="dialog">'
      + '<header class="doke-system-dialog__header"><h2 class="doke-system-dialog__title" id="kontrat-filter-sheet" tabindex="-1" autofocus>Refinar busca</h2>'
      + '<button class="doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" aria-label="Fechar" data-close>' + CLOSE + '</button></header>'
      + '<fieldset class="filter-sheet__categories"><legend>Categorias</legend><div data-chips></div></fieldset>'
      + '<div data-selects></div><div data-checks></div>'
      + '<footer class="filter-sheet__actions"><button class="doke-btn doke-btn--primary" type="submit">Aplicar</button>'
      + '<button class="doke-btn doke-btn--tonal" type="button" data-clear>Limpar</button></footer></form>';
    const form = dialog.querySelector('form');
    const chipBox = form.querySelector('[data-chips]');
    chipBox.parentElement.hidden = !chips.length;
    chipBox.append(...chips.map((item) => {
      const chip = node('button', 'filter-sheet__chip', item.name);
      chip.type = 'button';
      chip.value = item.id;
      chip.setAttribute('aria-pressed', String(Boolean(item.on)));
      return chip;
    }));
    // Tocar de novo na marcada desmarca.
    chipBox.addEventListener('click', (event) => {
      const chip = event.target.closest('button');
      if (!chip) return;
      const on = chip.getAttribute('aria-pressed') !== 'true';
      if (!multi) chipBox.querySelectorAll('button').forEach((other) => other.setAttribute('aria-pressed', 'false'));
      chip.setAttribute('aria-pressed', String(on));
    });

    const sheet = {
      options(name, list, chosen = '') {
        const select = form.elements[name];
        const first = selects.find((item) => item.name === name).options[0];
        const all = [first, ...list.filter(([value]) => value !== first[0])];
        select.replaceChildren(...all.map(([value, label]) => new Option(label, value)));
        select.value = all.some(([value]) => value === chosen) ? chosen : first[0];
        window.DokeUiSelect?.refresh(dialog);
      },
      values: () => Object.fromEntries(selects.map(({ name }) => [name, form.elements[name].value]))
    };

    const selectBox = form.querySelector('[data-selects]');
    selects.forEach(({ name, label, options, value }) => {
      const field = node('label', 'filter-sheet__field');
      const select = node('select');
      select.name = name;
      select.setAttribute('data-ui-select', '');
      select.append(...options.map(([option, text]) => new Option(text, option)));
      select.value = options.some(([option]) => option === value) ? value : options[0][0];
      select.addEventListener('change', () => onSelect?.(name, sheet));
      field.append(node('span', '', label), select);
      selectBox.append(field);
    });
    form.querySelector('[data-checks]').append(...checks.map((item) => {
      const field = node('label', 'filter-sheet__check');
      const input = node('input', 'doke-checkbox');
      input.type = 'checkbox';
      input.name = item.name;
      input.checked = Boolean(item.on);
      field.append(input, node('span', '', item.label));
      return field;
    }));

    const result = () => ({
      chips: [...chipBox.querySelectorAll('[aria-pressed="true"]')].map((chip) => chip.value),
      values: sheet.values(),
      checks: checks.map((item) => item.name).filter((name) => form.elements[name].checked)
    });
    form.addEventListener('submit', (event) => { event.preventDefault(); dialog.close(); onApply(result()); });
    form.querySelector('[data-close]').addEventListener('click', () => dialog.close());
    form.querySelector('[data-clear]').addEventListener('click', () => {
      chipBox.querySelectorAll('button').forEach((chip) => chip.setAttribute('aria-pressed', 'false'));
      checks.forEach(({ name }) => { form.elements[name].checked = false; });
      selects.forEach(({ name, options }) => { form.elements[name].value = options[0][0]; });
      window.DokeUiSelect?.refresh(dialog);
      if (onClear) onClear(sheet);
      else { dialog.close(); onApply(result()); }
    });
    dialog.addEventListener('close', () => dialog.remove());
    parent.append(dialog);
    window.DokeUiSelect?.refresh(dialog);
    dialog.showModal();
    return sheet;
  }

  window.KontratFilterSheet = Object.freeze({ open });
})();
