/* O guia na Loja e no Aluguel: do que a pessoa contou saem a categoria e o nome a procurar, e os primeiros
   itens aparecem na própria conversa. Quem entrou é atendido pela IA; os demais, pelas palavras conhecidas. */
(() => {
  if (window.KontratGuideProducts) return;

  const normalize = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const WORDS = [
    ['comidas', /^(bolos?|doces?|comidas?|salgad\w*|marmitas?|brigadeiros?|paes|pao|tortas?)$/],
    ['beleza', /^(shampoo|perfumes?|maquiagem|cremes?|cabelo|unhas?|sabonetes?|batom)$/],
    ['limpeza', /^(vassouras?|detergentes?|sabao|desinfetantes?|rodos?|limpeza|aspirador)$/],
    ['casa', /^(sofas?|mesas?|cadeiras?|camas?|decoracao|quadros?|cortinas?|panelas?|tapetes?|armarios?)$/],
    ['moda', /^(roupas?|camisas?|camisetas?|calcas?|vestidos?|sapatos?|tenis|bolsas?|blusas?)$/],
    ['artesanato', /^(artesanato|croche|bordados?)$/],
    ['ferramentas', /^(ferramentas?|furadeiras?|martelos?|serras?|serrote|escadas?|parafusadeiras?|tintas?|cimento|betoneira)$/],
    ['eletronicos', /^(celular(es)?|computador(es)?|notebooks?|tv|televisao|carregador(es)?|fones?|videogames?)$/]
  ];
  // A palavra vai para a busca como foi escrita, porque o nome do anúncio tem acento.
  const byWords = (text) => {
    for (const word of text.split(/[^\p{L}\p{N}]+/u)) {
      const found = WORDS.find(([, pattern]) => pattern.test(normalize(word)));
      if (found) return { category: found[0], term: word };
    }
    return null;
  };

  window.KontratGuideProducts = ({ node, action, reveal, say, choose, think, current, close, input, form }) => {
    const page = form.closest('[data-store]') || document;
    const chips = () => [...page.querySelectorAll('[data-store-categories] [data-category]')].filter((chip) => chip.dataset.category);
    const nameOf = (id) => chips().find((chip) => chip.dataset.category === id)?.getAttribute('aria-label') || '';
    const mode = new URLSearchParams(window.location.search).get('ver') === 'aluguel' ? 'rent' : 'sale';

    // "Ver todos" leva o que foi entendido para a própria página, com a categoria ou o nome já escolhido.
    const seeAll = (category, term) => {
      close();
      if (term) {
        input.value = term;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      } else chips().find((chip) => chip.dataset.category === category)?.click();
      input.blur();
    };

    const show = async (id, category, term) => {
      const api = window.DokeSupabase?.getClient?.();
      const store = window.KontratStoreCard;
      const note = reveal(node('p', 'ai-chat__ai', 'Procurando...'));
      const run = async (byName) => {
        let query = store.onSale(api).eq('mode', mode);
        if (category) query = query.eq('category_id', category);
        if (byName) query = query.ilike('name', `%${byName.replace(/[\\%_]/g, '\\$&')}%`);
        const { data, error } = await query.order('created_at', { ascending: false }).limit(3);
        if (error) throw error;
        return data;
      };
      try {
        let named = term;
        let rows = await run(named);
        // Sem o nome, vale a categoria.
        if (!rows.length && named && category) { named = ''; rows = await run(''); }
        const urls = rows.length ? await window.KontratProfileProducts.signedUrls(api, rows) : null;
        if (!current(id)) return;
        if (!rows.length) {
          note.textContent = mode === 'rent' ? 'Ainda não há nada disso para alugar.' : 'Ainda não há nada disso à venda.';
          choose([['Escolher uma categoria', () => categories()]]);
          return;
        }
        note.textContent = named ? `Veja o que achei de "${named}":` : `Veja o que há em ${nameOf(category)}:`;
        const list = node('div', 'ai-chat__ads');
        list.append(...rows.map((row) => store.create(row, urls)));
        reveal(list);
        reveal(action('doke-btn doke-btn--link ai-chat__all', 'Ver todos', () => seeAll(category, named)));
      } catch (error) {
        console.warn('[KontratGuideProducts]', error);
        if (!current(id)) return;
        note.textContent = 'Não consegui carregar os produtos.';
        choose([['Tentar de novo', () => show(id, category, term)]]);
      }
    };
    let round = 0;
    const categories = (id = round) => {
      round = id;
      say('O que você procura?');
      choose(chips().map((chip) => [chip.getAttribute('aria-label'), () => show(round, chip.dataset.category, '')]));
    };
    const find = async (id, text) => {
      round = id;
      const reply = await think(id, { mode: 'products', text });
      if (!current(id)) return;
      const local = byWords(text);
      const found = reply?.kind === 'products' && (reply.category || reply.term) ? reply : local;
      if (found) show(id, found.category, found.term);
      else { say('Ainda não entendi.'); categories(); }
    };
    return { find, categories };
  };
})();
