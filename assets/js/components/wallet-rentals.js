/* Carteira: quanto o dono tem a receber e já recebeu com aluguéis. Só leitura, à parte do saldo:
   o pagamento de aluguel ainda é de teste e não entra no livro financeiro. */
(function (root) {
  'use strict';
  const money = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  async function render(box, api) {
    if (!box || !api) return;
    const user = (await api.auth.getSession()).data?.session?.user?.id;
    if (!user) return;
    const { data, error } = await api.from('rental_requests').select('status,rent_cents,deposit_returned_at,deposit_to_owner_cents,rent_refund_cents')
      .eq('owner_id', user).not('paid_at', 'is', null).limit(1000);
    if (error || !data.length) { box.hidden = true; return; }
    let pending = 0;
    let received = 0;
    data.forEach((rental) => {
      if (rental.deposit_returned_at) received += rental.rent_cents - (rental.rent_refund_cents || 0) + (rental.deposit_to_owner_cents || 0);
      else if (rental.status === 'accepted') pending += rental.rent_cents;
    });
    box.querySelector('[data-rentals-pending]').textContent = money(pending);
    box.querySelector('[data-rentals-received]').textContent = money(received);
    box.hidden = false;
  }

  root.KontratWalletRentals = Object.freeze({ render });
})(window);
