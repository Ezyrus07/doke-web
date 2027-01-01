/* Guia da busca: o próprio campo de busca vira a conversa. A pessoa descreve (ou escolhe), responde
   poucas perguntas e recebe quem resolve, na lista que abre embaixo do campo. As respostas seguem para o pedido de orçamento. Quem entrou na conta é atendido pela IA do servidor (search-guide-ai); visitante ou IA fora do ar
   ficam nas palavras conhecidas. */
(() => {
  if (window.KontratSearchGuide) return;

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
    if (!window.Doke?.repositories?.search) await script('assets/js/repositories/search-repository.js?v=20261228-ordem-v3');
    const result = await window.Doke.services.search.queryPage({ query: service, pageSize: 3, ...extra });
    return result.items || [];
  }

  const CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>';
  let closeOpen = null;

  // No computador a conversa é a lista do campo; no celular, ocupa a tela de busca que já abre com ele.
  function open(trigger) {
    const form = trigger?.closest('form') || document.querySelector('form[data-shell-search], form[data-store-form]');
    if (!form || form.classList.contains('is-ai')) return;
    closeOpen?.();
    const input = form.querySelector('input');
    const shop = form.matches('[data-store-form]');
    const screen = form.matches('[data-shell-search]') || (shop && window.matchMedia('(max-width: 760px)').matches);
    document.dispatchEvent(new CustomEvent('doke:home-search-close'));
    if (screen) {
      input.focus({ preventScroll: true });
      input.click(); // a busca da Loja abre no clique, mesmo com o cursor já no campo
      if (!document.querySelector('body > .search-panel')) window.KontratSearchPanel?.open();
    }
    const host = (screen && document.querySelector('body > .search-panel')) || form;

    const box = node('div', `ai-chat is-empty ${host === form ? 'ai-chat--drop' : 'ai-chat--screen'}`);
    box.setAttribute('data-search-guide', '');
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Kontrat IA');
    const brand = node('p', 'ai-chat__brand');
    brand.innerHTML = window.KontratAI.icon('search-guide-title-spark');
    brand.append(node('span', '', 'Kontrat IA'));
    const thread = node('div', 'ai-chat__thread');
    thread.setAttribute('data-guide-thread', '');
    thread.setAttribute('aria-live', 'polite');

    const example = shop ? 'Preciso de uma furadeira...' : 'Meu chuveiro quebrou...';
    const about = node('p', 'ai-chat__about', 'Escreva no campo, do seu jeito. A inteligência artificial entende e mostra o que resolve.');
    about.setAttribute('role', 'status');
    let intro = about.textContent;
    // Quem não entrou fica sabendo que a IA pede conta.
    Promise.resolve(window.DokeSupabase?.getClient?.()?.auth?.getSession?.()).then((session) => {
      if (session?.data?.session) return;
      intro = 'Entre na conta para usar a inteligência artificial. Sem entrar, entendo só palavras conhecidas.';
      about.textContent = intro;
    }).catch(() => {});

    // Cada pedido novo abre uma rodada; resposta atrasada de uma rodada antiga é ignorada.
    let round = 0;
    const current = (id) => id === round && box.isConnected;
    // Só a conversa rola: rolar "até o elemento" empurraria a tela inteira e levaria o topo embora.
    const reveal = (element) => { thread.append(element); thread.scrollTop = thread.scrollHeight; return element; };
    const me = (text) => reveal(node('p', 'ai-chat__me', text));
    const say = (text) => reveal(node('p', 'ai-chat__ai', text));
    const choose = (options) => {
      const box = node('div', 'ai-chat__options');
      box.append(...options.map(([label, pick]) => action('search-guide__option', label, () => {
        box.remove();
        me(label);
        pick();
      })));
      reveal(box);
    };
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
      say(question);
      choose(options.map(([label, next]) => [label, () => (typeof next === 'string' ? when(next, [...told, label]) : ask(next, []))]));
    };
    const byWords = (text) => {
      const service = window.DokeSearchData?.problemCategory(text);
      if (!service) return false;
      const [question, options] = DETAILS[service];
      say(question);
      choose(options.map((label) => [label, () => when(service, [text, label])]));
      return true;
    };
    const follow = (id, reply, text, answers) => {
      if (reply.kind === 'service') { when(reply.service, [text, ...answers.map((item) => item.answer)]); return; }
      say(reply.question);
      choose(reply.options.map((label) => [label, async () => {
        const next = [...answers, { question: reply.question, answer: label }];
        const answer = await think(id, { text, answers: next });
        if (!current(id)) return;
        if (answer && answer.kind !== 'unknown') follow(id, answer, text, next);
        // A IA parou no meio: segue por palavras ou pelas opções.
        else if (!byWords(text)) ask(START, []);
      }]));
    };
    const when = (service, told) => {
      say('Para quando?');
      choose(['Hoje', 'Esta semana', 'Sem pressa'].map((label) => [label,
        () => answer(service, `${told.map((part) => part.replace(/[.!?]+$/, '')).join('. ')}. Para quando: ${label.toLowerCase()}.`, label === 'Hoje')]));
    };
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
    const answer = (service, summary, today) => {
      const verdict = reveal(node('p', 'ai-chat__ai ai-chat__verdict', `Você precisa de ${SERVICES[service]}`));
      const note = node('p', 'ai-chat__note');
      const found = node('div', 'ai-chat__ads');
      const ask = node('div', 'ai-chat__options');
      const options = filters();
      const active = new Set(today ? ['today'] : []);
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
      result.append(node('p', 'ai-chat__note', 'Quer filtrar?'), ask, note, found, retry); // os filtros à vista, antes dos anúncios
      reveal(result);
      const paint = () => chips.forEach((chip) => chip.setAttribute('aria-pressed', String(active.has(chip.dataset.guideFilter))));
      const query = () => search(service, Object.assign({}, ...options.filter(([name]) => active.has(name)).map(([, , extra]) => extra)));
      let asked = 0;
      // Para hoje, quem atende hoje vem primeiro; sem ninguém, mostra quem faz o serviço.
      let fallback = today;
      const load = async () => {
        const id = ++asked;
        paint();
        note.textContent = 'Procurando anúncios...';
        retry.hidden = true;
        try {
          let items = await query();
          let notice = '';
          if (fallback && !items.length && active.delete('today')) {
            paint();
            items = await query();
            if (items.length) notice = 'Ninguém marcou que atende hoje. Veja quem faz o serviço:';
          }
          fallback = false;
          if (id !== asked || !result.isConnected) return;
          found.replaceChildren(...items.map((item) => advert(item, summary)));
          if (!items.length) notice = active.size ? 'Nenhum anúncio com esses filtros. Toque de novo para tirar.' : 'Ainda não há anúncios desse serviço por aqui.';
          note.textContent = notice;
          thread.scrollTop += verdict.getBoundingClientRect().top - thread.getBoundingClientRect().top;
        } catch (error) {
          if (id !== asked) return;
          console.warn('[KontratSearchGuide]', error);
          found.replaceChildren();
          note.textContent = 'Não consegui carregar os anúncios.';
          retry.hidden = false;
        }
      };
      load();
    };

    const start = () => {
      round += 1;
      thread.replaceChildren();
      box.classList.remove('is-empty', 'is-asking');
      input.placeholder = 'Escreva outro pedido...';
      return round;
    };
    const products = shop && window.KontratGuideProducts?.({ node, action, reveal, say, choose, think, current, close: () => close(), input, form });
    const options = action('doke-btn doke-btn--link ai-chat__alternative', 'Prefiro escolher em opções', () => {
      const id = start();
      if (products) products.categories(id); else ask(START, []);
    });

    const submit = async () => {
      window.KontratVoice?.stop();
      const text = input.value.trim();
      if (!text) { about.textContent = 'Escreva o que você precisa.'; box.classList.add('is-asking'); input.focus(); return; }
      input.value = '';
      const id = start();
      me(text);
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

    const kept = { placeholder: input.placeholder, value: input.value, length: input.getAttribute('maxlength') };
    const x = host === form && action('ai-chat__close', '', () => close());
    if (x) {
      x.setAttribute('aria-label', 'Voltar para a busca');
      x.setAttribute('data-guide-close', '');
      x.innerHTML = CLOSE;
      brand.append(x); // fora do campo, que fica só com o que se usa para escrever
    }
    box.append(brand, about, options, thread);
    form.classList.add('is-ai');
    host.classList.add('is-ai');
    host.append(box);
    // A conversa vai até o pé da tela, sem passar dele.
    box.style.setProperty('--ai-top', `${Math.round(box.getBoundingClientRect().top)}px`);
    input.value = '';
    input.placeholder = example;
    input.maxLength = 500;

    // Enquanto a IA está ligada, o que se digita é conversa: a busca comum não filtra nem sugere.
    const listeners = [
      [window, 'submit', (event) => {
        if (event.target !== form) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        // Botão de dentro da conversa (favoritar, por exemplo) não envia o que está no campo.
        if (!box.contains(event.submitter)) submit();
      }],
      [window, 'input', (event) => {
        if (event.target !== input) return;
        event.stopImmediatePropagation();
        box.classList.remove('is-asking');
        about.textContent = intro;
      }],
      [window, 'keydown', (event) => {
        if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
        event.stopImmediatePropagation();
        close();
      }],
      // No celular a seta volta para os recentes; no computador, clicar fora fecha, como a lista comum.
      [window, 'click', (event) => {
        // A lupa envia a mensagem; fora da IA ela busca, ou abre os filtros no tablet.
        const send = event.target.closest?.('.home-search-hero__button, .doke-mobile-shell__search-button, .store__search-button');
        if (send && form.contains(send)) {
          event.preventDefault();
          event.stopImmediatePropagation();
          submit();
        } else if (event.target.closest?.('[data-search-panel-close], .store-find__back')) {
          event.preventDefault();
          event.stopImmediatePropagation();
          close();
        } else if (host === form && event.target.isConnected && !form.contains(event.target)) close();
      }],
      [document, 'doke:route-ready', () => close()],
      [document, 'doke:mobile-shell-rendered', () => close()],
      [window, 'popstate', () => close()]
    ];
    listeners.forEach(([on, type, run]) => on.addEventListener(type, run, true));

    function close() {
      closeOpen = null;
      listeners.forEach(([on, type, run]) => on.removeEventListener(type, run, true));
      window.KontratVoice?.stop();
      box.remove();
      form.classList.remove('is-ai');
      host.classList.remove('is-ai');
      input.placeholder = kept.placeholder;
      input.value = '';
      if (kept.length) input.setAttribute('maxlength', kept.length); else input.removeAttribute('maxlength');
    }
    closeOpen = close;
    // No computador já dá para digitar; no celular o cursor já veio com a tela de busca.
    if (!screen) input.focus({ preventScroll: true });
  }

  // Um só ouvinte para a estrela e para a linha escrita, no Início e na Loja.
  document.addEventListener('click', (event) => {
    const target = event.target.closest?.('[data-search-guide-open]');
    if (!target) return;
    event.preventDefault();
    open(target);
  });

  window.KontratSearchGuide = Object.freeze({ open });
})();
