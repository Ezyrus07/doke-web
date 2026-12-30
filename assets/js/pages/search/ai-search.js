/* Inteligência da busca: o símbolo, a chamada à função search-guide-ai e a frase que vira filtros.
   "quero um pintor na Pituba hoje" procura Pintura, no bairro Pituba, para hoje. Quem entrou na conta
   é atendido pela IA; visitante ou IA fora do ar ficam nas palavras conhecidas. */
(function () {
  'use strict';
  if (window.KontratAI) return;

  const icon = (id) => `<svg class="ai-spark" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2563eb"/><stop offset="1" stop-color="#7c3aed"/></linearGradient></defs><path class="ai-spark__main" fill="url(#${id})" d="M10 3c.75 4.7 2.3 6.25 7 7-4.7.75-6.25 2.3-7 7-.75-4.7-2.3-6.25-7-7 4.7-.75 6.25-2.3 7-7Z"/><path class="ai-spark__small" fill="url(#${id})" d="M18.5 14.5c.35 2.1 1.05 2.8 3 3.1-1.95.35-2.65 1.05-3 3.1-.35-2.05-1.05-2.75-3-3.1 1.95-.3 2.65-1 3-3.1Z"/><path class="ai-spark__tiny" fill="url(#${id})" d="M18.5 2c.25 1.5.75 2 2.2 2.25-1.45.25-1.95.75-2.2 2.25-.25-1.5-.75-2-2.2-2.25 1.45-.25 1.95-.75 2.2-2.25Z"/></svg>`;

  const signedClient = async () => {
    const client = window.DokeSupabase?.getClient?.();
    if (!client?.functions || !(await client.auth.getSession()).data?.session) return null;
    return client;
  };
  // Sem login, erro ou função fora do ar devolvem null: quem chamou segue pelas palavras conhecidas.
  const ask = async (body) => {
    try {
      const client = await signedClient();
      if (!client) return null;
      const { data, error } = await client.functions.invoke('search-guide-ai', { body });
      // 429: a pessoa chegou ao limite de uso; a tela avisa em vez de só ficar mais simples.
      if (error?.context?.status === 429) return { kind: 'limit' };
      return !error && data?.kind ? data : null;
    } catch (error) {
      console.warn('[KontratAI]', error);
      return null;
    }
  };

  const normalize = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const TRADES = [
    ['Pintura', /\b(pintor|pintora|pintar|pintura)/], ['Eletricista', /\beletric/], ['Encanador', /\bencanad/],
    ['Limpeza', /\b(faxina|faxineir|diarista|limpar|limpeza)/], ['Frete', /\bfrete/], ['Aulas', /\b(professor|aulas?\b)/],
    ['Montagem', /\bmontad/], ['Reforma', /\b(pedreiro|reform)/], ['Tecnologia', /\btecnico/], ['Beleza', /\b(manicure|cabeleireir|barbeiro)/]
  ];
  const REQUEST = /^(eu )?(quero|preciso|procuro|busco|gostaria|tem alguem|alguem que)\b/;
  const TODAY = /\b(hoje|urgente|agora)\b/;
  const PLACE_HINT = /\b(no|na|em|bairro|perto)\b/;
  const FILLER = /\b(eu|quero|preciso|procuro|busco|gostaria|tem|alguem|que|de|do|da|um|uma|para|pra|no|na|em|bairro|perto|hoje|urgente|agora)\b/g;
  const hints = (value) => {
    const text = normalize(value);
    return text.split(' ').length >= 3 && (REQUEST.test(text) || TODAY.test(text) || PLACE_HINT.test(text));
  };

  // O lugar só vale se for conhecido: "pintura na sala" não é o bairro Sala.
  const named = (text, names) => [...names].sort((a, b) => b.length - a.length)
    .find((name) => new RegExp(`\\b(no|na|em|bairro|perto do|perto da) ${normalize(name)}\\b`).test(text)) || '';

  const byWords = async (value) => {
    const data = window.DokeSearchData;
    const text = normalize(value);
    let address = null;
    try { address = JSON.parse(window.localStorage.getItem('doke.defaultServiceLocation') || 'null'); } catch { /* sem endereço salvo */ }
    const [cities, neighborhoods] = address?.uf && address?.cidade
      ? await Promise.all([data?.loadCities?.(address.uf) || [], data?.loadNeighborhoods?.(address.uf, address.cidade) || []])
      : [[], []];
    const city = named(text, cities);
    const known = named(text, neighborhoods);
    // Fora da lista, só quando a pessoa diz "bairro".
    const spoken = known ? '' : (text.match(/\bbairro ([a-z0-9 ]+?)(?= hoje| agora| urgente|$)/)?.[1] || '');
    const place = known || spoken;
    const rest = [city, place].filter(Boolean).reduce((out, name) => out.replace(normalize(name), ' '), text);
    const service = TRADES.find(([, pattern]) => pattern.test(rest))?.[0] || data?.problemCategory?.(rest) || '';
    return {
      query: service || rest.replace(FILLER, ' ').replace(/\s+/g, ' ').trim(),
      neighborhood: place,
      city: city || (known ? address.cidade : ''),
      state: city || known ? address.uf : '',
      availableToday: TODAY.test(text),
      uf: address?.uf || ''
    };
  };

  // Devolve os filtros entendidos, ou null quando a busca deve ficar como foi escrita.
  const interpret = async (value) => {
    const local = await byWords(value);
    let found = local;
    if (hints(value)) {
      let timer;
      const reply = await Promise.race([
        ask({ mode: 'search', text: String(value).trim() }),
        new Promise((resolve) => { timer = setTimeout(() => resolve(null), 5000); })
      ]);
      clearTimeout(timer);
      if (reply?.kind === 'search' && (reply.service || reply.neighborhood || reply.city || reply.availableToday)) {
        const city = reply.city || local.city;
        found = {
          query: reply.service || local.query,
          neighborhood: reply.neighborhood || local.neighborhood,
          city,
          state: local.state || (city ? local.uf : ''),
          availableToday: reply.availableToday || local.availableToday
        };
      }
    }
    const worth = found.neighborhood || found.city || found.availableToday || (REQUEST.test(normalize(value)) && found.query);
    if (!worth) return null;
    const { uf, ...filters } = found;
    return filters;
  };

  const FILTERS = ['state', 'city', 'neighborhood', 'availableToday'];
  let done = '';
  // Só mexe em frases sem lugar escolhido à mão, e uma vez por frase.
  const needs = (search) => {
    const params = new URLSearchParams(search);
    const query = params.get('q') || '';
    return query !== done && !FILTERS.some((key) => params.get(key))
      && (hints(query) || TODAY.test(normalize(query)) || REQUEST.test(normalize(query)));
  };
  const apply = async () => {
    const before = location.search;
    const params = new URLSearchParams(before);
    done = params.get('q') || '';
    try {
      const found = await interpret(done);
      if (!found || location.search !== before) return;
      params.set('q', found.query);
      done = found.query;
      FILTERS.slice(0, 3).forEach((key) => { if (found[key]) params.set(key, found[key]); });
      if (found.availableToday) params.set('availableToday', '1');
      window.history.replaceState(window.history.state, '', `${location.pathname}?${params}`);
    } catch (error) {
      console.warn('[KontratAI]', error);
    }
  };
  // Nova frase digitada na própria página de resultados: os filtros antigos saem e ela é lida de novo.
  const restart = (value) => {
    const params = new URLSearchParams(location.search);
    FILTERS.forEach((key) => params.delete(key));
    params.set('q', String(value).trim());
    done = '';
    window.history.replaceState(window.history.state, '', `${location.pathname}?${params}`);
  };

  window.KontratAI = Object.freeze({ icon, ask, hints, interpret, needs, apply, restart });
})();
