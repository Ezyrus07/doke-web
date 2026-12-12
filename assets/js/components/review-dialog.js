/* Avaliação do atendimento: lê e grava na tabela reviews. Quem pode avaliar é decidido pelo banco
   (participante de pedido concluído, uma vez por pedido). Usa a janela padrão do chat. */
(() => {
  if (window.DokeReview) return;

  const client = () => window.DokeSupabase?.getClient?.() || null;
  const currentUserId = async () => (await client()?.auth.getSession())?.data?.session?.user?.id || '';
  const starsText = (rating) => '★★★★★'.slice(0, rating) + '☆☆☆☆☆'.slice(0, 5 - rating);

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  // As telas podem usar o id do banco ou a referência externa do pedido (order_...).
  const findOrders = async (refs) => {
    const groups = [['id', refs.filter((ref) => UUID.test(ref))], ['external_id', refs.filter((ref) => !UUID.test(ref))]];
    const found = await Promise.all(groups.filter(([, values]) => values.length).map(async ([column, values]) => {
      const { data, error } = await client().from('orders').select('id,external_id,client_id,professional_id').in(column, values);
      if (error) throw error;
      return (data || []).map((order) => ({ ...order, ref: order[column] }));
    }));
    return found.flat();
  };

  // Nota do cliente de cada pedido: Map referência -> número.
  const load = async (orderRefs) => {
    const refs = (orderRefs || []).filter(Boolean).map(String);
    if (!client() || !refs.length) return new Map();
    const orders = await findOrders(refs);
    if (!orders.length) return new Map();
    const { data, error } = await client().from('reviews').select('order_id,reviewer_id,rating').in('order_id', orders.map((order) => order.id));
    if (error) throw error;
    return new Map(orders.flatMap((order) => {
      const review = (data || []).find((item) => item.order_id === order.id && item.reviewer_id === order.client_id);
      return review ? [[order.ref, review.rating]] : [];
    }));
  };

  const STARS_FIELD = `<fieldset class="doke-chat-dialog__stars"><legend>Toque nas estrelas para avaliar</legend>${[5, 4, 3, 2, 1].map((value) => (
    `<input type="radio" name="doke-review-rating" id="doke-review-${value}" value="${value}"><label for="doke-review-${value}" aria-label="${value} de 5">★</label>`
  )).join('')}</fieldset>`;

  // Abre a janela e grava. Resolve com { rating, orderId } ou null se a pessoa fechar.
  const ask = async (orderRef) => {
    if (!window.DokeChatDialog || !client()) return null;
    const pending = window.DokeChatDialog.open({
      title: 'Avaliar o serviço',
      confirmText: 'Enviar avaliação',
      cancelText: 'Agora não',
      bodyHtml: `${STARS_FIELD}<textarea class="doke-chat-dialog__text" rows="3" maxlength="1000" aria-label="Comentário (opcional)" placeholder="Comentário (opcional)"></textarea><p class="doke-chat-dialog__empty">Depois de enviada, não dá para editar.</p>`,
      collect: (dialog) => ({
        rating: Number(dialog.querySelector('input[name="doke-review-rating"]:checked')?.value) || 0,
        comment: dialog.querySelector('textarea').value.trim()
      })
    });
    // O envio só é liberado depois de escolher as estrelas.
    const dialog = document.querySelector('[data-doke-chat-dialog]');
    const confirm = dialog.querySelector('[data-dialog-confirm]');
    confirm.disabled = true;
    dialog.addEventListener('change', () => { confirm.disabled = !dialog.querySelector('input:checked'); });
    const form = await pending;
    if (!form || !form.rating) return null;

    const userId = await currentUserId();
    const [order] = await findOrders([String(orderRef)]);
    if (!order) throw new Error('Pedido não encontrado.');
    const { error } = await client().from('reviews').insert({
      order_id: order.id,
      reviewer_id: userId,
      reviewed_user_id: order.professional_id,
      rating: form.rating,
      comment: form.comment || null,
      status: 'published'
    });
    // 23505: este pedido já foi avaliado em outro aparelho.
    if (error && error.code !== '23505') throw error;
    const rating = error ? (await load([order.id])).get(order.id) || 0 : form.rating;
    return rating ? { rating, orderId: order.id } : null;
  };

  window.DokeReview = Object.freeze({ load, ask, starsText });
})();
