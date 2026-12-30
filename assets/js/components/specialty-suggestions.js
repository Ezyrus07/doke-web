// Serviços que a pessoa já concluiu viram sugestão de especialidade. Ela toca para incluir e salva como sempre.
(function (root) {
  'use strict';
  if (root.KontratSpecialtySuggestions) return;

  const same = (text) => text.trim().toLocaleLowerCase('pt-BR');

  async function render(box, input) {
    box.hidden = true;
    const api = root.DokeSupabase?.getClient();
    const viewer = (await api?.auth.getSession())?.data?.session?.user?.id;
    if (!viewer) return;
    const { data, error } = await api.from('orders').select('title').eq('professional_id', viewer).eq('status', 'completed').order('updated_at', { ascending: false }).limit(60);
    if (error) { console.warn('[KontratSpecialtySuggestions]', error); return; }
    const done = new Map();
    data.forEach(({ title }) => {
      const name = String(title || '').trim();
      // Vírgula separa uma especialidade da outra.
      if (!name || name.includes(',')) return;
      const known = done.get(same(name));
      done.set(same(name), { name: known?.name || name, times: (known?.times || 0) + 1 });
    });
    const ranked = [...done.values()].sort((a, b) => b.times - a.times).map((item) => item.name);

    const note = document.createElement('p');
    note.className = 'doke-system-dialog__message';
    note.textContent = 'Serviços que você já fez. Toque para incluir.';
    const list = document.createElement('div');
    list.className = 'specialty-suggestions__list';
    box.replaceChildren(note, list);

    function draw() {
      const current = input.value.split(',').map(same);
      const missing = ranked.filter((name) => !current.includes(same(name)) && [input.value.trim(), name].filter(Boolean).join(', ').length <= input.maxLength).slice(0, 3);
      list.replaceChildren(...missing.map((name) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'doke-btn doke-btn--tonal';
        chip.textContent = name;
        chip.addEventListener('click', () => {
          input.value = [input.value.trim().replace(/,$/, ''), name].filter(Boolean).join(', ');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          (list.querySelector('button') || input).focus();
        });
        return chip;
      }));
      box.hidden = !missing.length;
    }
    // Abrir a janela de novo troca a lista; não soma outro ouvinte.
    input.oninput = draw;
    draw();
  }

  root.KontratSpecialtySuggestions = Object.freeze({ render });
})(window);
