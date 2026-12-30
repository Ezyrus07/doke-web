// "Aguardando você": pedidos em que o próximo passo é de quem está olhando.
window.KontratOrderTurn = window.KontratOrderTurn || function (status, professionalView, completion, completionStatus) {
  if (status === 'pending' || status === 'accepted' || status === 'conversation') return professionalView;
  if (status === 'quoted' || status === 'responded') return !professionalView;
  if (status !== 'in_progress') return false;
  var waitingClient = completionStatus === 'requested' || Boolean(completion && (completion.completion || completion.openCharge));
  return professionalView ? !waitingClient : waitingClient;
};

// Produto: quem compra paga; quem vende informa o frete ou responde o problema.
window.KontratProductTurn = window.KontratProductTurn || function (order, bought) {
  var refundOpen = order.status === 'paid' && Boolean(order.refund_requested_at) && !order.refund_declined_at && !order.team_decided_at;
  return order.status === (bought ? 'awaiting_payment' : 'awaiting_shipping') || (!bought && refundOpen);
};

// Aluguel aceito e sem pagar ainda espera o pagamento; passado o prazo, o banco cancela na próxima leitura.
window.KontratRentalState = window.KontratRentalState || function (request) {
  if (request.status !== 'accepted') return request.status;
  if (request.deposit_returned_at) return 'finished';
  if (request.team_requested_at) return 'team';
  if (request.problem_at) return 'problem';
  if (request.returned_at) return 'returned';
  if (request.received_at) return 'in_use';
  if (request.paid_at) return 'paid';
  return request.pay_by && Date.parse(request.pay_by) < Date.now() ? 'expired' : 'awaiting_payment';
};

// `owner`: quem olha é o dono do item. `today` no formato 2026-12-30.
window.KontratRentalTurn = window.KontratRentalTurn || function (request, owner, today) {
  var current = window.KontratRentalState(request);
  var open = request.ends_on >= today;
  var byOwner = request.problem_by === request.owner_id;
  if (owner) {
    return (open && (current === 'requested' || Boolean(request.new_starts_on))) || current === 'returned' || (current === 'problem' && !byOwner);
  }
  return (current === 'problem' && byOwner) || (open && current === 'awaiting_payment')
    || (current === 'paid' && request.starts_on <= today) || (current === 'in_use' && request.ends_on <= today);
};
