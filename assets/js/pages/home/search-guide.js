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

  // Sem login, erro ou função fora do ar devolvem null: o guia segue pelas palavras conhecidas.
  async function think(text, answers) {
    try {
      const client = window.DokeSupabase?.getClient?.();
      if (!client?.functions || !(await client.auth.getSession()).data?.session) return null;
      const { data, error } = await client.functions.invoke('search-guide-ai', { body: { text, answers } });
      return !error && data?.kind ? data : null;
    } catch (error) {
      console.warn('[KontratSearchGuide]', error);
      return null;
    }
  }

  // A lista de resultados é a autoridade; a página inicial só a carrega quando o guia precisa.
  async function first(service, today) {
    if (!window.Doke?.repositories?.search) await script('assets/js/repositories/search-repository.js?v=20261228-ordem-v3');
    const find = async (extra) => (await window.Doke.services.search.queryPage({ query: service, pageSize: 1, ...extra })).items?.[0] || null;
    // Para hoje, quem atende hoje vem primeiro; sem ninguém, mostra quem faz o serviço.
    return (today && await find({ availableToday: true })) || find();
  }

  function open(trigger) {
    if (document.querySelector('dialog[data-search-guide]')) return;
    const dialog = node('dialog', 'doke-system-dialog');
    dialog.setAttribute('data-search-guide', '');
    dialog.setAttribute('aria-labelledby', 'search-guide-title');
    const surface = node('div', 'doke-system-dialog__surface');
    const header = node('header', 'doke-system-dialog__header');
    const title = node('h2', 'doke-system-dialog__title');
    title.id = 'search-guide-title';
    title.tabIndex = -1;
    const x = action('doke-close-button doke-icon-btn doke-icon-btn--flat', '', () => dialog.close());
    x.setAttribute('aria-label', 'Fechar');
    x.setAttribute('data-guide-close', '');
    x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>';
    header.append(title, x);
    const body = node('div', 'search-guide__body');
    surface.append(header, body);
    dialog.append(surface);

    // Cada tela sabe se redesenhar: Voltar chama a anterior, com o que já foi escrito.
    const screens = [];
    let written = '';
    const show = (screen) => { screens.push(screen); screen(); title.focus(); };
    const back = () => action('doke-btn doke-btn--link', 'Voltar', () => { screens.pop(); screens.at(-1)(); title.focus(); });

    const describe = () => {
      title.textContent = 'Do que você precisa?';
      const field = node('textarea', 'doke-textarea search-guide__text');
      field.rows = 3;
      field.maxLength = 500;
      field.placeholder = 'Ex: meu chuveiro parou de esquentar';
      field.setAttribute('aria-label', 'Descreva o que precisa');
      field.value = written;
      field.addEventListener('input', () => { written = field.value; status.textContent = ''; });
      const status = node('p', 'doke-system-dialog__message search-guide__status');
      status.setAttribute('role', 'status');
      const unknown = () => { status.textContent = 'Ainda não entendi. Conte com outras palavras ou escolha em opções.'; };
      const suggest = action('doke-btn doke-btn--primary doke-btn--pill', 'Ver sugestão', async () => {
        const text = written.trim();
        if (!text) { status.textContent = 'Escreva o que você precisa.'; return; }
        suggest.disabled = true;
        suggest.textContent = 'Analisando...';
        const reply = await think(text, []);
        // Quem saiu da tela enquanto esperava não é puxado de volta.
        if (!suggest.isConnected) return;
        suggest.disabled = false;
        suggest.textContent = 'Ver sugestão';
        if (reply?.kind === 'unknown') { unknown(); return; }
        if (reply) { follow(reply, text, []); return; }
        if (!byWords(text)) unknown();
      });
      suggest.setAttribute('data-guide-suggest', '');
      body.replaceChildren(field, status, suggest, action('doke-btn doke-btn--link', 'Prefiro escolher em opções', () => show(() => ask(START, []))));
    };
    const byWords = (text) => {
      const service = window.DokeSearchData?.problemCategory(text);
      if (!service) return false;
      const [question, options] = DETAILS[service];
      show(() => choose(question, options.map((label) => [label, () => when(service, [text, label])])));
      return true;
    };
    const follow = (reply, text, answers) => {
      if (reply.kind === 'service') { when(reply.service, [text, ...answers.map((item) => item.answer)]); return; }
      show(() => choose(reply.question, reply.options.map((label) => [label, async () => {
        const buttons = [...body.querySelectorAll('button')];
        buttons.forEach((button) => { button.disabled = true; });
        const next = [...answers, { question: reply.question, answer: label }];
        const answer = await think(text, next);
        if (!buttons[0].isConnected) return;
        buttons.forEach((button) => { button.disabled = false; });
        if (answer && answer.kind !== 'unknown') follow(answer, text, next);
        // A IA parou no meio: segue por palavras ou pelas opções.
        else if (!byWords(text)) show(() => ask(START, []));
      }])));
    };
    const choose = (question, options) => {
      title.textContent = question;
      body.replaceChildren(...options.map(([label, pick]) => action('search-guide__option', label, pick)), back());
    };
    const ask = ([question, options], told) => choose(question, options.map(([label, next]) => [label, () => (
      typeof next === 'string' ? when(next, [...told, label]) : show(() => ask(next, []))
    )]));
    const when = (service, told) => show(() => choose('Para quando?', ['Hoje', 'Esta semana', 'Sem pressa'].map((label) => [label,
      () => show(() => answer(service, `${told.map((part) => part.replace(/[.!?]+$/, '')).join('. ')}. Para quando: ${label.toLowerCase()}.`, label === 'Hoje'))])));
    const answer = (service, summary, today) => {
      title.textContent = `Você precisa de ${SERVICES[service]}`;
      const found = node('div', 'search-guide__found');
      const all = node('a', 'doke-btn doke-btn--primary doke-btn--pill', 'Ver quem faz');
      all.href = `resultados.html?q=${encodeURIComponent(service)}`;
      all.setAttribute('data-guide-all', '');
      body.replaceChildren(found, all, back());
      first(service, today).then((item) => {
        if (!item || !found.isConnected) return;
        const id = item.remoteId || item.serviceId || item.id;
        const quote = node('a', 'doke-btn doke-btn--primary doke-btn--pill', 'Pedir orçamento');
        quote.href = `detalhe-anuncio.html?id=${encodeURIComponent(id)}&orcamento=1`;
        quote.setAttribute('data-guide-quote', '');
        // Guardado já ao sugerir: o orçamento também pode ser aberto pelo cartão do anúncio.
        try { sessionStorage.setItem('kontrat.guide.request', JSON.stringify({ service: String(id), text: summary })); } catch { /* sem armazenamento, o formulário abre em branco */ }
        found.append(window.Doke.publicServiceCard.create(item, { searchResult: true }), quote);
        all.textContent = 'Ver outros';
        all.className = 'doke-btn doke-btn--link';
      }).catch((error) => console.warn('[KontratSearchGuide]', error));
    };

    dialog.addEventListener('click', (event) => {
      if (event.target === dialog || event.target.closest('a[href]')) dialog.close();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      document.body.classList.remove('doke-system-dialog-open');
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    });
    document.body.append(dialog);
    document.body.classList.add('doke-system-dialog-open');
    screens.push(describe);
    describe();
    dialog.showModal();
    title.focus();
  }

  window.KontratSearchGuide = Object.freeze({ open });
})();
