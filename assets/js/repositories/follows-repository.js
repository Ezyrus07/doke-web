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

  root.DokeFollowsRepository = Object.freeze({ viewerId, counts, listFollowing, setFollowing });
})(window);
