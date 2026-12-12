/* Avaliações do profissional, no perfil e no detalhe do anúncio. Vêm do banco (list_professional_reviews); a tela só mostra. */
(() => {
  if (window.DokeProfileReviews) return;

  const escapeHtml = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const decimal = (value) => Number(value || 0).toFixed(1).replace('.', ',');
  const starsText = (rating) => '★★★★★'.slice(0, rating) + '☆☆☆☆☆'.slice(0, 5 - rating);
  const SKILLS = { qualidade: 'Qualidade', pontualidade: 'Pontualidade', comunicacao: 'Comunicação', organizacao: 'Organização' };
  const total = (count) => `${count} ${count === 1 ? 'avaliação' : 'avaliações'}`;

  const summaryHtml = (data) => {
    const skills = Object.entries(SKILLS).filter(([key]) => data.criteria[key]).map(([key, label]) => (
      `<li data-skill="${key}"><span>${label}</span><progress max="5" value="${Number(data.criteria[key])}" aria-label="${label}"></progress><strong>${decimal(data.criteria[key])}</strong></li>`
    )).join('');
    const tags = data.tags.map((item) => `<li>${escapeHtml(item.tag)} · ${Number(item.count)}</li>`).join('');
    return `<div class="profile-surface-card profile-reviews-summary">
      <p class="profile-reviews-summary__score"><strong>${decimal(data.average)}</strong><span aria-hidden="true">${starsText(Math.round(data.average))}</span><small>${total(data.count)}</small></p>
      ${skills ? `<ul class="profile-reviews-summary__skills">${skills}</ul>` : ''}
      ${tags ? `<ul class="profile-reviews-summary__tags">${tags}</ul>` : ''}
    </div>`;
  };

  const itemHtml = (item) => {
    const details = Object.entries(SKILLS).filter(([key]) => item.criteria?.[key])
      .map(([key, label]) => `${label} ${Number(item.criteria[key])}`).concat(item.tags || []).join(' · ');
    const notes = Object.entries(SKILLS).filter(([key]) => item.criteriaComments?.[key])
      .map(([key, label]) => `<p class="profile-reviews-item__details"><strong>${label}:</strong> ${escapeHtml(item.criteriaComments[key])}</p>`).join('');
    return `<article class="doke-review-item">
      <span aria-hidden="true" class="doke-review-avatar">${escapeHtml(item.author.replace('@', '').slice(0, 2).toUpperCase())}</span>
      <div class="doke-review-content">
        <div class="doke-review-author"><strong>${escapeHtml(item.author)}</strong><span>${item.anonymous ? '' : `${escapeHtml(item.serviceTitle || 'Serviço na Kontrat')} · `}Pedido verificado</span></div>
        ${item.comment ? `<p class="doke-review-text">${escapeHtml(item.comment)}</p>` : ''}
        ${details ? `<p class="profile-reviews-item__details">${escapeHtml(details)}</p>` : ''}
        ${notes}
        <div class="doke-review-footer"><span class="doke-review-date">${escapeHtml(new Date(item.createdAt).toLocaleDateString('pt-BR', item.anonymous ? { month: 'long', year: 'numeric', timeZone: 'UTC' } : {}))}</span></div>
      </div>
      <div class="doke-review-badges"><span class="doke-review-rating" aria-label="Nota ${Number(item.rating)} de 5"><span aria-hidden="true">★</span> ${Number(item.rating)}</span></div>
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
      (section.querySelector('.doke-reviews-panel') || section).insertAdjacentHTML('beforeend', `<div data-profile-reviews>${summaryHtml(data)}<div class="doke-review-list">${data.items.map(itemHtml).join('')}</div></div>`);
    }
  };

  window.DokeProfileReviews = Object.freeze({ show });
  show();
})();
