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
  async function searchProfessionals(query, limit = 24) {
    const api = root.DokeSupabase.getClient();
    const roles = await api.from('public_profile_role_projection').select('user_id')
      .eq('role', 'professional').limit(500);
    if (roles.error) throw roles.error;
    let request = api.from('user_profiles').select('user_id, display_name, username, avatar_url, city, state')
      .in('user_id', roles.data.map(row => row.user_id)).order('display_name').limit(limit);
    // Só letras, números, espaço e _ . - : o resto mudaria o sentido do filtro.
    const term = String(query || '').replace(/[^\p{L}\p{N} _.-]+/gu, '').trim();
    if (term) request = request.or(`username.ilike.%${term}%,display_name.ilike.%${term}%`);
    const { data, error } = await request;
    if (error) throw error;
    return data;
  }

  root.DokeFollowsRepository = Object.freeze({ viewerId, counts, listFollowing, setFollowing, searchProfessionals });
})(window);
