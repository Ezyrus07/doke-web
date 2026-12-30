// Cadastro de novidades no admin.
(function (root) {
  'use strict';
  if (root.KontratAdminNews) return;

  const node = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  };
  const button = (label, style, onClick) => {
    const el = node('button', 'doke-btn doke-btn--' + style, label);
    el.type = 'button';
    el.addEventListener('click', onClick);
    return el;
  };
  const empty = (list, text) => {
    const box = node('div', 'doke-empty-state doke-empty-state--compact');
    box.append(node('p', '', text));
    list.replaceChildren(box);
  };

  function field(tag, label, control) {
    const wrap = node(tag, 'doke-system-dialog__field');
    wrap.append(node('span', '', label), control);
    return wrap;
  }

  function edit(item) {
    const news = root.KontratPlatformNews;
    const dialog = node('dialog', 'doke-system-dialog');
    const form = node('form', 'doke-system-dialog__surface');
    const header = node('header', 'doke-system-dialog__header');
    const close = node('button', 'doke-close-button doke-icon-btn doke-icon-btn--flat');
    close.type = 'button';
    close.setAttribute('aria-label', 'Fechar');
    close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg>';
    close.addEventListener('click', () => dialog.close());
    header.append(node('h2', 'doke-system-dialog__title', item ? 'Editar novidade' : 'Nova novidade'), close);

    const category = node('select', 'doke-select');
    category.setAttribute('data-doke-select', '');
    category.setAttribute('aria-label', 'Categoria');
    Object.entries(news.categories).forEach(([value, label]) => category.add(new Option(label, value)));
    category.value = item?.category || 'update';

    const title = node('input', 'doke-system-dialog__input');
    title.required = true;
    title.maxLength = 120;
    title.value = item?.title || '';
    const body = node('textarea', 'doke-system-dialog__input doke-textarea');
    body.required = true;
    body.maxLength = 2000;
    body.rows = 6;
    body.value = item?.body || '';

    const feedback = node('p', 'doke-system-dialog__message');
    feedback.setAttribute('role', 'alert');
    const actions = node('footer', 'doke-system-dialog__actions');
    const submit = node('button', 'doke-btn doke-btn--primary', item ? 'Salvar' : 'Publicar');
    submit.type = 'submit';
    actions.append(button('Cancelar', 'tonal', () => dialog.close()), submit);

    form.append(header, field('div', 'Categoria', category), field('label', 'Título', title),
      field('label', 'Texto', body), feedback, actions);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      submit.disabled = true;
      feedback.textContent = '';
      try {
        await news.save(item?.id || null, category.value, title.value, body.value);
        dialog.close();
        render();
      } catch (error) {
        feedback.textContent = window.KontratErrorText(error);
        submit.disabled = false;
      }
    });

    dialog.append(form);
    dialog.addEventListener('close', () => dialog.remove());
    document.addEventListener('doke:route-leaving', () => dialog.remove(), { once: true });
    document.body.appendChild(dialog);
    root.DokeLiteSelect?.enhance(category);
    dialog.showModal();
  }

  async function archive(item) {
    const ok = await root.DokeDialog.confirm(`“${item.title}” sai da página de Novidades.`,
      { title: 'Arquivar novidade?', confirmText: 'Arquivar', danger: true });
    if (!ok) return;
    try {
      await root.KontratPlatformNews.archive(item.id);
    } catch (error) {
      await root.DokeDialog.alert(window.KontratErrorText(error));
    }
    render();
  }

  async function render() {
    const list = document.querySelector('[data-admin-news]');
    const tab = document.querySelector('[data-admin-tab="news"]');
    const news = root.KontratPlatformNews;
    if (!list || !news) return;
    const create = document.querySelector('[data-admin-news-create]');
    try {
      // A aba só existe para quem pode publicar.
      const allowed = await news.canEdit() === true;
      if (tab) tab.hidden = !allowed;
      create.hidden = !allowed;
      if (!allowed) return empty(list, 'Só o admin pode publicar novidades.');
      create.onclick = () => edit(null);
      const items = await news.list();
      if (!items.length) return empty(list, 'Nenhuma novidade publicada.');
      list.replaceChildren(...items.map((item) => {
        const card = node('article', 'admin-list-item');
        card.append(
          node('h3', 'admin-list-item__title', item.title),
          node('p', 'admin-list-item__copy', news.categories[item.category] + ' · ' + new Date(item.published_at).toLocaleDateString('pt-BR'))
        );
        const actions = node('div', 'admin-list-item__actions');
        actions.append(button('Editar', 'sm doke-btn--tonal', () => edit(item)),
          button('Arquivar', 'sm doke-btn--ghost', () => archive(item)));
        card.append(actions);
        return card;
      }));
    } catch {
      empty(list, 'Não foi possível carregar as novidades.');
    }
  }

  root.KontratAdminNews = Object.freeze({ render });
  document.addEventListener('doke:route-ready', render);
  render();
})(window);
