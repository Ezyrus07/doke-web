/* A Kontrat IA na Loja e no Aluguel: do que a pessoa contou saem a categoria e o nome a procurar, e os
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

  window.KontratGuideProducts = ({ node, action, reveal, say, choose, think, current, keep, mode }) => {
    let listed = null;
    const names = () => {
      listed ||= window.DokeSupabase.getClient().from('product_categories').select('id, name').order('sort_order')
        .then(({ data, error }) => { if (error) { listed = null; throw error; } return data || []; });
      return listed;
    };

    const show = async (id, category, term) => {
      const api = window.DokeSupabase?.getClient?.();
      const store = window.KontratStoreCard;
      const note = reveal(node('p', 'ai-chat__ai', 'Procurando...'));
      const run = async (byName) => {
        let query = store.onSale(api).eq('mode', mode);
        if (category) query = query.eq('category_id', category);
        if (byName) query = query.ilike('name', `%${byName.replace(/[\\%_]/g, '\\$&')}%`);
        const { data, error } = await query.order('created_at', { ascending: false }).limit(12);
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
        const group = named ? '' : (await names()).find((item) => item.id === category)?.name || category;
        if (!current(id)) return;
        keep({ shop: { category, term } });
        note.textContent = named ? `Veja o que achei de "${named}":` : `Veja o que há em ${group}:`;
        const list = node('div', 'ai-chat__ads');
        list.append(...rows.map((row) => store.create(row, urls)));
        reveal(list);
      } catch (error) {
        console.warn('[KontratGuideProducts]', error);
        if (!current(id)) return;
        note.textContent = 'Não consegui carregar os produtos.';
        choose([['Tentar de novo', () => show(id, category, term)]]);
      }
    };
    let round = 0;
    const categories = async (id = round) => {
      round = id;
      try {
        const all = await names();
        if (!current(id)) return;
        say('O que você procura?');
        choose(all.map((item) => [item.name, () => show(round, item.id, '')]));
      } catch (error) {
        console.warn('[KontratGuideProducts]', error);
        if (!current(id)) return;
        say('Não consegui carregar as categorias.');
        choose([['Tentar de novo', () => categories(id)]]);
      }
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
    return { find, categories, show };
  };
})();
