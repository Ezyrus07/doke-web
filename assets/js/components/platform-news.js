// Novidades da plataforma: serviço usado pela página e pelo admin. Quem pode publicar é o banco que decide.
(function (root) {
  'use strict';
  if (root.KontratPlatformNews) return;

  const CATEGORIES = Object.freeze({
    update: 'Atualizações',
    announcement: 'Comunicados',
    security: 'Segurança',
    community: 'Comunidade'
  });
  const ERRORS = {
    DOKE_NEWS_NOT_ALLOWED: 'Só o admin pode publicar novidades.',
    DOKE_NEWS_NOT_FOUND: 'Essa novidade já foi arquivada.'
  };

  const loadScript = (src) => new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.addEventListener('load', resolve, { once: true });
    script.addEventListener('error', () => { script.remove(); reject(new Error('Novidades indisponíveis.')); }, { once: true });
    document.head.appendChild(script);
  });
  // A página de Novidades não carrega o SDK sozinha.
  async function client() {
    if (!root.supabase) await loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2');
    if (!root.DokeSupabase) await loadScript('assets/js/core/supabase-config.js');
    const instance = root.DokeSupabase?.getClient();
    if (!instance) throw new Error('Novidades indisponíveis.');
    return instance;
  }
  async function call(name, args) {
    const { data, error } = await (await client()).rpc(name, args);
    if (!error) return data;
    const code = Object.keys(ERRORS).find((key) => String(error.message).includes(key));
    throw new Error(code ? ERRORS[code] : 'Não foi possível falar com o servidor. Tente novamente.');
  }

  root.KontratPlatformNews = Object.freeze({
    categories: CATEGORIES,
    list: () => call('list_platform_news'),
    canEdit: () => call('can_edit_platform_news'),
    save: (id, category, title, body) => call('save_platform_news', { p_id: id, p_category: category, p_title: title, p_body: body }),
    archive: (id) => call('archive_platform_news', { p_id: id })
  });
})(window);
