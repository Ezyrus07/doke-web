// Conferência de certificados no admin. Quem pode aprovar é o banco que decide.
(function (root) {
  'use strict';
  if (root.KontratAdminCertificates) return;

  const node = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  };
  const empty = (list, text) => {
    const box = node('div', 'doke-empty-state doke-empty-state--compact');
    box.append(node('p', '', text));
    list.replaceChildren(box);
  };

  async function review(api, id, approve) {
    if (!approve && !await root.DokeDialog.confirm('O profissional é avisado e pode enviar de novo.',
      { title: 'Recusar certificado?', confirmText: 'Recusar', danger: true })) return;
    const { error } = await api.rpc('review_certificate', { p_id: id, p_approve: approve });
    if (error) await root.DokeDialog.alert('Não foi possível concluir. Atualize a página e tente de novo.');
    render();
  }

  function card(api, row, url) {
    const item = node('article', 'admin-list-item');
    item.append(
      node('h3', 'admin-list-item__title', row.title),
      node('p', 'admin-list-item__copy', '@' + (row.username || 'usuário') + ' · ' + row.issuer + ' · ' + row.year)
    );
    const actions = node('div', 'admin-list-item__actions');
    if (url) {
      const photo = node('img', 'admin-certificate__photo');
      photo.src = url;
      photo.alt = 'Certificado: ' + row.title;
      photo.setAttribute('data-media-lightbox', '');
      item.append(photo);
    }
    [['Aprovar', 'primary', true], ['Recusar', 'tonal', false]].forEach(([label, style, approve]) => {
      const button = node('button', 'doke-btn doke-btn--sm doke-btn--' + style, label);
      button.type = 'button';
      button.addEventListener('click', () => review(api, row.id, approve));
      actions.append(button);
    });
    item.append(actions);
    return item;
  }

  async function render() {
    const list = document.querySelector('[data-admin-certificates]');
    const tab = document.querySelector('[data-admin-tab="certificates"]');
    const api = root.DokeSupabase?.getClient();
    if (!list || !api) return;
    // A aba só existe para quem pode conferir.
    const allowed = (await api.rpc('can_review_certificates')).data === true;
    if (tab) tab.hidden = !allowed;
    if (!allowed) return empty(list, 'Só o admin confere certificados.');
    const { data, error } = await api.rpc('list_pending_certificates');
    if (error) return empty(list, 'Não foi possível carregar os certificados.');
    if (!data.length) return empty(list, 'Nenhum certificado esperando.');
    const paths = data.map((row) => row.professional_id + '/' + row.id);
    const signed = await api.storage.from('professional-certificates').createSignedUrls(paths, 3600);
    const urls = new Map((signed.data || []).map((file) => [file.path, file.signedUrl]));
    list.replaceChildren(...data.map((row) => card(api, row, urls.get(row.professional_id + '/' + row.id))));
  }

  root.KontratAdminCertificates = Object.freeze({ render });
  document.addEventListener('doke:route-ready', render);
  render();
})(window);
