/* Etiquetas de confiança do profissional, no perfil e no anúncio. Só dados do banco (projeção pública);
   o que a pessoa ainda não tem não aparece. Cada página pede apenas o que ainda não mostra. */
(function (root) {
  'use strict';

  function describe(row, parts) {
    const jobs = Number(row.completed_orders_count) || 0;
    const reviews = Number(row.reviews_count) || 0;
    const since = row.created_at ? new Date(row.created_at) : null;
    // "Novo" só para quem ainda não tem serviço nem avaliação; aí a data não acrescenta nada.
    const fresh = parts.includes('jobs') && !jobs && !reviews;
    if (fresh) parts = parts.filter((part) => part !== 'since');
    const texts = {
      verified: row.verification_status === 'verified' ? 'Identidade verificada' : '',
      jobs: jobs ? `${jobs} ${jobs === 1 ? 'serviço concluído' : 'serviços concluídos'}` : fresh ? 'Novo na Kontrat' : '',
      rating: reviews
        ? `${Number(row.average_rating).toFixed(1).replace('.', ',')} · ${reviews} ${reviews === 1 ? 'avaliação' : 'avaliações'}`
        : '',
      since: since && !Number.isNaN(since.getTime())
        ? `Desde ${since.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}`
        : ''
    };
    return parts.map((part) => texts[part]).filter(Boolean);
  }

  // Cor da reputação no contorno da foto: vem da média das avaliações. Com menos de três não há cor,
  // para uma nota só não marcar ninguém de ruim nem de ótimo.
  const LEVELS = ['Ruim', 'Regular', 'Boa', 'Muito boa', 'Ótima'];
  function level(row) {
    if ((Number(row.reviews_count) || 0) < 3) return 0;
    const average = Number(row.average_rating) || 0;
    return average >= 4.5 ? 5 : average >= 4 ? 4 : average >= 3 ? 3 : average >= 2 ? 2 : 1;
  }

  const tag = (html, extra = '') => `<span class="kontrat-trust-tag"${extra}>${html}</span>`;

  // Uma etiqueta por informação; só textos e números daqui, nada escrito por usuário.
  // O nível vem escrito, para não depender da cor.
  function tags(row, parts) {
    const on = level(row);
    const list = describe(row, parts).map((text) => {
      if (!/avalia/.test(text)) return tag(text);
      const [score, count] = text.split(' · ');
      const filled = Math.round(Number(row.average_rating) * 20);
      return `<span class="kontrat-trust-tag kontrat-trust-tag--rating"><span class="kontrat-trust-stars" style="--trust-score:${filled}%" aria-hidden="true">★★★★★</span><b>${score}</b> ${count}</span>`;
    });
    // A nota vem na frente, numa linha só dela; a reputação e a data ficam logo abaixo.
    const rating = list.findIndex((html) => html.includes('--rating'));
    if (on) list.splice(rating + 1, 0, tag(`Reputação ${LEVELS[on - 1].toLowerCase()}`, ` data-reputation="${on}"`));
    return list.join('');
  }

  // Nos números do perfil a nota é um número como os outros; tocar abre as avaliações.
  function stat(row) {
    const [score, count] = (describe(row, ['rating'])[0] || '').split(' · ');
    return score ? `<dt>${count}</dt><dd>${score}</dd><a class="doke-action-button" href="#profile-reviews" data-profile-area aria-label="Ver avaliações"></a>` : '';
  }

  // Uma leitura por profissional; falha ou linha que não se pode ver não ficam guardadas.
  const reads = new Map();
  function load(userId) {
    const id = String(userId || '');
    const client = root.DokeSupabase?.getClient?.();
    if (!client || !/^[0-9a-f-]{36}$/i.test(id)) return Promise.resolve(null);
    if (!reads.has(id)) {
      reads.set(id, Promise.resolve(client.from('public_professional_profile_projection')
        .select('verification_status, completed_orders_count, reviews_count, average_rating, created_at')
        .eq('user_id', id).maybeSingle()).then(({ data, error }) => {
        if (error) console.warn('[KontratTrustLine]', error);
        if (error || !data) reads.delete(id);
        return error ? null : data;
      }).catch((error) => {
        console.warn('[KontratTrustLine]', error);
        reads.delete(id);
        return null;
      }));
    }
    return reads.get(id);
  }

  async function show(node, userId, parts) {
    if (!node) return;
    const id = String(userId || '');
    node.dataset.trustUser = id;
    const row = await load(id);
    // A página pode ter trocado de profissional enquanto a leitura vinha.
    if (node.dataset.trustUser !== id) return;
    node.innerHTML = row ? (node.dataset.trustStat === undefined ? tags(row, parts) : stat(row)) : '';
    node.hidden = !node.innerHTML;
    // A linha diz qual é a foto da pessoa; sem cor quando não há o que mostrar.
    const photo = node.dataset.trustPhoto && root.document?.querySelector(node.dataset.trustPhoto);
    const on = row ? level(row) : 0;
    if (photo && on) photo.dataset.reputation = String(on);
    else if (photo) delete photo.dataset.reputation;
  }

  // Fotos de uma lista (cartões): junta os pedidos do mesmo instante numa leitura só.
  let waiting = [];
  function frame(photo, userId) {
    if (!waiting.length) root.setTimeout(paint, 0);
    waiting.push({ photo, id: String(userId || '') });
  }

  async function paint() {
    const batch = waiting;
    waiting = [];
    const client = root.DokeSupabase?.getClient?.();
    if (!client) return;
    const { data, error } = await client.from('public_professional_profile_projection')
      .select('user_id, reviews_count, average_rating')
      .in('user_id', batch.map((item) => item.id));
    if (error) return console.warn('[KontratTrustLine]', error);
    const rows = new Map(data.map((row) => [row.user_id, row]));
    batch.forEach(({ photo, id }) => {
      const on = rows.has(id) ? level(rows.get(id)) : 0;
      if (!on) return;
      // O nível também vai em texto, para quem não vê a cor.
      const name = `Reputação: ${LEVELS[on - 1]}`;
      photo.dataset.reputation = String(on);
      photo.title = name;
      if (photo.tagName === 'IMG') photo.alt = name;
      else { photo.setAttribute('role', 'img'); photo.setAttribute('aria-label', name); }
    });
  }

  root.KontratTrustLine = Object.freeze({ show, load, frame, describe, level });
})(window);
