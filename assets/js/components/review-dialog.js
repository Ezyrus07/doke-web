/* Avaliação do atendimento: lê e grava na tabela reviews. Quem pode avaliar é decidido pelo banco
   (participante de pedido concluído, uma vez por pedido). Usa a janela padrão do chat. */
(() => {
  if (window.DokeReview) return;

  const client = () => window.DokeSupabase?.getClient?.() || null;
  const currentUserId = async () => (await client()?.auth.getSession())?.data?.session?.user?.id || '';
  const starsText = (rating) => '★★★★★'.slice(0, rating) + '☆☆☆☆☆'.slice(0, 5 - rating);

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  // As telas podem usar o id do banco ou a referência externa do pedido (order_...).
  const findOrders = async (refs) => {
    const groups = [['id', refs.filter((ref) => UUID.test(ref))], ['external_id', refs.filter((ref) => !UUID.test(ref))]];
    const found = await Promise.all(groups.filter(([, values]) => values.length).map(async ([column, values]) => {
      const { data, error } = await client().from('orders').select('id,external_id,client_id,professional_id').in(column, values);
      if (error) throw error;
      return (data || []).map((order) => ({ ...order, ref: order[column] }));
    }));
    return found.flat();
  };

  // Serviço que não aconteceu não tem o que avaliar (mesmo critério da política no banco).
  const NOT_ALLOWED = -1;
  const serviceDidNotHappen = (dispute) => dispute.reason === 'Serviço não realizado' || (dispute.description || dispute.reasonCode) === 'professional_absent';
  const blockedOrders = async (ids) => {
    const { data, error } = await client().from('payment_disputes').select('order_id,reason,description').eq('status', 'refunded').in('order_id', ids);
    if (error) throw error;
    return new Set((data || []).filter(serviceDidNotHappen).map((dispute) => dispute.order_id));
  };

  // Nota do cliente de cada pedido: Map referência -> número (NOT_ALLOWED: não dá para avaliar).
  const load = async (orderRefs) => {
    const refs = (orderRefs || []).filter(Boolean).map(String);
    if (!client() || !refs.length) return new Map();
    const orders = await findOrders(refs);
    if (!orders.length) return new Map();
    const ids = orders.map((order) => order.id);
    const [{ data, error }, blocked] = await Promise.all([client().from('reviews').select('order_id,reviewer_id,rating').in('order_id', ids), blockedOrders(ids)]);
    if (error) throw error;
    return new Map(orders.flatMap((order) => {
      const review = (data || []).find((item) => item.order_id === order.id && item.reviewer_id === order.client_id);
      if (review) return [[order.ref, review.rating]];
      return blocked.has(order.id) ? [[order.ref, NOT_ALLOWED]] : [];
    }));
  };

  const SKILLS = [['qualidade', 'Qualidade'], ['pontualidade', 'Pontualidade'], ['comunicacao', 'Comunicação'], ['organizacao', 'Organização']];
  const SCORE_LABELS = ['', 'Ruim', 'Regular', 'Bom', 'Muito bom', 'Excelente'];

  const stars = (name, legend, modifier = '', icon = '') => {
    // Na linha da habilidade, fieldset com legend quebraria em duas linhas; o grupo mantém o mesmo nome.
    const row = Boolean(modifier);
    const open = row ? `<div class="doke-chat-dialog__stars${modifier}" role="radiogroup" aria-label="${legend}"><span class="doke-chat-dialog__stars-name" aria-hidden="true">${icon}${legend}</span>` : `<fieldset class="doke-chat-dialog__stars"><legend>${legend}</legend>`;
    return `${open}${[5, 4, 3, 2, 1].map((value) => (
    `<input type="radio" name="doke-review-${name}" id="doke-review-${name}-${value}" value="${value}"><label for="doke-review-${name}-${value}" aria-label="${legend}: ${value} de 5">★</label>`
  )).join('')}${row ? '</div>' : '</fieldset>'}`;
  };

  // Indicar aos vizinhos é escolha da pessoa: vem desmarcado e some quando a avaliação é anônima.
  const neighborFields = (communities) => communities.map((row) => `<label class="doke-chat-dialog__anonymous" data-review-neighbor><span><strong>Indicar aos vizinhos</strong><small>${escapeText(row.name)}</small></span><span class="doke-switch"><input type="checkbox" name="doke-review-neighbor" value="${escapeText(row.id)}"><span></span></span></label>`).join('');
  const escapeText = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
  const neighborCommunities = async () => {
    const { data, error } = await client().rpc('recommendable_communities');
    return error ? [] : data || [];
  };

  const skillFields = () => SKILLS.map(([key, label]) => `<div class="doke-chat-dialog__skill" data-skill="${key}">${stars(key, label, ' doke-chat-dialog__stars--row', '<span class="doke-skill-icon" aria-hidden="true"></span>')}<details><summary>Comentar ${label.toLowerCase()}</summary><input class="doke-input" type="text" maxlength="300" data-review-note="${key}" aria-label="Comentário sobre ${label.toLowerCase()}"></details></div>`).join('');

  const commentFields = (communities) => `
    <textarea class="doke-chat-dialog__text" rows="3" maxlength="1000" aria-label="Comentário (opcional)" placeholder="Como foi sua experiência? (opcional)"></textarea>
    <label class="doke-chat-dialog__anonymous"><span><strong>Avaliar como anônimo</strong><small>Seu nome e o serviço não aparecem</small></span><span class="doke-switch"><input type="checkbox" data-review-anonymous><span></span></span></label>
    ${neighborFields(communities)}
    <p class="doke-chat-dialog__empty">Depois de enviada, não dá para editar.</p>`;

  const score = (dialog, name) => Number(dialog.querySelector(`input[name="doke-review-${name}"]:checked`)?.value) || 0;

  const save = async (orderRef, form) => {
    const userId = await currentUserId();
    const [order] = await findOrders([String(orderRef)]);
    if (!order) throw new Error('Pedido não encontrado.');
    const { error } = await client().from('reviews').insert({
      order_id: order.id,
      reviewer_id: userId,
      reviewed_user_id: order.professional_id,
      rating: form.rating,
      comment: form.comment || null,
      ...(Object.keys(form.criteria).length ? { criteria: form.criteria } : {}),
      ...(Object.keys(form.criteriaComments).length ? { criteria_comments: form.criteriaComments } : {}),
      ...(form.anonymous ? { anonymous: true } : {}),
      status: 'published'
    });
    // 23505: este pedido já foi avaliado em outro aparelho.
    if (error && error.code !== '23505') throw error;
    const rating = error ? (await load([order.id])).get(order.id) || 0 : form.rating;
    // A avaliação já foi gravada; se a indicação falhar, a confirmação avisa em vez de desfazer.
    const results = error || form.anonymous ? [] : await Promise.all(form.neighbors.map((communityId) => client().rpc('recommend_to_neighbors', { p_order_id: order.id, p_community_id: communityId })));
    return rating ? { rating, orderId: order.id, recommendFailed: results.some((result) => result.error) } : null;
  };

  // Abre a janela, grava e confirma na tela. Resolve com { rating, orderId } ou null se a pessoa fechar.
  const ask = async (orderRef, { administrative = false } = {}) => {
    if (!window.DokeChatDialog || !client()) return null;
    // Um botão antigo na tela não pode levar a três etapas que o banco vai recusar no fim.
    const current = (await load([orderRef]).catch(() => new Map())).get(String(orderRef));
    if (current === NOT_ALLOWED) {
      await window.DokeChatDialog.open({ title: 'Avaliação indisponível', confirmText: 'Fechar', cancelText: '', bodyHtml: '<p class="doke-chat-dialog__empty">Este pedido foi reembolsado porque o serviço não aconteceu.</p>' });
      return null;
    }
    const rating = await window.DokeChatDialog.open({
      title: administrative ? 'Como foi sua experiência?' : 'Como foi o serviço?',
      confirmText: 'Continuar',
      cancelText: 'Avaliar depois',
      bodyHtml: `${stars('rating', 'Nota geral')}<p class="doke-chat-dialog__empty" data-review-score-label aria-live="polite">Toque nas estrelas para avaliar</p>`,
      collect: (dialog) => score(dialog, 'rating'),
      onMount: (dialog) => {
        const confirm = dialog.querySelector('[data-dialog-confirm]');
        confirm.disabled = true;
        dialog.addEventListener('change', () => {
          const value = score(dialog, 'rating');
          confirm.disabled = !value;
          if (value) dialog.querySelector('[data-review-score-label]').textContent = SCORE_LABELS[value];
        });
      }
    });
    if (!rating) return null;
    const details = await window.DokeChatDialog.open({
      title: 'O que você conseguiu avaliar?',
      confirmText: 'Continuar',
      cancelText: 'Avaliar depois',
      bodyHtml: `<p class="doke-chat-dialog__empty">Se quiser, avalie só as habilidades que pôde observar.</p>${skillFields()}
        <button class="doke-btn doke-btn--ghost" type="button" data-dialog-option="skip">Pular esta etapa</button>`,
      collect: (dialog) => ({
        criteria: Object.fromEntries(SKILLS.map(([key]) => [key, score(dialog, key)]).filter(([, value]) => value)),
        criteriaComments: Object.fromEntries(Array.from(dialog.querySelectorAll('[data-review-note]'), (input) => [input.dataset.reviewNote, input.value.trim()]).filter(([, value]) => value))
      })
    });
    if (!details) return null;
    const communities = administrative ? [] : await neighborCommunities().catch(() => []);
    const sent = await window.DokeChatDialog.open({
      title: 'Quer acrescentar um comentário?',
      confirmText: 'Enviar avaliação',
      cancelText: 'Avaliar depois',
      bodyHtml: commentFields(communities),
      busyText: 'Enviando...',
      errorText: 'Não foi possível enviar a avaliação. Confira a internet e tente novamente.',
      submit: (form) => save(orderRef, form),
      collect: (dialog) => ({
        rating,
        criteria: details.criteria || {},
        criteriaComments: details.criteriaComments || {},
        comment: dialog.querySelector('textarea').value.trim(),
        anonymous: dialog.querySelector('[data-review-anonymous]').checked,
        neighbors: Array.from(dialog.querySelectorAll('input[name="doke-review-neighbor"]:checked'), (input) => input.value)
      }),
      onMount: (dialog) => dialog.addEventListener('change', () => {
        const anonymous = dialog.querySelector('[data-review-anonymous]').checked;
        dialog.querySelectorAll('[data-review-neighbor]').forEach((node) => { node.hidden = anonymous; });
      })
    });
    if (sent) {
      window.DokeChatDialog.open({
        title: 'Avaliação enviada',
        confirmText: 'Fechar',
        cancelText: '',
        bodyHtml: '<svg class="doke-success-check" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" pathLength="1"></circle><path d="M20 33l8 8 17-18" pathLength="1"></path></svg><p class="doke-chat-dialog__done" role="status">Obrigado! Sua avaliação já está no perfil do profissional.</p>'
          + (sent.recommendFailed ? '<p class="doke-chat-dialog__empty" role="alert">A indicação aos vizinhos não foi registrada.</p>' : '')
      });
    }
    return sent;
  };

  // Avaliação de produto: nota, comentário e até 3 fotos de como chegou. O banco confere quem pode.
  const PHOTO_BUCKET = 'product-review-media';
  // Envia as fotos para a pasta de quem está logado e grava com os ids; se a gravação falhar, as fotos saem.
  const withPhotos = async (api, bucket, files, save, photoId = () => window.crypto.randomUUID()) => {
    const userId = (await api.auth.getSession()).data?.session?.user?.id;
    const paths = [];
    const ids = [];
    try {
      for (const file of files) {
        const id = photoId();
        const photo = await window.DokePortfolioComposer.shrink(file);
        const sent = await api.storage.from(bucket).upload(userId + '/' + id, photo, { contentType: photo.type });
        if (sent.error) throw sent.error;
        paths.push(userId + '/' + id);
        ids.push(id);
      }
      const result = await save(ids);
      if (result.error) throw result.error;
      return result;
    } catch (failure) {
      if (paths.length) await api.storage.from(bucket).remove(paths);
      throw failure;
    }
  };
  // Produto comprado e item alugado usam a mesma janela; muda o texto e a função que grava.
  const askItem = (api, { title, name, photosLabel, repeated, rpc, ids }) => window.DokeChatDialog.open({
    title,
    confirmText: 'Enviar avaliação',
    cancelText: 'Avaliar depois',
    bodyHtml: `<p class="doke-chat-dialog__empty">${escapeText(name)}</p>${stars('rating', 'Nota')}
      <textarea class="doke-chat-dialog__text" rows="3" maxlength="1000" aria-label="Comentário (opcional)" placeholder="O que achou? (opcional)"></textarea>
      <label class="doke-upload-card doke-chat-dialog__upload" data-upload-idle="Toque para escolher"><input type="file" accept="image/jpeg,image/png,image/webp" multiple data-review-photos><span>${photosLabel} (até 3)</span><small data-upload-status aria-live="polite">Toque para escolher</small></label>
      <p class="doke-chat-dialog__empty">A avaliação é pública e não dá para editar.</p>`,
    busyText: 'Enviando...',
    errorText: (failure) => String(failure?.message).includes('REVIEW_EXISTS') ? repeated
      : 'Não foi possível enviar a avaliação. Confira a internet e tente novamente.',
    submit: async (form) => {
      await withPhotos(api, PHOTO_BUCKET, form.files, (photos) => api.rpc(rpc, { ...ids, p_rating: form.rating, p_comment: form.comment, p_photos: photos }));
      return true;
    },
    collect: (dialog) => ({
      rating: score(dialog, 'rating'),
      comment: dialog.querySelector('textarea').value.trim(),
      files: Array.from(dialog.querySelector('[data-review-photos]').files).slice(0, 3)
    }),
    onMount: (dialog) => {
      const confirm = dialog.querySelector('[data-dialog-confirm]');
      confirm.disabled = true;
      dialog.addEventListener('change', (event) => {
        confirm.disabled = !score(dialog, 'rating');
        if (!event.target.matches('[data-review-photos]')) return;
        const count = event.target.files.length;
        dialog.querySelector('[data-upload-status]').textContent = count > 3 ? 'Só as 3 primeiras serão enviadas'
          : count ? count + (count > 1 ? ' fotos escolhidas' : ' foto escolhida') : 'Toque para escolher';
      });
    }
  });

  const askProduct = (api, orderId, item) => askItem(api, { title: 'Como chegou o produto?', name: item.name, photosLabel: 'Fotos de como chegou',
    repeated: 'Você já avaliou este produto.', rpc: 'rate_product', ids: { p_order_id: orderId, p_product_id: item.product_id } });
  const askRental = (api, rentalId, name) => askItem(api, { title: 'Como foi o aluguel?', name, photosLabel: 'Fotos do item',
    repeated: 'Você já avaliou este aluguel.', rpc: 'rate_rental', ids: { p_rental_id: rentalId } });

  // O dono avalia quem alugou: nota e um comentário curto, que só outros donos com pedido dessa pessoa leem.
  const askRenter = (api, rentalId, name) => window.DokeChatDialog.open({
    title: 'Como foi alugar para essa pessoa?',
    confirmText: 'Enviar avaliação',
    cancelText: 'Avaliar depois',
    bodyHtml: `<p class="doke-chat-dialog__empty">${escapeText(name)}</p>${stars('rating', 'Nota')}
      <textarea class="doke-chat-dialog__text" rows="3" maxlength="500" aria-label="Comentário (opcional)" placeholder="Como foi a devolução? (opcional)"></textarea>
      <p class="doke-chat-dialog__empty">Só o dono que receber um pedido dessa pessoa vê. Não dá para editar.</p>`,
    busyText: 'Enviando...',
    errorText: (failure) => String(failure?.message).includes('REVIEW_EXISTS') ? 'Você já avaliou este aluguel.'
      : 'Não foi possível enviar a avaliação. Confira a internet e tente novamente.',
    submit: async (form) => {
      const result = await api.rpc('rate_renter', { p_rental_id: rentalId, p_rating: form.rating, p_comment: form.comment });
      if (result.error) throw result.error;
      return true;
    },
    collect: (dialog) => ({ rating: score(dialog, 'rating'), comment: dialog.querySelector('textarea').value.trim() }),
    onMount: (dialog) => {
      const confirm = dialog.querySelector('[data-dialog-confirm]');
      confirm.disabled = true;
      dialog.addEventListener('change', () => { confirm.disabled = !score(dialog, 'rating'); });
    }
  });

  // Toque no lembrete "Conte como foi": abre a avaliação do pedido que veio no endereço.
  async function openFromAddress() {
    const url = new URL(window.location.href);
    const service = url.searchParams.get('avaliar');
    const product = url.searchParams.get('avaliar_produto');
    const api = client();
    const rental = url.searchParams.get('avaliar_aluguel');
    if (!(service || product || rental) || !api || !window.DokeChatDialog) return;
    // Sai do endereço antes de abrir: recarregar a página não pergunta de novo.
    url.searchParams.delete('avaliar');
    url.searchParams.delete('avaliar_produto');
    url.searchParams.delete('avaliar_aluguel');
    window.history.replaceState(window.history.state, '', url.href);
    if (service) return void await ask(service);
    if (rental) {
      const [request, done] = await Promise.all([
        api.from('rental_requests').select('item_name').eq('id', rental).limit(1),
        api.rpc('list_my_rental_reviews', { p_rental_ids: [rental] })
      ]);
      if (request.error || done.error) return console.warn('[KontratReview]', request.error || done.error);
      if (request.data[0] && !done.data.length) await askRental(api, rental, request.data[0].item_name);
      return;
    }
    const [items, reviews] = await Promise.all([
      api.from('product_order_items').select('product_id,name').eq('order_id', product),
      api.rpc('list_my_product_order_reviews', { p_order_ids: [product] })
    ]);
    if (items.error || reviews.error) return console.warn('[KontratReview]', items.error || reviews.error);
    const done = new Set(reviews.data.map((review) => review.product_id));
    for (const item of items.data) {
      if (!item.product_id || done.has(item.product_id)) continue;
      done.add(item.product_id);
      if (!await askProduct(api, product, item)) break;
    }
  }

  const fromAddress = () => openFromAddress().catch((error) => console.warn('[KontratReview]', error));
  document.addEventListener('doke:route-ready', fromAddress);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fromAddress);
  else fromAddress();

  window.DokeReview = Object.freeze({ load, ask, askProduct, askRental, askRenter, openFromAddress, withPhotos, starsText, serviceDidNotHappen, SKILLS });
})();
