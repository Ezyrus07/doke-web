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
      `<li data-skill="${key}"><span><i class="doke-skill-icon" aria-hidden="true"></i>${label}</span><progress max="5" value="${Number(data.criteria[key])}" aria-label="${label}"></progress><strong>${decimal(data.criteria[key])}</strong></li>`
    )).join('');
    const tags = data.tags.map((item) => `<li>${escapeHtml(item.tag)} <strong>${Number(item.count)}</strong></li>`).join('');
    return `<div class="profile-reviews-summary">
      <div class="profile-reviews-summary__score"><strong>${decimal(data.average)}</strong><div>${starsHtml(data.average)}<small>${total(data.count)}</small></div></div>
      ${skills ? `<ul class="profile-reviews-summary__skills">${skills}</ul>` : ''}
      ${tags ? `<ul class="profile-reviews-tags">${tags}</ul>` : ''}
    </div>`;
  };

  const itemHtml = (item) => {
    const rated = Object.entries(SKILLS).filter(([key]) => item.criteria?.[key]);
    const skills = rated.map(([key, label]) => `<li data-skill="${key}"><i class="doke-skill-icon" aria-hidden="true"></i>${label} <strong>${Number(item.criteria[key])}</strong></li>`).join('');
    const notes = Object.entries(SKILLS).filter(([key]) => item.criteriaComments?.[key])
      .map(([key, label]) => `<p data-skill="${key}"><i class="doke-skill-icon" aria-hidden="true"></i><strong>${label}:</strong> ${escapeHtml(item.criteriaComments[key])}</p>`).join('');
    const tags = (item.tags || []).map((tag) => `<li>${escapeHtml(tag)}</li>`).join('');
    const date = new Date(item.createdAt).toLocaleDateString('pt-BR', item.anonymous ? { month: 'long', year: 'numeric', timeZone: 'UTC' } : {});
    return `<article class="profile-reviews-item">
      <header>
        <span class="profile-reviews-item__avatar" aria-hidden="true">${escapeHtml(item.author.replace('@', '').slice(0, 2).toUpperCase())}</span>
        <div class="profile-reviews-item__author"><strong>${escapeHtml(item.author)}</strong><span>Pedido verificado${!item.anonymous && item.serviceTitle ? ` em ${escapeHtml(item.serviceTitle)}` : ''}, <time>${escapeHtml(date)}</time></span></div>
        ${starsHtml(item.rating)}
      </header>
      ${item.comment ? `<p class="profile-reviews-item__text">${escapeHtml(item.comment)}</p>` : ''}
      ${skills ? `<ul class="profile-reviews-item__skills">${skills}</ul>` : ''}
      ${notes ? `<div class="profile-reviews-item__notes">${notes}</div>` : ''}
      ${tags ? `<ul class="profile-reviews-tags">${tags}</ul>` : ''}
    </article>`;
  };

  // A página informa o profissional em data-professional-id na seção.
  const show = async (target) => {
    const section = target || document.querySelector('#profile-reviews[data-professional-id], [data-professional-reviews][data-professional-id]');
    const client = window.DokeSupabase?.getClient?.();
    const id = section?.dataset.professionalId || '';
    if (!client || !/^[0-9a-f-]{36}$/i.test(id)) return;
    const { data, error } = await client.rpc('list_professional_reviews', { p_professional_id: id });
    if (error || !data) {
      console.warn('[DokeProfileReviews]', error);
      return;
    }
    section.querySelector('[data-profile-reviews]')?.remove();
    if (section.hasAttribute('data-professional-reviews')) section.hidden = !data.count;
    const empty = section.querySelector('[data-profile-empty-state="profile-reviews"]');
    if (empty) empty.hidden = data.count > 0;
    const counter = section.querySelector('.profile-owner-section-tools > span');
    if (counter) counter.textContent = total(data.count);
    if (data.count) {
      (section.querySelector('.doke-reviews-panel') || section).insertAdjacentHTML('beforeend', `<div data-profile-reviews><div class="profile-reviews">${summaryHtml(data)}<div class="profile-reviews-list">${data.items.map(itemHtml).join('')}</div></div></div>`);
    }
  };

  window.DokeProfileReviews = Object.freeze({ show });
  show();
})();
