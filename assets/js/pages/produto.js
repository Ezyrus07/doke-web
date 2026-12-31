// Página de um produto. Quem pode ver é o banco que decide.
(function (root) {
  'use strict';

  // Roda na abertura direta e a cada vez que o menu troca para esta página.
  function DokeInitProduct() {
    const view = document.querySelector('[data-product-view]');
    const products = root.KontratProfileProducts;
    if (!view || !products || !root.KontratProductView || view.dataset.ready) return;
    view.dataset.ready = 'true';

    const status = view.querySelector('[data-view-status]');
    const { columns, bySort, signedUrls, cents } = products;

    function node(tag, className, text) {
      const element = document.createElement(tag);
      if (className) element.className = className;
      if (text) element.textContent = text;
      return element;
    }

    // Sem produto para mostrar, o desenho de carregamento sai junto.
    function fail(message) {
      view.querySelector('[data-view-skeleton]')?.remove();
      const text = root.document.createElement('strong');
      text.className = 'doke-state__title';
      text.textContent = message;
      const back = root.document.createElement('a');
      back.className = 'doke-btn doke-btn--tonal';
      back.href = 'produtos.html';
      back.textContent = 'Ver outros produtos';
      status.classList.add('doke-empty-state');
      status.replaceChildren(text, back);
    }

    // A página só troca o carregamento quando as fotos estão prontas; foto lenta não segura o resto.
    function painted(images) {
      return Promise.race([Promise.all(images.map((image) => image.decode().catch(() => {}))),
        new Promise((done) => root.setTimeout(done, 4000))]);
    }

    // Preço e desconto mudam aqui mesmo: não passam pela análise.
    function priceEditor(api, row, buttons, refresh) {
      const form = node('form', 'product-view__pricing');
      form.noValidate = true;
      const list = [...row.product_variants].sort(bySort);
      const field = (label, value, mode, length) => {
        const wrap = node('label', 'doke-field');
        const input = node('input', 'doke-input');
        input.type = 'text';
        input.inputMode = mode;
        input.maxLength = length;
        input.value = value;
        wrap.append(node('span', '', label), input);
        form.append(wrap);
        return input;
      };
      const prices = list.map((v) => field(list.length > 1 ? 'Preço de ' + v.label + ' (R$)' : 'Preço (R$)',
        (v.price_cents / 100).toFixed(2).replace('.', ','), 'decimal', 12));
      const discount = field('Desconto em % (opcional)', row.discount_percent || '', 'numeric', 2);
      const error = node('p', 'product-view__pricing-error');
      error.setAttribute('role', 'alert');
      error.hidden = true;
      const save = node('button', 'doke-btn doke-btn--primary', 'Salvar');
      save.type = 'submit';
      const cancel = node('button', 'doke-btn doke-btn--ghost', 'Cancelar');
      cancel.type = 'button';
      const actions = node('div', 'product-view__owner');
      actions.append(cancel, save);
      form.append(error, actions);
      const close = () => { form.replaceWith(buttons); };
      cancel.addEventListener('click', close);
      const say = (text) => { error.textContent = text; error.hidden = false; };
      form.addEventListener('input', () => { error.hidden = true; });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = prices.map((input) => cents(input.value));
        const off = Number(discount.value.trim() || 0);
        if (values.some((value) => !(value >= 100 && value <= 10000000))) return say('O preço vai de R$ 1,00 a R$ 100.000,00.');
        if (!(Number.isInteger(off) && off >= 0 && off <= 90)) return say('O desconto vai de 0 a 90%.');
        save.disabled = true;
        error.hidden = true;
        try {
          // O banco só deixa o dono mudar; nenhuma linha alterada quer dizer que não salvou.
          const write = async (table, patch, id) => {
            const result = await api.from(table).update(patch).eq('id', id).select('id');
            if (result.error || !result.data?.length) throw result.error || new Error('sem permissão');
          };
          for (const [index, variant] of list.entries()) {
            if (values[index] === variant.price_cents) continue;
            await write('product_variants', { price_cents: values[index] }, variant.id);
            variant.price_cents = values[index];
          }
          if (off !== (row.discount_percent || 0)) {
            await write('products', { discount_percent: off }, row.id);
            row.discount_percent = off;
          }
          refresh();
          close();
        } catch (failure) {
          console.warn('[KontratProduct:price]', failure);
          say('Não foi possível salvar. Atualize a página e confira.');
          save.disabled = false;
        }
      });
      return form;
    }

    // Quem não entrou é levado a entrar; o banco confere o resto.
    function cartActions(api, viewer, selected) {
      const add = node('button', 'doke-btn doke-btn--primary', 'Adicionar ao carrinho');
      add.type = 'button';
      const note = node('p', 'product-view__cart-note');
      note.setAttribute('role', 'status');
      note.hidden = true;
      const open = node('a', 'doke-btn doke-btn--tonal', 'Ver carrinho');
      open.href = 'produtos.html?ver=carrinho';
      open.hidden = true;
      add.addEventListener('click', async () => {
        if (!viewer) { root.location.assign('auth/login.html?next=' + encodeURIComponent(root.location.pathname + root.location.search)); return; }
        const variant = selected();
        note.hidden = false;
        if (!variant?.stock) { note.textContent = 'Essa opção está esgotada.'; return; }
        add.disabled = true;
        try {
          const result = await root.KontratCart.add(api, variant.id);
          note.textContent = result === 'added' ? 'Adicionado ao carrinho.' : 'Essa opção já está no carrinho.';
          open.hidden = false;
        } catch (error) {
          console.warn('[KontratProduct:cart]', error);
          note.textContent = 'Não foi possível adicionar. Atualize a página e confira.';
        }
        add.disabled = false;
      });
      return [add, note, open];
    }

    // Primeiro os da mesma categoria; faltando, completa com os mais novos. Sem nenhum, não aparece.
    async function related(api, row) {
      const store = root.KontratStoreCard;
      if (!store) return;
      const ask = async (query) => ((await query.order('created_at', { ascending: false }).limit(9)).data || []).filter((other) => other.id !== row.id);
      const same = await ask(store.onSale(api).eq('mode', row.mode || 'sale').eq('category_id', row.category_id));
      const rest = same.length < 4 ? (await ask(store.onSale(api).eq('mode', row.mode || 'sale'))).filter((other) => !same.some((item) => item.id === other.id)) : [];
      const items = [...same, ...rest].slice(0, 8);
      if (!items.length) return;
      const urls = await signedUrls(api, items);
      const section = node('section', 'product-view__related');
      const list = node('div', 'profile-products__list');
      list.append(...items.map((item) => store.create(item, urls)));
      section.append(node('h2', 'store__heading', same.length ? 'Produtos parecidos' : 'Outros produtos'), list);
      view.append(section);
    }

    // Quem comprou e recebeu conta como chegou. Uma falha aqui não derruba a página.
    async function reviews(api, row, box) {
      const found = await api.from('product_reviews').select('id,reviewer_id,rating,comment,photos,created_at,removed_at')
        .eq('product_id', row.id).order('created_at', { ascending: false }).limit(30);
      if (found.error) throw found.error;
      // A avaliação ocultada pela equipe some também para quem a escreveu.
      const list = (found.data || []).filter((review) => !review.removed_at);
      const viewer = (await api.auth.getSession()).data?.session?.user?.id;
      if (!list.length) return;
      const people = await api.from('user_profiles').select('user_id,username').in('user_id', [...new Set(list.map((review) => review.reviewer_id))]);
      const paths = list.flatMap((review) => (review.photos || []).map((id) => review.reviewer_id + '/' + id));
      const signed = paths.length ? await api.storage.from('product-review-media').createSignedUrls(paths, 3600) : { data: [] };
      const url = new Map((signed.data || []).map((file) => [file.path, file.signedUrl]));
      const average = list.reduce((sum, review) => sum + review.rating, 0) / list.length;
      const nameOf = (review) => {
        const name = people.data?.find((person) => person.user_id === review.reviewer_id)?.username;
        return name ? '@' + name : 'Cliente';
      };
      box.replaceChildren(box.querySelector('h2'));
      const cards = root.DokeProfileReviews.render(box, {
        average,
        count: list.length,
        items: list.map((review) => ({ author: nameOf(review), rating: review.rating, comment: review.comment, createdAt: review.created_at, verified: row.mode === 'rent' ? 'Aluguel verificado' : 'Compra verificada' }))
      });
      list.forEach((review, index) => {
        const item = cards[index];
        const photos = (review.photos || []).map((id) => url.get(review.reviewer_id + '/' + id)).filter(Boolean);
        if (photos.length) {
          const strip = node('div', 'product-view__thumbs');
          photos.forEach((source) => {
            const link = node('a');
            link.href = source;
            link.target = '_blank';
            link.rel = 'noopener';
            const image = node('img');
            image.src = source;
            image.alt = 'Foto de quem avaliou';
            image.loading = 'lazy';
            link.append(image);
            strip.append(link);
          });
          item.append(strip);
        }
        if (viewer && viewer !== review.reviewer_id) {
          const report = node('button', 'doke-btn doke-btn--ghost doke-btn--sm product-view__report', 'Denunciar');
          report.type = 'button';
          report.addEventListener('click', async () => {
            const sent = await root.DokeChatDialog.open({
              title: 'Denunciar avaliação',
              confirmText: 'Enviar denúncia',
              bodyHtml: '<textarea class="doke-chat-dialog__text" rows="3" maxlength="500" aria-label="Motivo" placeholder="O que há de errado?"></textarea>',
              collect: (dialog) => dialog.querySelector('textarea').value.trim(),
              errorText: (failure) => String(failure?.message).includes('REASON') ? 'Escreva o motivo com pelo menos 3 letras.' : 'Não foi possível enviar a denúncia.',
              submit: async (reason) => {
                const result = await api.rpc('report_product_review', { p_review_id: review.id, p_reason: reason });
                if (result.error) throw result.error;
                return true;
              }
            });
            if (sent) { report.disabled = true; report.textContent = 'Denúncia enviada'; }
          });
          item.append(report);
        }
      });
    }

    // Perguntas a quem anuncia, como no serviço.
    function talk(api, row) {
      const section = (id, title, ...content) => {
        const box = node('section', 'product-view__about');
        box.id = id;
        box.append(node('h2', '', title), ...content);
        view.append(box);
        return box;
      };
      const questions = node('div');
      questions.dataset.profileQuestions = '';
      section('perguntas', 'Perguntas e respostas', questions);
      // Na compra avalia quem recebeu; no aluguel, quem usou e devolveu.
      const rented = row.mode === 'rent';
      const rated = section('avaliacoes', 'Avaliações', node('p', '', 'Ainda sem avaliações. Só quem ' + (rented ? 'alugou e devolveu' : 'comprou e recebeu') + ' pode avaliar.'));
      reviews(api, row, rated).catch((error) => console.warn('[KontratProduct:reviews]', error));
      root.KontratProfileQuestions?.mount(row.seller_id, row.id);
    }

    async function start() {
      const api = root.DokeSupabase?.getClient();
      const id = new URLSearchParams(root.location.search).get('id');
      if (!api) { fail('Produtos indisponíveis agora.'); return; }
      const found = id ? await api.from('products').select(columns).eq('id', id) : { data: [] };
      // Sem resposta não é produto que não existe.
      if (found.error) throw found.error;
      const row = found.data?.[0];
      if (!row) { fail('Este produto não está disponível.'); return; }

      const urls = await signedUrls(api, [row]);
      const viewer = (await api.auth.getSession()).data?.session?.user?.id;
      const people = await api.from('user_profiles').select('user_id,username,avatar_url').in('user_id', [row.seller_id]);

      const actions = [];
      let ad = null;
      if (viewer === row.seller_id) {
        const edit = node('a', 'doke-btn doke-btn--tonal', row.mode === 'rent' ? 'Editar anúncio' : 'Editar produto');
        edit.href = 'vender-produto.html?produto=' + row.id;
        const buttons = node('div', 'product-view__owner');
        if (row.review_status !== 'removed' && row.mode !== 'rent') {
          const change = node('button', 'doke-btn doke-btn--primary', 'Preço e desconto');
          change.type = 'button';
          change.addEventListener('click', () => {
            const form = priceEditor(api, row, buttons, ad.refresh);
            buttons.replaceWith(form);
            form.querySelector('input').focus();
          });
          buttons.append(change);
        }
        buttons.append(edit);
        actions.push(buttons);
        if (row.review_status !== 'approved') actions.push(node('p', '', 'Só você e a equipe veem este produto até ele ser aprovado.'));
        if (row.review_reason && row.review_status !== 'pending') actions.push(node('p', '', 'Motivo: ' + row.review_reason));
      } else if (row.mode !== 'rent') {
        actions.push(...cartActions(api, viewer, () => ad.selected()));
      }
      // Aluguel: aqui se pede; os pedidos são acompanhados em Pedidos, para onde os avisos levam.
      if (row.mode === 'rent') {
        if (viewer && root.location.hash === '#aluguel') {
          root.location.replace(viewer === row.seller_id ? 'pedidos.html?aba=vendas&tipo=alugueis' : 'pedidos.html?tipo=alugueis');
          return;
        }
        const rental = root.KontratRentalBox.create(api, row, viewer);
        await rental.load();
        actions.push(rental.box);
      }
      ad = root.KontratProductView.build(row, { urls, person: people.data?.[0], actions });
      const { layout, about } = ad;
      const share = node('button', 'doke-btn doke-btn--ghost doke-btn--sm product-view__share', 'Compartilhar');
      share.type = 'button';
      share.addEventListener('click', () => root.KontratDeviceShare.link(row.name, 'do produto'));
      // Só faz sentido mandar para alguém o que os outros conseguem abrir.
      if (row.review_status === 'approved') layout.querySelector('.product-view__info').append(share);
      const crumbs = node('nav', 'product-view__crumbs');
      crumbs.setAttribute('aria-label', 'Você está em');
      const back = node('a', '', 'Produtos');
      back.href = 'produtos.html';
      const mark = node('span', '', '›');
      mark.setAttribute('aria-hidden', 'true');
      crumbs.append(back, mark, node('span', '', row.name));
      await painted([...layout.querySelectorAll('img')]);
      view.replaceChildren(crumbs, layout, about);
      document.title = 'Kontrat | ' + row.name;
      talk(api, row);
      // Quem veio pelo aviso cai direto na conversa.
      if (['#perguntas', '#aluguel'].includes(root.location.hash)) view.querySelector(root.location.hash)?.scrollIntoView();
      related(api, row).catch((error) => console.warn('[KontratProduct:related]', error));
    }

    start().catch((error) => {
      console.warn('[KontratProduct]', error);
      root.KontratLoadFailed.show(view, 'Não foi possível carregar o produto.');
    });
  }

  root.DokeInitProduct = DokeInitProduct;
  DokeInitProduct();
})(window);
