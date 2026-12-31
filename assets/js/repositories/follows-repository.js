/* Seguir profissionais. A autoridade é public.professional_follows: cada um só vê o que segue. */
(function (root) {
  'use strict';

  const table = () => root.DokeSupabase.getClient().from('professional_follows');

  async function viewerId() {
    const api = root.DokeSupabase?.getClient();
    if (!api) return '';
    const { data } = await api.auth.getSession();
    return data?.session?.user?.id || '';
  }

  async function counts(userId) {
    const { data, error } = await root.DokeSupabase.getClient().rpc('follow_counts', { p_user: userId });
    if (error) throw error;
    return data;
  }

  // { visible, people }: o banco decide quem pode ver.
  async function list(userId, kind) {
    const { data, error } = await root.DokeSupabase.getClient().rpc('list_follows', { p_user: userId, p_kind: kind });
    if (error) throw error;
    return data;
  }

  // Sem sessão devolve null: é diferente de não seguir ninguém.
  async function listFollowing() {
    if (!await viewerId()) return null;
    const { data, error } = await table().select('professional_id');
    if (error) throw error;
    return data.map(row => row.professional_id);
  }

  async function setFollowing(professionalId, following) {
    const { error } = following
      ? await table().insert({ professional_id: professionalId })
      : await table().delete().eq('professional_id', professionalId);
    // Seguir duas vezes (outra aba) não é erro.
    if (error && error.code !== '23505') throw error;
  }

  // Só profissionais: são quem tem perfil público e pode ser seguido.
  // Nunca carrega a base inteira: sem termo parte de uma página de profissionais;
  // com termo, filtra os primeiros 150 nomes que combinam.
  // A biblioteca do banco chega em paralelo com a página. Depois do aviso de demora ela ainda pode
  // chegar; só o erro de download desiste.
  const readyClient = () => root.DokeSupabase.getClient() || new Promise((resolve, reject) => {
    const unavailable = () => new Error('Biblioteca do banco indisponível.');
    // O download pode ter falhado antes de alguém escutar o aviso.
    if (root.document.documentElement.dataset.dokeSupabaseSdk === 'unavailable') return reject(unavailable());
    const done = (event) => {
      if (event.detail?.reason) return;
      root.document.removeEventListener('doke:supabase-sdk-ready', done);
      root.document.removeEventListener('doke:supabase-sdk-unavailable', done);
      const api = root.DokeSupabase.getClient();
      if (api) resolve(api); else reject(unavailable());
    };
    root.document.addEventListener('doke:supabase-sdk-ready', done);
    root.document.addEventListener('doke:supabase-sdk-unavailable', done);
  });

  async function searchProfessionals(query, limit = 24) {
    const api = await readyClient();
    // Só letras, números, espaço e _ . - : o resto mudaria o sentido do filtro.
    const term = String(query || '').replace(/[^\p{L}\p{N} _.-]+/gu, '').trim();
    const profiles = () => api.from('user_profiles')
      .select('user_id, display_name, username, avatar_url, city, state').order('display_name');
    const professionals = () => api.from('public_profile_role_projection').select('user_id').eq('role', 'professional');
    const rows = async (request) => {
      const { data, error } = await request;
      if (error) throw error;
      return data;
    };
    if (!term) {
      const ids = (await rows(professionals().order('updated_at', { ascending: false }).limit(limit))).map(row => row.user_id);
      return ids.length ? rows(profiles().in('user_id', ids)) : [];
    }
    const found = await rows(profiles().or(`username.ilike.%${term}%,display_name.ilike.%${term}%`).limit(150));
    if (!found.length) return [];
    const allowed = new Set((await rows(professionals().in('user_id', found.map(row => row.user_id)))).map(row => row.user_id));
    return found.filter(row => allowed.has(row.user_id)).slice(0, limit);
  }

  async function professionalsByIds(ids) {
    if (!ids.length) return [];
    const api = await readyClient();
    const allowed = await api.from('public_profile_role_projection').select('user_id').eq('role', 'professional').in('user_id', ids);
    if (allowed.error) throw allowed.error;
    const { data, error } = await api.from('user_profiles')
      .select('user_id, display_name, username, avatar_url, city, state')
      .in('user_id', allowed.data.map(row => row.user_id)).order('display_name');
    if (error) throw error;
    return data;
  }

  root.DokeFollowsRepository = Object.freeze({ viewerId, counts, list, listFollowing, setFollowing, searchProfessionals, professionalsByIds });
})(window);
