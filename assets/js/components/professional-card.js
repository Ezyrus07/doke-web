/* Cartão de profissional com dados do perfil real, usado no Início e na busca. */
(function (root) {
  'use strict';

  function create(person) {
    const article = document.createElement('article');
    article.className = 'professional-showcase-card';
    article.innerHTML = `
      <div class="professional-showcase-card__avatar-wrap"></div>
      <div class="professional-showcase-card__identity">
        <h3 class="professional-showcase-card__name"></h3>
        <p class="professional-showcase-card__summary"></p>
        <p class="professional-showcase-card__role"></p>
      </div>
      <div class="professional-showcase-card__actions">
        <a class="professional-showcase-card__cta doke-btn doke-btn--primary">Ver perfil</a>
      </div>
    `;
    const name = person.username ? '@' + person.username : person.display_name;
    const avatar = document.createElement(person.avatar_url ? 'img' : 'span');
    avatar.className = 'professional-showcase-card__avatar';
    if (person.avatar_url) {
      avatar.src = person.avatar_url;
      avatar.alt = '';
      avatar.loading = 'lazy';
    } else {
      avatar.textContent = String(person.display_name || name).charAt(0).toUpperCase();
    }
    article.querySelector('.professional-showcase-card__avatar-wrap').append(avatar);
    root.KontratTrustLine?.frame(avatar, person.user_id);
    article.querySelector('h3').textContent = name;
    article.querySelector('.professional-showcase-card__summary').textContent = '';
    article.querySelector('.professional-showcase-card__role').textContent = [person.city, person.state].filter(Boolean).join(', ');
    article.querySelector('a').href = 'perfil.html?id=' + encodeURIComponent(person.user_id);
    return article;
  }

  // O desenho do cartão enquanto os perfis carregam.
  function skeleton() {
    const article = document.createElement('article');
    article.className = 'professional-showcase-card professional-showcase-card--results results-user-card';
    article.setAttribute('aria-hidden', 'true');
    article.innerHTML = `
      <div class="professional-showcase-card__avatar-wrap"><span class="professional-showcase-card__avatar doke-skeleton-line"></span></div>
      <div class="professional-showcase-card__identity">
        <h3 class="professional-showcase-card__name"><span class="doke-skeleton-line"></span></h3>
        <p class="professional-showcase-card__role"><span class="doke-skeleton-line"></span></p>
      </div>
      <div class="professional-showcase-card__actions"><span class="professional-showcase-card__cta doke-skeleton-line"></span></div>
    `;
    return article;
  }

  root.DokeProfessionalCard = Object.freeze({ create, skeleton });
})(window);
