// O anúncio do produto como o cliente vê: fotos, preço, opções, vendedor, entrega e descrição.
// Usado na página do produto e na revisão antes de publicar.
(function (root) {
  'use strict';

  const products = root.KontratProfileProducts;
  if (!products || root.KontratProductView) return;
  const { bySort, pathOf, priceParts, money } = products;

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function photo(url, name) {
    const image = node('img');
    image.src = url;
    image.alt = 'Foto de ' + name;
    image.setAttribute('data-media-lightbox', '');
    return image;
  }

  // Preço e quantidade acompanham a opção escolhida.
  function options(row, price, stock) {
    const list = [...row.product_variants].sort(bySort);
    const group = node('div', 'product-view__options');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Opções');
    let current = [];
    const choose = (variant, button) => {
      current = [variant, button];
      price.replaceChildren(...priceParts(variant.price_cents, row.discount_percent));
      stock.textContent = variant.stock === 0 ? 'Esgotado' : variant.stock === 1 ? 'Última unidade' : variant.stock + ' disponíveis';
      group.querySelectorAll('button').forEach((other) => {
        other.setAttribute('aria-pressed', String(other === button));
        other.classList.toggle('is-active', other === button);
      });
    };
    list.forEach((variant) => {
      const button = node('button', 'doke-btn doke-filter-chip', variant.label);
      button.type = 'button';
      button.addEventListener('click', () => choose(variant, button));
      group.append(button);
    });
    if (list.length) choose(list.find((v) => v.stock > 0) || list[0], group.children[Math.max(0, list.findIndex((v) => v.stock > 0))]);
    group.hidden = list.length < 2;
    group.refresh = () => { if (current.length) choose(...current); };
    group.selected = () => current[0];
    return group;
  }

  function icon(paths) {
    const box = node('span', 'product-view__icon');
    box.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + paths + '</svg>';
    return box;
  }

  // Quem vende: foto, @ e o caminho para o perfil, numa linha só.
  function sellerRow(id, person, mode) {
    const username = person?.username;
    const row = node('a', 'product-view__seller');
    row.href = 'perfil.html?id=' + encodeURIComponent(id);
    const avatar = node(person?.avatar_url ? 'img' : 'span', 'product-view__avatar', person?.avatar_url ? '' : String(username || 'K').charAt(0).toUpperCase());
    if (person?.avatar_url) { avatar.src = person.avatar_url; avatar.alt = ''; }
    const name = node('span', 'product-view__seller-name');
    name.append(node('small', '', mode === 'rent' ? 'Alugado por' : 'Vendido por'), node('strong', '', username ? '@' + username : 'Ver quem vende'));
    row.append(avatar, name, node('span', 'product-view__seller-link', 'Ver perfil'));
    return row;
  }

  // Retirada e envio juntos.
  function waysBox(row) {
    const box = node('ul', 'product-view__ways');
    const way = (paths, title, text) => {
      const item = node('li');
      const copy = node('span');
      copy.append(node('strong', '', title), node('small', '', text));
      item.append(icon(paths), copy);
      box.append(item);
    };
    if (row.offers_pickup) {
      way('<path d="M12 21s7-6.2 7-11.500a7 7 0 1 0-14 0C5 14.800 12 21 12 21z"></path><circle cx="12" cy="9.500" r="2.500"></circle>',
        'Retirada', [row.district, row.city + ', ' + row.state].filter(Boolean).join(', '));
    }
    if (row.offers_delivery) {
      way('<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"></path><circle cx="7" cy="17.500" r="1.800"></circle><circle cx="17" cy="17.500" r="1.800"></circle>',
        'Entrega na cidade', row.delivery_fee_cents ? 'R$ ' + (row.delivery_fee_cents / 100).toFixed(2).replace('.', ',') : 'Grátis');
    }
    return box;
  }

  // `actions` entra entre as opções e o vendedor: comprar, editar ou nada.
  function build(row, { urls, person, actions = [] }) {
    const gallery = node('div', 'product-view__gallery');
    const images = [...row.product_media].sort(bySort).map((m) => urls.get(pathOf(row.seller_id, m.id))).filter(Boolean);
    if (images.length) gallery.append(photo(images[0], row.name));
    if (images.length > 1) {
      const thumbs = node('div', 'product-view__thumbs');
      thumbs.append(...images.slice(1).map((url) => photo(url, row.name)));
      gallery.append(thumbs);
    }

    const info = node('div', 'product-view__info');
    const price = node('span', 'product-view__price');
    const stock = node('p', 'product-view__stock');
    const group = options(row, price, stock);
    // Aluguel: preço por dia e caução no lugar de opções e estoque.
    if (row.mode === 'rent') {
      price.textContent = Number.isInteger(row.rental_day_cents) ? money(row.rental_day_cents) + ' por dia' : '';
      const periods = [row.rental_week_cents && money(row.rental_week_cents) + ' por semana',
        row.rental_month_cents && money(row.rental_month_cents) + ' por mês'].filter(Boolean).join(' · ');
      stock.textContent = Number.isInteger(row.rental_deposit_cents)
        ? (periods ? periods + '. ' : '') + 'Caução de ' + money(row.rental_deposit_cents) + ', devolvida com o item inteiro.' : '';
    }
    info.append(node('h1', '', row.name), price, stock, group, ...actions, sellerRow(row.seller_id, person, row.mode), waysBox(row));

    const layout = node('div', 'product-view');
    layout.append(gallery, info);
    const about = node('section', 'product-view__about');
    about.append(node('h2', '', 'Descrição'), node('p', 'product-view__description', row.description));
    return { layout, about, refresh: group.refresh, selected: group.selected };
  }

  root.KontratProductView = Object.freeze({ build });
})(window);
