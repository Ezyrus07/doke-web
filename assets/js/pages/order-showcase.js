// Foto do serviço aprovado no portfólio: o profissional pede, o cliente autoriza (e pode retirar), o profissional publica.
(() => {
  if (window.KontratOrderShowcase) return;

  const RETRY = 'Não foi possível concluir agora. Tente de novo.';
  const entries = new Map();
  const checked = new Map();
  const client = () => window.DokeSupabase?.getClient?.() || null;
  const changed = () => document.dispatchEvent(new CustomEvent('kontrat:order-showcase-changed'));

  const load = async (id) => {
    const [completion, consent, post] = await Promise.all([
      client().from('order_completions').select('status,evidence_path').eq('order_id', id),
      client().from('portfolio_consents').select('status').eq('order_id', id),
      client().from('professional_portfolio_posts').select('id').eq('order_id', id)
    ]);
    [completion, consent, post].forEach((result) => { if (result.error) throw result.error; });
    const done = completion.data[0];
    return {
      photo: done?.status === 'approved' ? done.evidence_path || '' : '',
      consent: consent.data[0]?.status || '',
      published: post.data.length > 0
    };
  };

  // Busca no servidor (no máximo uma vez por minuto) e avisa só quando mudar.
  const get = (orderId) => {
    const id = String(orderId);
    if (Date.now() - (checked.get(id) || 0) > 60000 && client() && /^[0-9a-f-]{36}$/i.test(id)) {
      checked.set(id, Date.now());
      load(id).then((next) => {
        if (JSON.stringify(next) === JSON.stringify(entries.get(id))) return;
        entries.set(id, next);
        changed();
      }).catch((error) => console.warn('[KontratOrderShowcase]', error));
    }
    return entries.get(id) || null;
  };

  const refresh = (id) => { checked.delete(id); get(id); };

  const button = (kind, data, text) => `<button class="order-card__button order-card__button--${kind} doke-btn doke-btn--${kind === 'primary' ? 'primary' : 'ghost'}" type="button" ${data}><span>${text}</span></button>`;

  // O que o cartão de um pedido concluído mostra para quem está olhando.
  const view = (entry, id, professionalView) => {
    const empty = { note: '', actions: '', waitingViewer: false };
    if (!entry?.photo) return empty;
    if (professionalView) {
      if (entry.published) return empty;
      if (!entry.consent) return { ...empty, actions: button('secondary', `data-showcase-request="${id}"`, 'Pedir para usar a foto') };
      if (entry.consent === 'requested') return { ...empty, note: 'Aguardando o cliente autorizar a foto.' };
      if (entry.consent === 'allowed') return { ...empty, waitingViewer: true, note: 'O cliente autorizou a foto.', actions: button('primary', `data-showcase-publish="${id}"`, 'Publicar no portfólio') };
      return empty;
    }
    if (entry.consent === 'allowed') {
      return { ...empty, note: 'Você autorizou a foto no portfólio.', actions: button('secondary', `data-showcase-withdraw="${id}"`, 'Retirar foto') };
    }
    if (entry.consent !== 'requested') return empty;
    return {
      waitingViewer: true,
      note: 'O profissional quer mostrar a foto do serviço no portfólio.',
      actions: button('primary', `data-showcase-allow="${id}"`, 'Permitir foto') + button('secondary', `data-showcase-deny="${id}"`, 'Não permitir')
    };
  };

  const rpc = async (name, params) => {
    const { error } = await client().rpc(name, params);
    if (error) throw error;
  };

  const publish = async (id, title) => {
    const accepted = await window.DokeDialog.confirm('A foto do serviço fica visível no seu perfil.', { title: 'Publicar no portfólio?', confirmText: 'Publicar' });
    if (!accepted) return false;
    const signed = await client().storage.from('order-evidence-verified').createSignedUrl(entries.get(id).photo, 300);
    if (signed.error) throw signed.error;
    const response = await fetch(signed.data.signedUrl);
    if (!response.ok) throw new Error(RETRY);
    const { data } = await client().auth.getUser();
    await window.DokeProfessionalPortfolioRepository.publish(data.user.id, {
      id: window.crypto.randomUUID(), file: await response.blob(), description: title, orderId: id
    });
    await window.DokeDialog.alert('A foto já está no seu perfil.', { title: 'Publicado' });
  };

  const withdraw = async (id) => {
    const accepted = await window.DokeDialog.confirm('A foto sai do portfólio do profissional e não pode ser autorizada de novo.', { title: 'Retirar a foto?', confirmText: 'Retirar' });
    if (!accepted) return false;
    await rpc('answer_portfolio_photo', { p_order_id: id, p_allow: false });
  };

  const ACTIONS = {
    showcaseWithdraw: withdraw,
    showcaseRequest: (id) => rpc('request_portfolio_photo', { p_order_id: id }),
    showcaseAllow: (id) => rpc('answer_portfolio_photo', { p_order_id: id, p_allow: true }),
    showcaseDeny: (id) => rpc('answer_portfolio_photo', { p_order_id: id, p_allow: false }),
    showcasePublish: publish
  };

  // Antes do clique do cartão, que abriria os detalhes.
  document.addEventListener('click', async (event) => {
    const node = event.target.closest?.('[data-showcase-request], [data-showcase-allow], [data-showcase-deny], [data-showcase-publish], [data-showcase-withdraw]');
    if (!node) return;
    event.preventDefault();
    event.stopPropagation();
    const key = Object.keys(ACTIONS).find((name) => node.dataset[name]);
    const id = node.dataset[key];
    const title = node.closest('.order-card')?.querySelector('.order-card__title')?.textContent.trim().slice(0, 500) || 'Serviço concluído';
    node.disabled = true;
    try {
      // Desistiu na confirmação: o botão volta a funcionar.
      if (await ACTIONS[key](id, title) === false) { node.disabled = false; return; }
    } catch (failure) {
      console.warn('[KontratOrderShowcase]', failure);
      await window.DokeDialog.alert(RETRY, { title: 'Não deu certo' });
      node.disabled = false;
    }
    refresh(id);
  }, true);

  window.KontratOrderShowcase = Object.freeze({ get, view });
})();
