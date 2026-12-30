// Certificados do perfil. Quem pode enviar e apagar é o banco que decide.
(function (root) {
  'use strict';
  if (root.KontratProfileCertificates) return;

  const table = 'professional_certificates';
  const bucket = 'professional-certificates';
  const mounted = new WeakMap();
  const pathOf = (row) => row.professional_id + '/' + row.id;

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function field(label, attributes) {
    const wrap = node('label', 'doke-system-dialog__field doke-field');
    const input = node('input', attributes.type === 'file' ? 'doke-file-input' : 'doke-input');
    Object.entries(attributes).forEach(([name, value]) => input.setAttribute(name, value));
    input.required = true;
    wrap.append(node('span', '', label), input);
    return { wrap, input };
  }

  // O formulário é o diálogo padrão do site; nasce a cada abertura e some ao fechar.
  function openForm(api, ownerId, opener, done) {
    const dialog = node('dialog', 'doke-system-dialog');
    const form = node('form', 'doke-system-dialog__surface');
    const header = node('header', 'doke-system-dialog__header');
    header.append(node('h2', 'doke-system-dialog__title', 'Adicionar certificado'));
    const title = field('Nome do curso ou certificado', { maxlength: 120 });
    const issuer = field('Instituição', { maxlength: 120 });
    const year = field('Ano', { type: 'number', min: 1950, max: new Date().getFullYear() });
    const photo = field('Foto do certificado', { type: 'file', accept: 'image/jpeg,image/png,image/webp' });
    const status = node('p', 'doke-system-dialog__message');
    status.setAttribute('role', 'status');
    const fields = [title.wrap, issuer.wrap, year.wrap, photo.wrap,
      node('p', 'doke-system-dialog__message', 'A foto fica pública: cubra CPF, RG e outros dados pessoais antes de enviar. Ela aparece depois que a Kontrat conferir.'), status];
    const footer = node('footer', 'doke-system-dialog__actions');
    const cancel = node('button', 'doke-btn doke-btn--tonal', 'Cancelar');
    cancel.type = 'button';
    cancel.addEventListener('click', () => dialog.close());
    const submit = node('button', 'doke-btn doke-btn--primary', 'Adicionar');
    submit.type = 'submit';
    footer.append(cancel, submit);
    form.append(header, ...fields, footer);
    dialog.append(form);
    document.body.append(dialog);
    dialog.addEventListener('close', () => { dialog.remove(); opener.focus({ preventScroll: true }); }, { once: true });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      submit.disabled = true;
      status.textContent = 'Enviando…';
      const row = { id: root.crypto.randomUUID(), professional_id: ownerId, title: title.input.value.trim(),
        issuer: issuer.input.value.trim(), year: Number(year.input.value) };
      try {
        const file = await root.DokePortfolioComposer.shrink(photo.input.files[0]);
        const upload = await api.storage.from(bucket).upload(pathOf(row), file, { contentType: file.type });
        if (upload.error) throw upload.error;
        const saved = await api.from(table).insert(row);
        if (saved.error) {
          await api.storage.from(bucket).remove([pathOf(row)]);
          throw saved.error;
        }
        dialog.close();
        done();
      } catch (_error) {
        status.textContent = 'Não foi possível adicionar. Confira os campos e a foto (até 5 MB).';
        submit.disabled = false;
      }
    });
    dialog.showModal();
  }

  async function mount(ownerId) {
    const section = document.getElementById('profile-certificates');
    const box = section?.querySelector('[data-profile-certificates]');
    if (!box || !ownerId || mounted.get(box) === ownerId) return;
    mounted.set(box, ownerId);

    const status = node('p', 'profile-certificates__status');
    status.setAttribute('role', 'status');
    const list = node('div', 'profile-certificates__list');
    const empty = node('div', 'profile-surface-card doke-empty-state');
    empty.dataset.profileEmptyState = 'profile-certificates';
    empty.hidden = true;
    box.replaceChildren(status, list, empty);

    const api = root.DokeSupabase?.getClient();
    if (!api) { status.textContent = 'Certificados indisponíveis agora.'; return; }
    const owner = (await api.auth.getSession()).data?.session?.user?.id === ownerId;

    async function remove(row) {
      if (!await root.DokeDialog.confirm('O certificado e a foto saem do perfil.', { title: 'Apagar certificado?', confirmText: 'Apagar', danger: true })) return;
      // Retire o registro antes de remover a foto vinculada.
      const result = await api.from(table).delete().eq('id', row.id);
      if (result.error) { status.textContent = 'Não foi possível apagar. Tente novamente.'; return; }
      try {
        const file = await api.storage.from(bucket).remove([pathOf(row)]);
        if (file.error) console.warn('[DokeCertificates:removeFile]', file.error);
      } catch (error) {
        console.warn('[DokeCertificates:removeFile]', error);
      }
      load();
    }

    function card(row, url) {
      const item = node('article', 'profile-surface-card profile-certificates__item');
      if (url) {
        const image = node('img');
        image.src = url;
        image.alt = 'Certificado: ' + row.title;
        image.loading = 'lazy';
        image.setAttribute('data-media-lightbox', '');
        item.append(image);
      }
      item.append(node('strong', '', row.title), node('small', '', row.issuer + ' · ' + row.year));
      if (owner && row.status !== 'approved') {
        item.append(node('small', 'profile-certificates__state',
          row.status === 'pending' ? 'Em análise. Só você vê.' : 'Recusado. Apague e envie de novo.'));
      }
      if (owner) {
        const button = node('button', 'doke-btn doke-btn--tonal doke-btn--sm', 'Apagar');
        button.type = 'button';
        button.addEventListener('click', () => remove(row));
        item.append(button);
      }
      return item;
    }

    async function load() {
      const { data, error } = await api.from(table).select('id,professional_id,title,issuer,year,status')
        .eq('professional_id', ownerId).order('year', { ascending: false }).order('created_at', { ascending: false });
      if (error) {
        status.textContent = '';
        empty.hidden = true;
        root.KontratLoadFailed.show(list, 'Não foi possível carregar os certificados.', load);
        return;
      }
      // O admin enxerga os pendentes no banco; no perfil dos outros aparecem só os aprovados.
      const rows = owner ? data : data.filter((row) => row.status === 'approved');
      const signed = rows.length ? await api.storage.from(bucket).createSignedUrls(rows.map(pathOf), 3600) : { data: [] };
      const urls = new Map((signed.data || []).map((file) => [file.path, file.signedUrl]));
      status.textContent = rows.length && !owner ? 'Conferidos pela equipe da Kontrat.' : '';
      list.replaceChildren(...rows.map((row) => card(row, urls.get(pathOf(row)))));
      empty.hidden = rows.length > 0;
      empty.replaceChildren(node('h3', '', owner ? 'Nenhum certificado adicionado' : 'Nenhum certificado informado'),
        node('p', '', owner ? 'Adicione cursos e certificados para passar mais confiança.'
          : 'Os certificados deste profissional aparecem aqui.'));
    }

    const add = section.querySelector('[data-certificate-add]');
    if (add && owner) {
      add.disabled = false;
      add.removeAttribute('title');
      add.onclick = () => openForm(api, ownerId, add, load);
    }
    await load();
  }

  root.KontratProfileCertificates = Object.freeze({ mount });
})(window);
