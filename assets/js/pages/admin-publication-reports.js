// Filas da equipe: denúncias e problemas de pedidos de produto e de aluguel. Quem decide o que a pessoa pode ver e fazer é o banco.
(function (root) {
  'use strict';
  if (root.KontratAdminPublicationReports) return;

  const node = (tag, className, text) => {
    const el = document.createElement(tag);
    el.className = className;
    if (text) el.textContent = text;
    return el;
  };
  const empty = (list, text) => {
    const box = node('div', 'doke-empty-state doke-empty-state--compact');
    box.append(node('p', '', text));
    list.replaceChildren(box);
  };

  // Vindo pela navegação interna o SDK pode ainda estar chegando.
  async function supabase() {
    const sdk = document.querySelector('script[src*="@supabase/supabase-js"]');
    if (!root.supabase && sdk) await new Promise((done) => {
      sdk.addEventListener('load', done, { once: true });
      sdk.addEventListener('error', done, { once: true });
    });
    const client = root.DokeSupabase?.getClient();
    if (!client) throw new Error('Autoridade indisponível.');
    return client;
  }

  async function render() {
    const list = document.querySelector('[data-admin-reports]');
    if (!list) return;
    try {
      const client = await supabase();
      const reports = await client.from('professional_portfolio_reports').select('post_id, reason, created_at')
        .is('resolved_at', null).order('created_at').limit(50);
      if (reports.error) throw reports.error;
      const community = await client.rpc('list_community_post_reports');
      if (community.error) throw community.error;
      const ratings = await client.rpc('list_product_review_reports');
      if (ratings.error) throw ratings.error;
      const ratingReports = ratings.data || [];
      const byPost = Map.groupBy(reports.data, (report) => report.post_id);
      const badge = document.querySelector('[data-admin-stat="reports"]');
      if (badge) {
        badge.textContent = byPost.size + community.data.length + ratingReports.length;
        badge.hidden = !(byPost.size + community.data.length + ratingReports.length);
      }
      if (!reports.data.length && !community.data.length && !ratingReports.length) return empty(list, 'Nenhuma denúncia em aberto.');
      const posts = reports.data.length
        ? await client.from('professional_portfolio_posts').select('*').in('id', [...byPost.keys()])
        : { data: [] };
      if (posts.error) throw posts.error;
      const communityCards = community.data.map((report) => communityCard(client, report));
      const cards = await Promise.all(posts.data.map(async (post) => {
        const card = node('article', 'admin-list-item');
        const reasons = byPost.get(post.id);
        card.append(
          node('h3', 'admin-list-item__title', post.description || 'Publicação sem descrição'),
          ...reasons.map((report) => node('p', 'admin-list-item__copy', 'Motivo: ' + report.reason))
        );
        const actions = node('div', 'admin-list-item__actions');
        // Todas as fotos: a que motivou a denúncia pode não ser a primeira.
        const base = post.professional_id + '/' + post.id;
        const photos = await client.storage.from('professional-portfolio').createSignedUrls(
          Array.from({ length: post.photo_count }, (_, index) => base + (index ? '-' + (index + 1) : '')), 3600);
        (photos.data || []).filter((photo) => photo.signedUrl).forEach((photo, index) => {
          const link = node('a', 'doke-btn doke-btn--ghost doke-btn--sm',
            post.photo_count > 1 ? 'Ver foto ' + (index + 1) : 'Ver foto');
          link.href = photo.signedUrl;
          link.target = '_blank';
          link.rel = 'noopener';
          actions.append(link);
        });
        for (const [label, hide, style] of [['Ocultar publicação', true, 'danger'], ['Ignorar denúncia', false, 'tonal']]) {
          const button = node('button', 'doke-btn doke-btn--sm doke-btn--' + style, label);
          button.type = 'button';
          button.addEventListener('click', () => resolve(client, post.id, hide, button));
          actions.append(button);
        }
        if (post.has_video) {
          const video = await client.storage.from('professional-portfolio').createSignedUrl(base + '-2', 3600);
          if (video.data) {
            const link = node('a', 'doke-btn doke-btn--ghost doke-btn--sm', 'Ver vídeo');
            link.href = video.data.signedUrl;
            link.target = '_blank';
            link.rel = 'noopener';
            actions.append(link);
          }
        }
        card.append(actions);
        return card;
      }));
      const ratingCards = await Promise.all(ratingReports.map((report) => ratingCard(client, report)));
      list.replaceChildren(...ratingCards, ...communityCards, ...cards);
    } catch {
      empty(list, 'Não foi possível carregar as denúncias.');
    }
  }

  function count(name, value) {
    const badge = document.querySelector('[data-admin-stat="' + name + '"]');
    if (!badge) return;
    badge.textContent = String(value);
    badge.hidden = !value;
  }

  // Contestações de serviço e de produto: um tipo por vez.
  document.addEventListener('click', (event) => {
    const picked = event.target.closest('[data-admin-kind-tab]')?.dataset.adminKindTab;
    if (!picked) return;
    document.querySelectorAll('[data-admin-kind-tab]').forEach((tab) => {
      const active = tab.dataset.adminKindTab === picked;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-pressed', String(active));
    });
    document.querySelector('[data-admin-disputes]').hidden = picked !== 'services';
    document.querySelector('[data-admin-product-cases]').hidden = picked !== 'products';
    document.querySelector('[data-admin-sellers]').hidden = picked !== 'sellers';
  });

  // Problema de produto sem acordo: aparece em Contestações, só para administrador.
  async function renderProductCases() {
    const list = document.querySelector('[data-admin-product-cases]');
    if (!list) return;
    try {
      const client = await supabase();
      // Antes de listar, traz para a fila o que passou do prazo. Quem não é da equipe recebe erro na lista.
      await client.rpc('sync_product_refunds');
      const { data, error } = await client.rpc('list_product_refund_cases');
      if (error?.code === '42501') return list.replaceChildren();
      if (error) throw error;
      const rentals = await client.rpc('list_rental_cases');
      if (rentals.error) throw rentals.error;
      const total = data.length + rentals.data.length;
      list.replaceChildren(...data.map((item) => productCaseCard(client, item)), ...rentals.data.map((item) => rentalCaseCard(client, item)));
      if (!total) empty(list, 'Nenhum problema de produto ou aluguel para decidir.');
      const bar = document.querySelector('[data-admin-kind]');
      if (!bar) return;
      bar.hidden = false;
      const services = Number(document.querySelector('[data-admin-stat="dispute-services"]')?.textContent) || 0;
      count('product-cases', total);
      count('disputes', services + total);
    } catch {
      empty(list, 'Não foi possível carregar os problemas de produtos.');
    }
  }

  // Quem tem aviso ou está pausado. Só a equipe libera.
  async function renderSellers() {
    const list = document.querySelector('[data-admin-sellers]');
    if (!list) return;
    try {
      const client = await supabase();
      const { data, error } = await client.rpc('list_seller_penalties');
      if (error?.code === '42501') return list.replaceChildren();
      if (error) throw error;
      list.replaceChildren(...data.map((item) => sellerCard(client, item)));
      if (!data.length) empty(list, 'Nenhum vendedor com aviso.');
      count('sellers', data.filter((item) => item.suspended_at).length);
    } catch {
      empty(list, 'Não foi possível carregar os vendedores.');
    }
  }

  function sellerCard(client, item) {
    const card = node('article', 'admin-list-item');
    card.append(
      node('h3', 'admin-list-item__title', '@' + item.username),
      node('p', 'admin-list-item__copy', item.suspended_at
        ? 'Pausado em ' + new Date(item.suspended_at).toLocaleDateString('pt-BR') + ' · ' + item.warnings + ' decisões a favor do cliente'
        : 'Aviso ' + item.warnings + ' de 3')
    );
    if (!item.suspended_at) return card;
    const actions = node('div', 'admin-list-item__actions');
    const lift = node('button', 'doke-btn doke-btn--sm doke-btn--primary', 'Liberar');
    lift.type = 'button';
    lift.addEventListener('click', async () => {
      if (!await root.DokeDialog.confirm('Produtos e anúncios voltam ao ar e a contagem recomeça.', { title: 'Liberar @' + item.username + '?', confirmText: 'Liberar' })) return;
      lift.disabled = true;
      const { error } = await client.rpc('lift_seller_suspension', { p_user_id: item.user_id });
      if (error) {
        lift.disabled = false;
        return root.DokeDialog.alert('Não foi possível liberar. Atualize e confira.', { title: 'Vendedor pausado' });
      }
      await renderSellers();
    });
    actions.append(lift);
    card.append(actions);
    return card;
  }

  function productCaseCard(client, item) {
    const card = node('article', 'admin-list-item');
    const total = (item.total_cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    card.append(
      node('h3', 'admin-list-item__title', item.items),
      node('p', 'admin-list-item__copy', 'Cliente @' + item.buyer_username + ' · vendedor @' + item.seller_username + ' · ' + total + (item.received ? ' · recebido' : ' · não confirmado o recebimento')),
      node('p', 'admin-list-item__copy', 'Relato: ' + item.reason),
      node('p', 'admin-list-item__copy', item.declined_reason ? 'Quem vende recusou: ' + item.declined_reason : 'Quem vende não respondeu.')
    );
    const failed = () => root.DokeDialog?.alert?.('Não foi possível concluir. Atualize e confira.', { title: 'Problema no pedido' });
    const decide = (accept, reason) => client.rpc('decide_product_refund_case', { p_order_id: item.order_id, p_accept: accept, p_reason: reason });
    const actions = node('div', 'admin-list-item__actions');
    const add = (label, style, action) => {
      const button = node('button', 'doke-btn doke-btn--sm doke-btn--' + style, label);
      button.type = 'button';
      button.addEventListener('click', async () => {
        button.disabled = true;
        try { await action(); } catch { failed(); }
        button.disabled = false;
      });
      actions.append(button);
    };
    add('Reembolsar', 'primary', async () => {
      if (!await root.DokeDialog.confirm('O pedido é desfeito. É um teste: nenhum valor é movimentado.', { title: 'Reembolsar o cliente?', confirmText: 'Reembolsar' })) return;
      const { error } = await decide(true, '');
      if (error) throw error;
      await renderProductCases();
    });
    add('Manter recusa', 'tonal', async () => {
      const done = await root.DokeChatDialog.open({
        title: 'Por que manter a recusa?',
        confirmText: 'Manter recusa',
        bodyHtml: '<textarea class="doke-chat-dialog__text" rows="3" maxlength="500" aria-label="Motivo" placeholder="Os dois lados vão ler"></textarea>',
        collect: (dialog) => dialog.querySelector('textarea').value.trim(),
        errorText: 'Escreva o motivo. Se já escreveu, atualize e confira.',
        submit: async (reason) => {
          const { error } = await decide(false, reason);
          if (error) throw error;
          return true;
        }
      });
      if (done) await renderProductCases();
    });
    if (item.photo_path) add('Ver foto', 'ghost', async () => {
      const { data, error } = await client.storage.from('product-problem-media')
        .download(item.photo_path, {}, { cache: 'no-store' });
      if (!card.isConnected) return;
      if (error || !data) {
        await root.DokeDialog?.alert?.('Não foi possível abrir a foto. Confira se a disputa ainda está em análise.', { title: 'Foto da disputa' });
        return;
      }
      const url = URL.createObjectURL(data);
      try {
        await root.DokeChatDialog.open({
          title: 'Foto da disputa',
          bodyHtml: '<img alt="Foto enviada na disputa">',
          onMount: (dialog) => { dialog.querySelector('img').src = url; }
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    });
    add('Ver conversa', 'ghost', async () => {
      const { data, error } = await client.rpc('list_product_order_messages', { p_order_id: item.order_id });
      if (error) throw error;
      await root.DokeChatDialog.thread({ title: 'Conversa entre os dois', messages: data.map((row) => ({ text: row.body, author: row.author_username })) });
    });
    for (const [label, party] of [['Contatar cliente', 'buyer'], ['Contatar vendedor', 'seller']]) {
      add(label, 'ghost', async () => {
        const { data, error } = await client.rpc('open_product_support_ticket', { p_order_id: item.order_id, p_party: party });
        if (error) throw error;
        await root.KontratSupportTickets.open(data, { staff: true });
      });
    }
    card.append(actions);
    return card;
  }

  const money = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const toCents = (value) => {
    const text = String(value || '').replace(/R\$|\s/g, '');
    return Math.round(Number(text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text || NaN) * 100);
  };

  function rentalCaseCard(client, item) {
    const card = node('article', 'admin-list-item');
    card.append(
      node('h3', 'admin-list-item__title', item.item_name),
      node('p', 'admin-list-item__copy', 'Aluguel · quem alugou @' + item.renter_username + ' · dono @' + item.owner_username
        + ' · diárias ' + money(item.rent_cents) + ' · caução ' + money(item.deposit_cents)),
      node('p', 'admin-list-item__copy', (item.opened_by_owner ? 'O dono informou: ' : 'Quem alugou informou: ') + item.reason
        + (!item.opened_by_owner ? ' · pede o dinheiro de volta'
        : item.asked_cents ? ' · pede ' + money(item.asked_cents) + ' da caução' : ' · pede ficar com as diárias; a caução volta')),
      node('p', 'admin-list-item__copy', item.answer ? 'Resposta: ' + item.answer : 'A outra pessoa não respondeu.'),
      node('p', 'admin-list-item__copy', (item.received ? 'Retirada confirmada' : 'Retirada não confirmada') + ' · ' + (item.returned ? 'devolução marcada' : 'devolução não marcada'))
    );
    const actions = node('div', 'admin-list-item__actions');
    const add = (label, style, action) => {
      const button = node('button', 'doke-btn doke-btn--sm doke-btn--' + style, label);
      button.type = 'button';
      button.addEventListener('click', async () => {
        button.disabled = true;
        try { await action(); } catch { root.DokeDialog?.alert?.('Não foi possível concluir. Atualize e confira.', { title: 'Problema no aluguel' }); }
        button.disabled = false;
      });
      actions.append(button);
    };
    add('Decidir', 'primary', async () => {
      const field = (label, hint) => '<input class="doke-chat-dialog__text" inputmode="decimal" aria-label="' + label + '" placeholder="' + label + ' (' + hint + ')">';
      const done = await root.DokeChatDialog.open({
        title: 'Decidir o aluguel',
        confirmText: 'Decidir',
        bodyHtml: field('Caução para o dono', 'até ' + money(item.deposit_cents)) + field('Diárias devolvidas', 'até ' + money(item.rent_cents))
          + '<textarea class="doke-chat-dialog__text" rows="3" maxlength="500" aria-label="Motivo" placeholder="Os dois lados vão ler"></textarea>',
        collect: (dialog) => ({ owner: toCents(dialog.querySelectorAll('input')[0].value), refund: toCents(dialog.querySelectorAll('input')[1].value),
          reason: dialog.querySelector('textarea').value.trim() }),
        errorText: 'Confira os dois valores e escreva o motivo.',
        submit: async ({ owner, refund, reason }) => {
          if (!(owner >= 0 && owner <= item.deposit_cents && refund >= 0 && refund <= item.rent_cents) || reason.length < 3) throw new Error('DOKE_RENTAL_AMOUNT');
          const { error } = await client.rpc('decide_rental_case', { p_id: item.rental_id, p_owner_cents: owner, p_refund_cents: refund, p_reason: reason });
          if (error) throw error;
          return true;
        }
      });
      if (done) await renderProductCases();
    });
    const paths = (item.photo_paths || []).filter(Boolean);
    paths.forEach((path, index) => {
      const label = paths.length === 1 ? 'Ver foto' : 'Ver foto ' + (index + 1);
      add(label, 'ghost', async () => {
        const { data, error } = await client.storage.from('rental-photos')
          .download(path, {}, { cache: 'no-store' });
        if (!card.isConnected) return;
        if (error || !data) {
          await root.DokeDialog?.alert?.('Não foi possível abrir a foto. Confira se a disputa ainda está em análise.', { title: 'Foto do aluguel' });
          return;
        }
        const url = URL.createObjectURL(data);
        try {
          await root.DokeChatDialog.open({
            title: 'Foto do aluguel',
            bodyHtml: '<img alt="Foto enviada no aluguel">',
            onMount: (dialog) => { dialog.querySelector('img').src = url; }
          });
        } finally {
          URL.revokeObjectURL(url);
        }
      });
    });
    card.append(actions);
    return card;
  }

  // Denúncia de avaliação de produto: nota, texto e fotos bastam para decidir.
  async function ratingCard(client, report) {
    const card = node('article', 'admin-list-item');
    card.append(
      node('h3', 'admin-list-item__title', report.body || 'Avaliação sem comentário'),
      node('p', 'admin-list-item__copy', report.product_name + ' · nota ' + report.rating + (report.author_username ? ' · autor @' + report.author_username : '')),
      node('p', 'admin-list-item__copy', 'Motivo: ' + report.reason)
    );
    const actions = node('div', 'admin-list-item__actions');
    const photos = report.photo_paths?.length ? await client.storage.from('product-review-media').createSignedUrls(report.photo_paths, 3600) : { data: [] };
    (photos.data || []).filter((photo) => photo.signedUrl).forEach((photo, index) => {
      const link = node('a', 'doke-btn doke-btn--ghost doke-btn--sm', report.photo_paths.length > 1 ? 'Ver foto ' + (index + 1) : 'Ver foto');
      link.href = photo.signedUrl;
      link.target = '_blank';
      link.rel = 'noopener';
      actions.append(link);
    });
    for (const [label, hide, style] of [['Ocultar avaliação', true, 'danger'], ['Ignorar denúncia', false, 'tonal']]) {
      const button = node('button', 'doke-btn doke-btn--sm doke-btn--' + style, label);
      button.type = 'button';
      button.addEventListener('click', async () => {
        if (hide && !await root.DokeDialog.confirm('Ela e as fotos saem da página do produto.', { title: 'Ocultar avaliação?', confirmText: 'Ocultar', danger: true })) return;
        button.disabled = true;
        const { error } = await client.rpc('resolve_product_review_report', { p_report_id: report.report_id, p_hide: hide });
        if (error) {
          button.disabled = false;
          root.DokeDialog?.alert?.('Não foi possível concluir. Tente novamente.', { title: 'Denúncias' });
          return;
        }
        render();
      });
      actions.append(button);
    }
    card.append(actions);
    return card;
  }

  // Denúncia de publicação de comunidade: texto, autor e motivo bastam para decidir.
  function communityCard(client, report) {
    const card = node('article', 'admin-list-item');
    card.append(
      node('h3', 'admin-list-item__title', report.body),
      node('p', 'admin-list-item__copy', 'Comunidade: ' + report.community_name + (report.author_username ? ' · autor @' + report.author_username : '')),
      node('p', 'admin-list-item__copy', 'Motivo: ' + report.reason)
    );
    const actions = node('div', 'admin-list-item__actions');
    for (const [label, hide, style] of [['Ocultar publicação', true, 'danger'], ['Ignorar denúncia', false, 'tonal']]) {
      const button = node('button', 'doke-btn doke-btn--sm doke-btn--' + style, label);
      button.type = 'button';
      button.addEventListener('click', () => resolveCommunity(client, report.report_id, hide, button));
      actions.append(button);
    }
    card.append(actions);
    return card;
  }

  async function resolveCommunity(client, reportId, hide, button) {
    if (hide && !await root.DokeDialog.confirm('Ela deixa de aparecer na comunidade.',
      { title: 'Ocultar publicação?', confirmText: 'Ocultar', danger: true })) return;
    button.disabled = true;
    const { error } = await client.rpc('resolve_community_post_report', { p_report_id: reportId, p_hide: hide });
    if (error) {
      button.disabled = false;
      root.DokeDialog?.alert?.('Não foi possível concluir. Tente novamente.', { title: 'Denúncias' });
      return;
    }
    render();
  }

  async function resolve(client, postId, hide, button) {
    if (hide && !await root.DokeDialog.confirm('Ela deixa de aparecer para o público e o profissional é avisado.',
      { title: 'Ocultar publicação?', confirmText: 'Ocultar', danger: true })) return;
    button.disabled = true;
    const { error } = await client.rpc('resolve_portfolio_report', { p_post: postId, p_hide: hide });
    if (error) {
      button.disabled = false;
      root.DokeToast?.error?.('Não foi possível concluir. Tente novamente.');
      return;
    }
    render();
  }

  const renderAll = () => { render(); renderProductCases(); renderSellers(); };
  root.KontratAdminPublicationReports = Object.freeze({ render: renderAll });
  document.addEventListener('doke:route-ready', renderAll);
  renderAll();
})(window);
