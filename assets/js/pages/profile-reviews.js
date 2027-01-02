/* Avaliações do profissional, no perfil e no detalhe do anúncio. Vêm do banco (list_professional_reviews); a tela só mostra. */
(() => {
  if (window.DokeProfileReviews) return;

  const escapeHtml = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const decimal = (value) => Number(value || 0).toFixed(1).replace('.', ',');
  const starsText = (rating) => '★★★★★'.slice(0, rating) + '☆☆☆☆☆'.slice(0, 5 - rating);
  const SKILLS = { qualidade: 'Qualidade', pontualidade: 'Pontualidade', comunicacao: 'Comunicação', organizacao: 'Organização' };
  const total = (count) => `${count} ${count === 1 ? 'avaliação' : 'avaliações'}`;

  const starsHtml = (rating) => `<span class="profile-reviews-stars" role="img" aria-label="Nota ${decimal(rating)} de 5"><span aria-hidden="true">${starsText(Math.round(rating))}</span></span>`;

  const summaryHtml = (data) => {
    const skills = Object.entries(SKILLS).filter(([key]) => data.criteria[key]).map(([key, label]) => (
      `<li data-skill="${key}"><span><i class="doke-skill-icon" aria-hidden="true"></i>${label}</span><strong>${decimal(data.criteria[key])}</strong></li>`
    )).join('');
    const tags = data.tags.map((item) => `<li>${escapeHtml(item.tag)} <strong>${Number(item.count)}</strong></li>`).join('');
    return `<div class="profile-reviews-summary">
      <div class="profile-reviews-summary__score"><strong>${decimal(data.average)}</strong><div>${starsHtml(data.average)}<small>${total(data.count)}</small></div></div>
      ${skills ? `<ul class="profile-reviews-summary__skills">${skills}</ul>` : ''}
      ${tags ? `<ul class="profile-reviews-tags">${tags}</ul>` : ''}
    </div>`;
  };

  const itemHtml = (item) => {
    const notes = Object.entries(SKILLS).filter(([key]) => item.criteriaComments?.[key])
      .map(([key, label]) => `<p data-skill="${key}"><i class="doke-skill-icon" aria-hidden="true"></i><strong>${label}:</strong> ${escapeHtml(item.criteriaComments[key])}</p>`).join('');
    const tags = (item.tags || []).map((tag) => `<li>${escapeHtml(tag)}</li>`).join('');
    const date = new Date(item.createdAt).toLocaleDateString('pt-BR', item.anonymous ? { month: 'long', year: 'numeric', timeZone: 'UTC' } : {});
    return `<article class="profile-reviews-item">
      <header>
        <span class="profile-reviews-item__avatar" aria-hidden="true">${escapeHtml(item.author.replace('@', '').slice(0, 2).toUpperCase())}</span>
        <div class="profile-reviews-item__author"><strong>${escapeHtml(item.author)}</strong><span>${item.verified || 'Pedido verificado'}${!item.anonymous && item.serviceTitle ? ` em ${escapeHtml(item.serviceTitle)}` : ''}, <time>${escapeHtml(date)}</time></span></div>
      </header>
      ${starsHtml(item.rating)}
      ${item.comment ? `<p class="profile-reviews-item__text">${escapeHtml(item.comment)}</p>` : ''}
      ${notes ? `<div class="profile-reviews-item__notes">${notes}</div>` : ''}
      ${tags ? `<ul class="profile-reviews-tags">${tags}</ul>` : ''}
    </article>`;
  };

  // Conquistas: só o que as avaliações de pedidos reais provam. Menos de cinco avaliações ainda é pouco para elogiar.
  const ENOUGH = 5;
  const HIGH = 4.5;
  const achievements = (data) => {
    const list = [];
    const step = [100, 50, 10, 1].find((value) => data.count >= value);
    if (step) list.push(['★', step === 1 ? 'Primeira avaliação' : `${step} avaliações`, 'De clientes com pedido concluído.']);
    if (data.count >= ENOUGH && data.average >= HIGH) list.push(['★', 'Nota alta', `Média ${decimal(data.average)} em ${total(data.count)}.`]);
    Object.entries(SKILLS).forEach(([key, label]) => {
      const scores = data.items.map((item) => Number(item.criteria?.[key])).filter(Boolean);
      const mean = scores.reduce((sum, value) => sum + value, 0) / scores.length;
      if (scores.length >= ENOUGH && mean >= HIGH) list.push([key, label, `Nota ${decimal(mean)} em ${total(scores.length)}.`]);
    });
    return list;
  };

  const showAchievements = (data) => {
    const area = document.getElementById('profile-achievements');
    if (!area) return;
    const list = achievements(data);
    area.querySelector('[data-profile-achievements]')?.remove();
    area.querySelector('[data-profile-empty-state]').hidden = list.length > 0;
    if (!list.length) return;
    area.insertAdjacentHTML('beforeend', `<div class="profile-chip-grid" data-profile-achievements>${list.map(([icon, title, copy]) => `<article class="profile-chip-card">
      <span class="profile-chip-card__icon" aria-hidden="true"${icon === '★' ? '>★' : ` data-skill="${icon}"><i class="doke-skill-icon"></i>`}</span>
      <div><strong>${title}</strong><p>${escapeHtml(copy)}</p></div>
    </article>`).join('')}</div>`);
  };

  // Textos longos ficam em 4 linhas; o botão só existe quando o texto é cortado.
  const addExpanders = (root) => root.querySelectorAll('.profile-reviews-item__text').forEach((text) => {
    if (text.scrollHeight <= text.clientHeight + 1) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'profile-reviews-item__more';
    button.textContent = 'Mostrar mais';
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => {
      const open = text.classList.toggle('is-open');
      button.textContent = open ? 'Mostrar menos' : 'Mostrar mais';
      button.setAttribute('aria-expanded', String(open));
    });
    text.after(button);
  });

  // A página informa o profissional em data-professional-id na seção.
  const show = async (target) => {
    const section = target || document.querySelector('#profile-reviews[data-professional-id], [data-professional-reviews][data-professional-id]');
    const client = window.DokeSupabase?.getClient?.();
    const id = section?.dataset.professionalId || '';
    if (!client || !/^[0-9a-f-]{36}$/i.test(id)) return;
    const { data, error } = await client.rpc('list_professional_reviews', { p_professional_id: id });
    if (error || !Array.isArray(data?.items)) {
      console.warn('[DokeProfileReviews]', error);
      return;
    }
    if (section.id === 'profile-reviews') showAchievements(data);
    section.querySelector('[data-profile-reviews]')?.remove();
    if (section.hasAttribute('data-professional-reviews')) section.hidden = !data.count;
    const empty = section.querySelector('[data-profile-empty-state="profile-reviews"]');
    if (empty) empty.hidden = data.count > 0;
    const counter = section.querySelector('.profile-owner-section-tools > span');
    if (counter) counter.textContent = total(data.count);
    if (data.count) {
      (section.querySelector('.doke-reviews-panel') || section).insertAdjacentHTML('beforeend', `<div data-profile-reviews><div class="profile-reviews">${summaryHtml(data)}<div class="profile-reviews-list">${data.items.map(itemHtml).join('')}</div></div></div>`);
      addExpanders(section);
    }
  };

  // O produto usa o mesmo desenho: devolve os cartões, na ordem recebida, para a página pôr fotos e denúncia.
  const render = (target, data) => {
    target.insertAdjacentHTML('beforeend', `<div data-profile-reviews><div class="profile-reviews">${summaryHtml({ criteria: {}, tags: [], ...data })}<div class="profile-reviews-list">${data.items.map(itemHtml).join('')}</div></div></div>`);
    addExpanders(target);
    return [...target.querySelectorAll('.profile-reviews-item')];
  };

  window.DokeProfileReviews = Object.freeze({ show, render });
  show();
})();
