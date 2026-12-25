// Início: uma linha que leva aos pedidos que esperam a pessoa. Sem pedidos, não aparece.
(() => {
  const OPEN = ['requested', 'pending', 'accepted', 'conversation', 'quoted', 'responded', 'paid', 'in_progress'];
  const ALIAS = { requested: 'pending', paid: 'in_progress' };

  const count = async (client, user) => {
    const orders = await client.from('orders').select('id,status,client_id,professional_id,metadata')
      .or(`client_id.eq.${user.id},professional_id.eq.${user.id}`).in('status', OPEN);
    if (orders.error) throw orders.error;
    const running = orders.data.filter((order) => (ALIAS[order.status] || order.status) === 'in_progress').map((order) => order.id);
    let completions = [];
    let charges = [];
    let visits = [];
    if (running.length) {
      const results = await Promise.all([
        client.from('order_completions').select('order_id').in('order_id', running),
        client.from('order_charges').select('order_id').eq('status', 'sent').in('order_id', running),
        // Horário sugerido pela outra pessoa, sem resposta.
        client.from('order_visit_times').select('order_id').is('accepted_at', null).neq('proposed_by', user.id)
          .gt('starts_at', new Date().toISOString()).in('order_id', running)
      ]);
      results.forEach((result) => { if (result.error) throw result.error; });
      [completions, charges, visits] = results.map((result) => result.data.map((row) => row.order_id));
    }
    // Pedido de foto para o portfólio, esperando a resposta do cliente.
    const photos = await client.from('portfolio_consents').select('order_id').eq('client_id', user.id).eq('status', 'requested');
    if (photos.error) throw photos.error;
    return photos.data.length + orders.data.filter((order) => visits.includes(order.id) || window.KontratOrderTurn(
      ALIAS[order.status] || order.status,
      user.role === 'professional' && order.professional_id === user.id,
      { completion: completions.includes(order.id), openCharge: charges.includes(order.id) },
      String(order.metadata?.completionStatus || '').toLowerCase()
    )).length;
  };

  let loading = null;
  const refresh = () => {
    const link = document.querySelector('[data-home-turn]');
    const user = window.Doke?.session?.getSession?.()?.user;
    const client = window.DokeSupabase?.getClient?.();
    if (!link || loading) return loading;
    const box = link.parentElement;
    if (!user?.id || !client) { box.hidden = true; return null; }
    loading = count(client, user).then((total) => {
      link.textContent = total === 1 ? '1 pedido espera você' : `${total} pedidos esperam você`;
      box.hidden = !total;
    }).catch((error) => console.warn('[KontratHome:turn]', error)).finally(() => { loading = null; });
    return loading;
  };

  ['doke:auth-session-change', 'doke:auth-surface-ready', 'doke:route-ready'].forEach((name) => document.addEventListener(name, refresh));
  window.KontratHomeOrderTurn = Object.freeze({ refresh });
  refresh();
})();
