// "Aguardando você": pedidos em que o próximo passo é de quem está olhando.
window.KontratOrderTurn = window.KontratOrderTurn || function (status, professionalView, completion, completionStatus) {
  if (status === 'pending' || status === 'accepted' || status === 'conversation') return professionalView;
  if (status === 'quoted' || status === 'responded') return !professionalView;
  if (status !== 'in_progress') return false;
  var waitingClient = completionStatus === 'requested' || Boolean(completion && (completion.completion || completion.openCharge));
  return professionalView ? !waitingClient : waitingClient;
};
