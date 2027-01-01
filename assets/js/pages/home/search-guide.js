/* Guia da busca: a pessoa descreve (ou escolhe), responde poucas perguntas e recebe quem resolve.
   As respostas seguem para o pedido de orçamento. Quem entrou na conta é atendido pela IA do servidor (search-guide-ai); visitante ou IA fora do ar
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

  // A conversa abre a partir da busca: no computador desce do próprio campo, no celular sobe de baixo.
  function open(trigger) {
    if (document.querySelector('dialog[data-search-guide]')) return;
    const dialog = node('dialog', 'doke-system-dialog ai-chat is-empty');
    dialog.setAttribute('data-search-guide', '');
    dialog.setAttribute('aria-labelledby', 'search-guide-title');
    const surface = node('div', 'doke-system-dialog__surface ai-chat__surface');
    const header = node('header', 'ai-chat__header');
    const brand = node('span', 'ai-chat__brand');
    brand.innerHTML = window.KontratAI.icon('search-guide-title-spark');
    brand.append(node('span', '', 'Kontrat IA'));
    const x = action('doke-close-button doke-icon-btn doke-icon-btn--flat', '', () => dialog.close());
    x.setAttribute('aria-label', 'Fechar');
    x.setAttribute('data-guide-close', '');
    x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>';
    header.append(brand, x);

    const title = node('h2', 'ai-chat__title', 'Do que você precisa?');
    title.id = 'search-guide-title';
    title.tabIndex = -1;
    title.classList.add('sr-only');
    const thread = node('div', 'ai-chat__thread');
    thread.setAttribute('data-guide-thread', '');
    thread.setAttribute('aria-live', 'polite');

    const composer = node('form', 'ai-chat__composer');
    const field = node('textarea', 'ai-chat__field');
    field.rows = 1;
    field.maxLength = 500;
    field.placeholder = 'Meu chuveiro quebrou...';
    field.setAttribute('aria-label', 'Descreva o que precisa');
    const send = node('button', 'ai-chat__send');
    send.type = 'submit';
    send.setAttribute('aria-label', 'Ver sugestão');
    send.setAttribute('data-guide-suggest', '');
    send.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"></path></svg>';
    // Falar em vez de digitar, com o reconhecimento do próprio navegador; sem ele, o botão nem aparece.
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    let listening = null;
    const mic = Recognition && node('button', 'ai-chat__voice');
    if (mic) {
      mic.type = 'button';
      mic.setAttribute('aria-label', 'Falar');
      mic.setAttribute('aria-pressed', 'false');
      mic.setAttribute('data-guide-voice', '');
      mic.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"></rect><path d="M5 11a7 7 0 0 0 14 0M12 18v3"></path></svg>';
      mic.addEventListener('click', () => {
        if (listening) { listening.stop(); return; }
        const written = field.value.trim();
        const hint = field.placeholder;
        const voice = new Recognition();
        voice.lang = 'pt-BR';
        voice.interimResults = true;
        // O texto aparece enquanto a pessoa fala; quem envia é ela.
        voice.onresult = (event) => {
          const heard = Array.from(event.results, (result) => result[0].transcript).join('').replace(/[.]$/, '');
          field.value = [written, heard].filter(Boolean).join(' ').slice(0, field.maxLength);
        };
        voice.onerror = (event) => {
          if (event.error === 'aborted') return;
          about.textContent = event.error === 'not-allowed' || event.error === 'service-not-allowed'
            ? 'Permita o uso do microfone para falar.'
            : 'Não entendi. Tente de novo.';
          dialog.classList.add('is-asking');
        };
        voice.onend = () => {
          listening = null;
          field.placeholder = hint;
          mic.setAttribute('aria-pressed', 'false');
        };
        dialog.classList.remove('is-asking');
        about.textContent = intro;
        field.placeholder = 'Pode falar...';
        mic.setAttribute('aria-pressed', 'true');
        listening = voice;
        voice.start();
      });
    }
    composer.append(field, ...(mic ? [mic] : []), send);

    const about = node('p', 'ai-chat__about', 'Escreva do seu jeito. A inteligência artificial entende e indica quem resolve.');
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
    const current = (id) => id === round && dialog.isConnected;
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
    const think = async (id, text, answers) => {
      const waiting = node('p', 'ai-chat__ai ai-chat__thinking', 'Pensando...');
      reveal(waiting);
      const reply = await window.KontratAI.ask({ text, answers });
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
        const answer = await think(id, text, next);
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
      const box = node('div', 'ai-chat__ad');
      const quote = node('a', 'doke-btn doke-btn--link', 'Pedir orçamento');
      quote.href = `detalhe-anuncio.html?id=${encodeURIComponent(id)}&orcamento=1`;
      quote.setAttribute('data-guide-quote', '');
      box.append(window.Doke.publicServiceCard.create(item), quote);
      // O que foi contado segue para o orçamento do anúncio em que a pessoa tocar.
      // Antes do clique: a navegação do site pode tomar o clique antes de ele chegar aqui.
      const keep = () => {
        try { sessionStorage.setItem('kontrat.guide.request', JSON.stringify({ service: String(id), text: summary })); } catch { /* sem armazenamento, o formulário abre em branco */ }
      };
      box.addEventListener('pointerdown', keep, true);
      box.addEventListener('focusin', keep);
      return box;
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
      const box = node('div', 'ai-chat__result');
      box.append(node('p', 'ai-chat__note', 'Quer filtrar?'), ask, note, found, retry); // os filtros à vista, antes dos anúncios
      reveal(box);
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
          if (id !== asked || !box.isConnected) return;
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
      dialog.classList.remove('is-empty');
      field.placeholder = 'Escreva outro pedido...';
      return round;
    };
    const options = action('doke-btn doke-btn--link ai-chat__alternative', 'Prefiro escolher em opções', () => { start(); ask(START, []); });

    composer.addEventListener('submit', async (event) => {
      event.preventDefault();
      listening?.abort();
      const text = field.value.trim();
      if (!text) { about.textContent = 'Escreva o que você precisa.'; dialog.classList.add('is-asking'); field.focus(); return; }
      dialog.classList.remove('is-asking');
      field.value = '';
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
      const reply = await think(id, text, []);
      if (!current(id)) return;
      if (reply?.kind === 'unknown') unknown();
      else if (reply) follow(id, reply, text, []);
      else if (!byWords(text)) unknown();
    });
    field.addEventListener('input', () => { dialog.classList.remove('is-asking'); about.textContent = intro; });
    field.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      composer.requestSubmit();
    });

    surface.append(header, title, composer, about, options, thread);
    dialog.append(surface);
    dialog.addEventListener('click', (event) => {
      if (event.target.closest('a[href]')) dialog.close();
    });
    dialog.addEventListener('close', () => {
      listening?.abort();
      dialog.remove();
      document.body.classList.remove('doke-system-dialog-open');
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    });
    const anchor = trigger?.closest('form')?.getBoundingClientRect() || document.querySelector('[data-searchbox]')?.getBoundingClientRect();
    if (anchor?.width) {
      dialog.style.setProperty('--guide-top', `${Math.round(anchor.top)}px`);
      dialog.style.setProperty('--guide-left', `${Math.round(anchor.left)}px`);
      dialog.style.setProperty('--guide-width', `${Math.round(anchor.width)}px`);
    }
    document.body.append(dialog);
    document.body.classList.add('doke-system-dialog-open');
    dialog.showModal();
    // No computador já dá para digitar; no celular o teclado só sobe quando a pessoa tocar.
    (window.matchMedia('(min-width: 641px)').matches ? field : title).focus();
  }

  window.KontratSearchGuide = Object.freeze({ open });
})();
