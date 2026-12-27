// Página de um produto. Quem pode ver é o banco que decide.
(function (root) {
  'use strict';

  // Roda na abertura direta e a cada vez que o menu troca para esta página.
  function DokeInitProduct() {
    const view = document.querySelector('[data-product-view]');
    const products = root.KontratProfileProducts;
    if (!view || !products || view.dataset.ready) return;
    view.dataset.ready = 'true';

    const status = view.querySelector('[data-view-status]');
    const { columns, money, bySort, pathOf, signedUrls } = products;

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

    // Sem produto para mostrar, o desenho de carregamento sai junto.
    function fail(message) {
      view.querySelector('[data-view-skeleton]')?.remove();
      status.textContent = message;
    }

    // Preço e quantidade acompanham a opção escolhida.
    function options(row, price, stock) {
      const list = [...row.product_variants].sort(bySort);
      const group = node('div', 'product-view__options');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', 'Opções');
      const choose = (variant, button) => {
        price.textContent = money(variant.price_cents);
        stock.textContent = variant.stock === 0 ? 'Esgotado' : variant.stock === 1 ? '1 disponível' : variant.stock + ' disponíveis';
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
      return group;
    }

    async function start() {
      const api = root.DokeSupabase?.getClient();
      const id = new URLSearchParams(root.location.search).get('id');
      if (!api) { fail('Produtos indisponíveis agora.'); return; }
      const found = id ? await api.from('products').select(columns).eq('id', id) : { data: [] };
      const row = found.data?.[0];
      if (!row) { fail('Este produto não está disponível.'); return; }

      const urls = await signedUrls(api, [row]);
      const viewer = (await api.auth.getSession()).data?.session?.user?.id;
      const people = await api.from('user_profiles').select('user_id,username').in('user_id', [row.seller_id]);
      const username = people.data?.[0]?.username;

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
      const stock = node('p');
      const group = options(row, price, stock);
      const seller = node('a', '', username ? '@' + username : 'Ver quem vende');
      seller.href = 'perfil.html?id=' + encodeURIComponent(row.seller_id);
      const by = node('p', '', 'Vendido por ');
      by.append(seller);
      const ways = [row.offers_pickup && 'Retirada em ' + [row.district, row.city + ', ' + row.state].filter(Boolean).join(', '),
        row.offers_delivery && 'Envio: frete informado após o pedido'].filter(Boolean);
      info.append(node('h1', '', row.name), price, group, stock, by, ...ways.map((way) => node('p', '', way)),
        node('p', 'product-view__description', row.description));

      if (viewer === row.seller_id) {
        const edit = node('a', 'doke-btn doke-btn--tonal', 'Editar produto');
        edit.href = 'vender-produto.html?produto=' + row.id;
        if (row.review_status !== 'approved') info.append(node('p', '', 'Só você e a equipe veem este produto até ele ser aprovado.'));
        info.append(edit);
      } else {
        const buy = node('button', 'doke-btn doke-btn--primary', 'Comprar');
        buy.type = 'button';
        buy.disabled = true;
        info.append(buy, node('p', '', 'A compra pelo site ainda está sendo preparada.'));
      }

      const layout = node('div', 'product-view');
      layout.append(gallery, info);
      view.replaceChildren(layout);
      document.title = 'Kontrat | ' + row.name;
    }

    start().catch((error) => {
      console.warn('[KontratProduct]', error);
      fail('Não foi possível carregar o produto. Atualize a página.');
    });
  }

  root.DokeInitProduct = DokeInitProduct;
  DokeInitProduct();
})(window);
