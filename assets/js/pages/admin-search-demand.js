// O que as pessoas procuram e não acham: mostra que profissionais chamar. O banco só entrega à administração.
(function (root) {
  'use strict';
  if (root.KontratAdminSearchDemand) return;

  const node = (tag, className, text) => {
    const el = document.createElement(tag);
    el.className = className;
    if (text) el.textContent = text;
    return el;
  };
  const empty = (list, text) => {
    const box = node('div', 'doke-empty-state doke-empty-state--compact');
    box.append(node('p', '', text));
    list.replaceChildren(box);
  };
  const key = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  // Cada linha é de uma pessoa: o total do grupo é quanta gente procurou aquilo naquele lugar.
  function group(rows) {
    const groups = new Map();
    (rows || []).forEach((row) => {
      const what = row.query || row.category || 'Qualquer serviço';
      const city = [row.neighborhood, row.city].filter(Boolean).join(', ');
      const place = [city, row.state].filter(Boolean).join(' - ') || 'Sem lugar definido';
      const id = key(what) + '|' + key(place);
      const found = groups.get(id) || { what, place, people: new Set(), last: '' };
      found.people.add(row.user_id);
      if (String(row.created_at) > found.last) found.last = String(row.created_at);
      groups.set(id, found);
    });
    return [...groups.values()]
      .map((entry) => ({ what: entry.what, place: entry.place, total: entry.people.size, last: entry.last }))
      .sort((a, b) => b.total - a.total || b.last.localeCompare(a.last));
  }

  async function render() {
    const list = document.querySelector('[data-admin-demand]');
    if (!list) return;
    try {
      // Vindo pela navegação interna o SDK pode ainda estar chegando.
      const sdk = document.querySelector('script[src*="@supabase/supabase-js"]');
      if (!root.supabase && sdk) await new Promise((done) => {
        sdk.addEventListener('load', done, { once: true });
        sdk.addEventListener('error', done, { once: true });
      });
      const result = await root.DokeSupabase.getClient().from('search_unmet_requests')
        .select('user_id, query, category, state, city, neighborhood, created_at')
        .order('created_at', { ascending: false }).limit(500);
      if (result.error) throw result.error;
      const groups = group(result.data);
      if (!groups.length) return empty(list, 'Ninguém registrou uma procura ainda.');
      list.replaceChildren(...groups.map((entry) => {
        const card = node('article', 'admin-list-item');
        card.append(
          node('h3', 'admin-list-item__title', entry.what),
          node('p', 'admin-list-item__copy', entry.place),
          node('p', 'admin-list-item__copy', (entry.total === 1 ? '1 pessoa' : entry.total + ' pessoas')
            + ', a última em ' + new Date(entry.last).toLocaleDateString('pt-BR'))
        );
        return card;
      }));
    } catch {
      empty(list, 'Não foi possível carregar as procuras.');
    }
  }

  root.KontratAdminSearchDemand = Object.freeze({ group, render });
  if (!root.document) return;
  document.addEventListener('doke:route-ready', render);
  render();
})(window);
