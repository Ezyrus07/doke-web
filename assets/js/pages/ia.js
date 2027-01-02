/* A página da Kontrat IA. A pessoa conta o que precisa (ou escolhe), responde uma pergunta e só então vê
   quem resolve. Quem entrou na conta é atendido pela IA do servidor (search-guide-ai); visitante ou IA
   fora do ar ficam nas palavras conhecidas. */
(() => {
  if (window.DokeInitAiPage) return;

  const SERVICES = {
    Eletricista: 'um eletricista', Encanador: 'um encanador', Pintura: 'um pintor', Limpeza: 'um serviço de limpeza',
    Frete: 'um frete', Aulas: 'um professor', Montagem: 'um montador', Reforma: 'um profissional de reforma',
    Tecnologia: 'um técnico de informática', Beleza: 'um profissional de beleza'
  };
  // Uma pergunta sobre o serviço, para quem escreveu; quem escolheu nas opções já respondeu.
  const DETAILS = {
    Eletricista: ['O que acontece?', ['Parou de funcionar', 'Quero instalar algo novo', 'Dá choque ou cheiro de queimado']],
    Encanador: ['O que acontece?', ['Está vazando', 'Está entupido', 'Quero instalar algo novo']],
    Pintura: ['Quanto precisa pintar?', ['Uma parede', 'Alguns cômodos', 'A casa toda']],
    Limpeza: ['Que tamanho é?', ['Um cômodo ou móvel', 'Um apartamento', 'Uma casa']],
    Frete: ['O que vai levar?', ['Poucas coisas', 'Uma mudança', 'Entulho']],
    Aulas: ['Para quem são?', ['Para mim', 'Para uma criança']],
    Montagem: ['O que precisa?', ['Montar', 'Desmontar', 'Consertar']],
    Reforma: ['Quanto vai reformar?', ['Um reparo', 'Um cômodo', 'A casa toda']],
    Tecnologia: ['O que acontece?', ['Não liga', 'Está lento', 'Quero instalar algo']],
    Beleza: ['O que quer fazer?', ['Cabelo', 'Unhas', 'Maquiagem ou sobrancelha']]
  };
  const START = ['O que está acontecendo?', [
    ['Algo quebrou', ['O que quebrou?', [
      ['Chuveiro, luz ou tomada', 'Eletricista'], ['Cano, pia ou vaso', 'Encanador'], ['Porta ou móvel', 'Montagem'],
      ['Computador ou celular', 'Tecnologia'], ['Telhado, piso ou parede', 'Reforma']]]],
    ['Quero melhorar a casa', ['O que você quer fazer?', [['Pintar', 'Pintura'], ['Reformar', 'Reforma'], ['Montar móveis', 'Montagem']]]],
    ['Preciso de uma limpeza', ['O que precisa limpar?', [['A casa toda', 'Limpeza'], ['Sofá ou colchão', 'Limpeza'], ['Depois de uma obra', 'Limpeza']]]],
    ['Levar ou buscar algo', ['O que vai levar?', [['Uma mudança', 'Frete'], ['Poucas coisas', 'Frete'], ['Entulho', 'Frete']]]],
    ['Quero aprender algo', ['O que quer aprender?', [['Um idioma', 'Aulas'], ['Matéria da escola', 'Aulas'], ['Música', 'Aulas']]]]
  ]];

  // Páginas que a pessoa pode pedir pelo nome: "abrir meus pedidos", "onde está a carteira".
  const PAGES = [
    ['pedidos?', 'Pedidos', 'pedidos.html'], ['mensage(?:m|ns)|conversas?', 'Mensagens', 'mensagens.html'],
    ['carteira|saldo', 'Carteira', 'carteira.html'], ['notificac(?:ao|oes)|avisos?', 'Notificações', 'notificacoes.html'],
    ['favoritos?', 'Favoritos', 'meu-perfil.html#profile-favorites'], ['alugue(?:l|is)', 'Aluguéis', 'pedidos.html?tipo=alugueis'],
    ['perfil', 'Meu perfil', 'meu-perfil.html'], ['comunidades?', 'Comunidades', 'comunidade.html'], ['produtos|loja', 'Produtos', 'produtos.html'],
    ['configurac(?:ao|oes)', 'Configurações', 'configuracoes.html'], ['ajuda|suporte', 'Ajuda', 'ajuda.html'],
    ['(?:aumentar (?:as? )?)?letras?(?: maior(?:es)?)?', 'Letras maiores', 'configuracoes.html?tab=display'],
    ['(?:trocar|mudar) (?:de |a |minha )*senha', 'Senha', 'configuracoes.html?tab=security']
  ].map(([words, label, href]) => ({ label, href,
    // A frase inteira precisa ser o pedido da página: "minha carteira rasgou" é um serviço.
    asked: new RegExp('^(?:(?:por favor|quero|queria|preciso|pode|gostaria de|me) )*(?:(?:abr(?:a|e|ir)|ver?|veja|mostr(?:a|e|ar)|ir|va|entrar|cade|onde (?:esta|estao|fica|ficam|vejo)) )?(?:(?:para|pra|em|os?|as?|n[oa]s?|meus?|minhas?) )*(?:' + words + ')(?: por favor)?$') }));
  const pageAsked = (text) => {
    const plain = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
    return PAGES.find((page) => page.asked.test(plain));
  };

  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };
  const action = (className, text, onClick) => {
    const element = node('button', className, text);
    element.type = 'button';
    element.addEventListener('click', onClick);
    return element;
  };
  const script = (source) => new Promise((resolve, reject) => {
    const element = document.createElement('script');
    element.src = source;
    element.onload = resolve;
    element.onerror = () => { element.remove(); reject(new Error(`não carregou: ${source}`)); };
    document.head.append(element);
  });

  // Filtros que a conversa oferece depois de recomendar. "Perto de mim" usa o endereço salvo.
  const filters = () => {
    let place = null;
    try { place = JSON.parse(window.localStorage.getItem('doke.defaultServiceLocation') || 'null'); } catch { /* sem endereço salvo */ }
    return [
      ['today', 'Atende hoje', { availableToday: true }],
      place?.cidade && ['near', 'Perto de mim', { state: place.uf, city: place.cidade, ...(place.bairro ? { neighborhood: place.bairro } : {}) }],
      ['rating', 'Nota 4 ou mais', { minRating: 4 }],
      ['guaranteed', 'Com garantia', { guaranteed: true }]
    ].filter(Boolean);
  };

  // A busca do site é a autoridade dos anúncios; a página inicial só a carrega quando o guia precisa.
  async function search(service, extra) {
    if (!window.Doke?.repositories?.search) await script('assets/js/repositories/search-repository.js?v=20261230-inicio-150');
    const result = await window.Doke.services.search.queryPage({ query: service, pageSize: 3, ...extra });
    return result.items || [];
  }

  function init() {
    const root = document.querySelector('[data-ai-page]');
    if (!root || root.dataset.aiReady) return;
    root.dataset.aiReady = 'true';
    const form = root.querySelector('[data-ai-form]');
    const input = root.querySelector('[data-ai-input]');
    const params = new URLSearchParams(window.location.search);
    const shop = params.get('loja');
    const home = shop ? (shop === 'aluguel' ? 'produtos.html?ver=aluguel' : 'produtos.html') : 'inicio.html';
    input.placeholder = shop ? 'Preciso de uma furadeira...' : 'Meu chuveiro quebrou...';
    const mic = window.KontratVoice?.button('search-voice', input, () => form.requestSubmit());
    if (mic) root.querySelector('[data-ai-send]').before(mic);

    const brand = node('p', 'ai-chat__brand');
    brand.innerHTML = window.KontratAI.icon('ai-page-spark');
    brand.append(node('span', '', 'Kontrat IA'));
    const title = node('h1', 'ai-chat__headline ai-chat__start', 'O que você precisa?');
    const about = node('p', 'ai-chat__about', 'Escreva no campo, do seu jeito.');
    about.setAttribute('role', 'status');
    const thread = node('div', 'ai-chat__thread');
    thread.setAttribute('data-guide-thread', '');
    thread.setAttribute('aria-live', 'polite');
    // Quem não entrou fica sabendo que a IA pede conta.
    Promise.resolve(window.DokeSupabase?.getClient?.()?.auth?.getSession?.()).then((session) => {
      if (!session?.data?.session) about.textContent = 'Entre na conta para usar a inteligência artificial. Sem entrar, entendo só palavras conhecidas.';
    }).catch(() => {});

    // Cada pedido novo abre uma rodada; resposta atrasada de uma rodada antiga é ignorada.
    let round = 0;
    const current = (id) => id === round && root.isConnected;
    const reveal = (element) => {
      thread.append(element);
      if (element.getBoundingClientRect().bottom > window.innerHeight) element.scrollIntoView({ block: 'nearest' });
      return element;
    };
    const me = (text) => reveal(node('p', 'ai-chat__me', text));
    const say = (text) => reveal(node('p', 'ai-chat__ai', text));
    const headline = (text) => reveal(node('p', 'ai-chat__ai ai-chat__headline', text));
    const choose = (options) => {
      const box = node('div', 'ai-chat__options');
      box.append(...options.map(([label, pick]) => action('search-guide__option', label, () => {
        box.remove();
        me(label);
        pick();
      })));
      reveal(box);
    };
    // O que já foi achado fica no histórico: voltando de um anúncio, a pessoa encontra os resultados.
    const keep = (found) => window.history.replaceState({ ...window.history.state, kontratAI: { text: input.value, ...found } }, '');
    const forget = () => window.history.replaceState({ ...window.history.state, kontratAI: null }, '');
    const think = async (id, body) => {
      const waiting = node('p', 'ai-chat__ai ai-chat__thinking', 'Pensando...');
      reveal(waiting);
      const reply = await window.KontratAI.ask(body);
      waiting.remove();
      if (reply?.kind !== 'limit') return reply;
      if (current(id)) say('Você chegou ao limite de uso da IA por agora. Sigo pelas opções, e mais tarde ela volta.');
      return null;
    };

    const unknown = () => {
      say('Ainda não entendi. Conte com outras palavras.');
      choose([['Escolher em opções', () => ask(START, [])]]);
    };
    const ask = ([question, options], told) => {
      headline(question);
      choose(options.map(([label, next]) => [label, () => (typeof next === 'string' ? when(next, [...told, label]) : ask(next, []))]));
    };
    const byWords = (text) => {
      const service = window.DokeSearchData?.problemCategory(text);
      if (!service) return false;
      const [question, options] = DETAILS[service];
      headline(question);
      choose(options.map((label) => [label, () => when(service, [text, label])]));
      return true;
    };
    const follow = (id, reply, text, answers) => {
      if (reply.kind === 'service') { when(reply.service, [text, ...answers.map((item) => item.answer)]); return; }
      headline(reply.question);
      choose(reply.options.map((label) => [label, async () => {
        const next = [...answers, { question: reply.question, answer: label }];
        const answer = await think(id, { text, answers: next });
        if (!current(id)) return;
        if (answer && answer.kind !== 'unknown') follow(id, answer, text, next);
        // A IA parou no meio: segue por palavras ou pelas opções.
        else if (!byWords(text)) ask(START, []);
      }]));
    };
    // Sem pergunta de prazo: quem tem pressa liga o filtro "Atende hoje".
    const when = (service, told) => answer(service, `${told.map((part) => part.replace(/[.!?]+$/, '')).join('. ')}.`);
    const advert = (item, summary) => {
      const id = item.remoteId || item.serviceId || item.id;
      const card = node('div', 'ai-chat__ad');
      const quote = node('a', 'doke-btn doke-btn--link', 'Pedir orçamento');
      quote.href = `detalhe-anuncio.html?id=${encodeURIComponent(id)}&orcamento=1`;
      quote.setAttribute('data-guide-quote', '');
      card.append(window.Doke.publicServiceCard.create(item), quote);
      // O que foi contado segue para o orçamento do anúncio em que a pessoa tocar.
      // Antes do clique: a navegação do site pode tomar o clique antes de ele chegar aqui.
      const keep = () => {
        try { sessionStorage.setItem('kontrat.guide.request', JSON.stringify({ service: String(id), text: summary })); } catch { /* sem armazenamento, o formulário abre em branco */ }
      };
      card.addEventListener('pointerdown', keep, true);
      card.addEventListener('focusin', keep);
      return card;
    };
    // Os anúncios aparecem na própria conversa: só os primeiros da ordem da busca, com filtros para refinar.
    const answer = (service, summary) => {
      keep({ service, summary });
      reveal(node('p', 'ai-chat__ai ai-chat__verdict', `Você precisa de ${SERVICES[service]}.`));
      const note = node('p', 'ai-chat__note');
      const others = node('a', 'doke-btn doke-btn--primary ai-chat__page', 'Ver outros serviços');
      others.href = 'resultados.html';
      others.hidden = true;
      const found = node('div', 'ai-chat__ads');
      const ask = node('div', 'ai-chat__options');
      const options = filters();
      const active = new Set();
      const chips = options.map(([name, label]) => {
        const chip = action('search-guide__option', label, () => {
          if (!active.delete(name)) active.add(name);
          load();
        });
        chip.setAttribute('data-guide-filter', name);
        return chip;
      });
      ask.append(...chips);
      const retry = action('doke-btn doke-btn--link', 'Tentar de novo', () => load());
      retry.hidden = true;
      const result = node('div', 'ai-chat__result');
      result.append(ask, note, found, retry, others); // os filtros à vista, antes dos anúncios
      reveal(result);
      const paint = () => chips.forEach((chip) => chip.setAttribute('aria-pressed', String(active.has(chip.dataset.guideFilter))));
      const query = () => search(service, { pageSize: 12, ...Object.assign({}, ...options.filter(([name]) => active.has(name)).map(([, , extra]) => extra)) });
      let asked = 0;
      const load = async () => {
        const id = ++asked;
        paint();
        note.textContent = 'Procurando anúncios...';
        retry.hidden = true;
        try {
          const items = await query();
          if (id !== asked || !result.isConnected) return;
          found.replaceChildren(...items.map((item) => advert(item, summary)));
          note.textContent = items.length ? '' : active.size ? 'Nenhum anúncio com esses filtros. Toque de novo para tirar.' : 'Ainda não há anúncios desse serviço por aqui.';
          others.hidden = Boolean(items.length || active.size); // sem anúncio, a pessoa não fica sem saída
        } catch (error) {
          if (id !== asked) return;
          console.warn('[KontratAiPage]', error);
          found.replaceChildren();
          note.textContent = 'Não consegui carregar os anúncios.';
          retry.hidden = false;
        }
      };
      load();
    };

    const products = shop && window.KontratGuideProducts?.({ node, action, reveal, say, choose, think, current, keep, mode: shop === 'aluguel' ? 'rent' : 'sale' });
    const start = () => {
      round += 1;
      forget();
      thread.replaceChildren();
      root.classList.remove('is-empty', 'is-asking');
      return round;
    };
    const options = action('doke-btn doke-btn--link ai-chat__alternative', 'Prefiro escolher em opções', () => {
      const id = start();
      if (products) products.categories(id); else ask(START, []);
    });

    const submit = async () => {
      window.KontratVoice?.stop();
      const text = input.value.trim();
      if (!text) { about.textContent = 'Escreva o que você precisa.'; root.classList.add('is-asking'); input.focus(); return; }
      input.blur(); // no celular o teclado sai da frente da resposta
      const id = start();
      const page = pageAsked(text);
      if (page) {
        const link = node('a', 'doke-btn doke-btn--primary ai-chat__page', `Abrir ${page.label}`);
        link.href = page.href;
        link.setAttribute('data-guide-page', '');
        reveal(link).focus();
        return;
      }
      if (products) { products.find(id, text); return; }
      const reply = await think(id, { text, answers: [] });
      if (!current(id)) return;
      if (reply?.kind === 'unknown') unknown();
      else if (reply) follow(id, reply, text, []);
      else if (!byWords(text)) unknown();
    };

    form.addEventListener('submit', (event) => { event.preventDefault(); submit(); });
    root.querySelector('[data-ai-back]').addEventListener('click', () => {
      window.KontratVoice?.stop();
      if (window.history.length > 1) window.history.back(); else window.location.assign(home);
    });
    document.addEventListener('doke:route-ready', () => { if (!root.isConnected) window.KontratVoice?.stop(); });
    root.append(brand, title, about, options, thread);

    // O que veio da busca, ou o que já tinha sido achado antes de a pessoa sair.
    let typed = '';
    try {
      typed = window.sessionStorage.getItem('kontrat.ai.text') || '';
      window.sessionStorage.removeItem('kontrat.ai.text');
    } catch { /* sem armazenamento, a página abre vazia */ }
    const before = window.history.state?.kontratAI;
    if (typed) { input.value = typed; submit(); }
    else if (before) {
      input.value = before.text;
      start();
      if (before.shop && products) products.show(round, before.shop.category, before.shop.term);
      else if (before.service) answer(before.service, before.summary);
    } else if (window.matchMedia('(min-width: 761px)').matches) input.focus({ preventScroll: true });
  }

  window.DokeInitAiPage = init;
  init();
})();
