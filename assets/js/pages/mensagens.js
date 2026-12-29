(() => {
  const conversations = {};
  let hydratedConversationScope = "";

  const getConversationInitials = (name) => String(name || "")
    .trim()
    .replace(/^@+/, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "K";

  const escapeHtml = (value) => String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  const getCurrentUser = () => {
    try {
      return window.Doke?.session?.getCurrentUser?.() || window.DokeAuth?.service?.getCurrentUser?.() || null;
    } catch (error) {
      return null;
    }
  };

  const getCurrentUserId = () => getCurrentUser()?.id || "";
  const getCurrentUserRole = () => getCurrentUser()?.role || "guest";
  const isProfessionalUser = (user = getCurrentUser()) => Boolean(user?.role === "professional");
  const isDemoProfessionalUser = (user = getCurrentUser()) => Boolean(isProfessionalUser(user) && String(user?.id) === "user_profissional_demo");
  const isProfessionalConversationView = (conversation) => {
    const user = getCurrentUser();
    if (!isProfessionalUser(user)) return false;
    const professionalId = String(conversation?.professionalId || conversation?.order?.professionalId || conversation?.order?.providerId || "");
    if (professionalId && professionalId === String(user.id)) return true;
    return isDemoProfessionalUser(user) && Boolean(conversation?.orderId || conversation?.order?.id);
  };
  const normalizeStatusToken = (value) => {
    const normalized = String(value || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "");
    const stateMachine = window.Doke?.services?.orders?.stateMachine;
    if (stateMachine?.normalizeStatus) return stateMachine.normalizeStatus(normalized);
    if (normalized === "conversation") return "accepted";
    if (normalized === "responded") return "quoted";
    return normalized;
  };

  const getOrdersStateMachine = () => window.Doke?.services?.orders?.stateMachine || null;
  const getConversationOrder = (conversation) => Object.assign({}, conversation?.order || {}, {
    id: conversation?.order?.id || conversation?.orderId || "",
    clientId: conversation?.order?.clientId || conversation?.clientId || "",
    professionalId: conversation?.order?.professionalId || conversation?.professionalId || "",
    providerId: conversation?.order?.providerId || conversation?.professionalId || "",
    status: conversation?.order?.status || conversation?.status || "pending"
  });
  const canTransitionConversationOrder = (conversation, nextStatus) => {
    const user = getCurrentUser();
    if (!conversation || !user?.id) return false;
    const order = getConversationOrder(conversation);
    const stateMachine = getOrdersStateMachine();
    if (stateMachine?.canTransition) return stateMachine.canTransition(order, nextStatus, user);
    const current = normalizeStatusToken(order.status);
    const target = normalizeStatusToken(nextStatus);
    if (user.role === "professional" && isProfessionalConversationView(conversation)) {
      return current === "pending" ? ["accepted", "cancelled"].includes(target) : ["accepted", "conversation"].includes(current) && target === "quoted";
    }
    return user.role === "client" && String(order.clientId || "") === String(user.id) && current === "quoted" && ["in_progress", "cancelled"].includes(target);
  };
  const getMessageIdentifier = (message) => String(message?.id || message?.messageId || "").trim();
  const getFinancialMessageKind = (conversation, message) => {
    const type = String(message?.type || "").toLowerCase();
    if (type === "proposal_rejected") return type;
    if (type === "proposal") return "proposal";
    if (type !== "charge") return "";
    const explicitKind = String(message?.financialKind || message?.kind || "").toLowerCase();
    if (explicitKind === "proposal" || explicitKind === "charge") return explicitKind;
    if (message?.chargeCreatedAt || message?.chargeStatus) return "charge";
    const chargeMessageId = String(conversation?.order?.chargeMessageId || "");
    if (chargeMessageId) return getMessageIdentifier(message) === chargeMessageId ? "charge" : "proposal";
    return "proposal";
  };
  const isProposalMessage = (conversation, message) => getFinancialMessageKind(conversation, message) === "proposal";
  const isChargeMessage = (conversation, message) => getFinancialMessageKind(conversation, message) === "charge";
  const isFinancialMessage = (conversation, message) => Boolean(getFinancialMessageKind(conversation, message));
  const getActualChargeMessage = (conversation) => {
    const messages = Array.isArray(conversation?.messages) ? conversation.messages : [];
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (isChargeMessage(conversation, messages[index])) return messages[index];
    }
    return null;
  };
  const getCompletionNotice = (conversation) => (conversation?.messages || [])
    .find((message) => message[VERIFIED_QUOTE]?.completion) || null;
  const getPaidOrderActions = (conversation) => {
    if (!conversation || getOrderStatus(conversation) !== 'in_progress' || getConversationDisputePresentation(conversation)) return {};
    const messages = conversation.messages || [];
    if (!messages.some((message) => message[VERIFIED_QUOTE]?.paid)) return {};
    const completion = getCompletionNotice(conversation);
    const professional = isProfessionalConversationView(conversation);
    return {
      canReport: !professional,
      canRequest: professional && !completion && !messages.some((message) => message[VERIFIED_QUOTE]?.charge && !message[VERIFIED_QUOTE].paid),
      canConfirm: !professional && Boolean(completion && !completion[VERIFIED_QUOTE].loading)
    };
  };
  const orderDetailButton = '<button class="message-bubble__charge-pay doke-btn doke-btn--ghost" type="button" data-messages-open-order-detail aria-haspopup="dialog">Ver detalhes</button>';
  const reportOrderButton = '<button class="message-bubble__charge-pay doke-btn doke-btn--ghost" type="button" data-messages-open-dispute>Informar um problema</button>';
  const getFinancialActionKind = (conversation) => {
    const user = getCurrentUser();
    if (!conversation || !user?.id || !isProfessionalConversationView(conversation)) return "";
    if (canTransitionConversationOrder(conversation, "quoted") && !getVerifiedProposalDecision(conversation)) return "proposal";
    const order = getConversationOrder(conversation);
    if (normalizeStatusToken(order.status) !== "in_progress") return "";
    if (!window.Doke?.financeRepository?.createChargeSandbox) return "";
    if (getCompletionNotice(conversation)) return "";
    // Uma cobrança em aberto por vez; o servidor confere de novo ao enviar.
    const open = (conversation.messages || []).some((message) => message[VERIFIED_QUOTE]?.charge && !message[VERIFIED_QUOTE].paid);
    return open ? "" : "charge";
  };
  const canUseChargeAction = (conversation) => Boolean(getFinancialActionKind(conversation));

  const getDisputeReasonLabel = (dispute) => {
    const code = normalizeStatusToken(dispute?.reasonCode || "");
    const labels = {
      service_not_completed: "Serviço não foi concluído",
      different_result: "Resultado diferente do combinado",
      no_response: "Profissional não respondeu",
      other: "Outro motivo"
    };
    if (labels[code]) return labels[code];
    const reason = String(dispute?.reason || "").split(".")[0].trim();
    return reason || "Relato enviado pelo cliente";
  };

  const getDisputeResponseText = (dispute) => String(dispute?.responseText || dispute?.professionalResponse || "").trim();

  const isDisputePresentationActive = (presentation) => Boolean(presentation && ["contestacao", "analise"].includes(presentation.state));

  const getWalletDisputeForConversation = (conversation) => {
    if (conversation?.canonicalDispute) return conversation.canonicalDispute;
    const completion = getCompletionNotice(conversation);
    const canonical = completion?.[VERIFIED_QUOTE]?.dispute;
    if (canonical) return canonical;
    const wallet = window.Doke?.repositories?.wallet;
    const orderId = conversation?.orderId || conversation?.order?.id || "";
    if (!wallet || typeof wallet.listDisputes !== "function" || !orderId) return null;
    const disputes = wallet.listDisputes({ orderId, currentUser: false }) || [];
    return disputes[0] || null;
  };

  const getWalletTransactionForCharge = (conversation, message) => {
    const wallet = window.Doke?.repositories?.wallet;
    if (!wallet || typeof wallet.readWallet !== "function") return null;
    const data = wallet.readWallet() || {};
    const transactions = Array.isArray(data.transactions) ? data.transactions : [];
    const transactionId = String(message?.walletTransactionId || message?.transactionId || "");
    const orderId = String(conversation?.orderId || conversation?.order?.id || message?.orderId || "");
    const conversationId = String(conversation?.id || message?.conversationId || "");
    const messageId = String(message?.id || message?.messageId || "");
    return transactions.find((transaction) => {
      if (!transaction || String(transaction.type || "").toLowerCase() === "withdraw") return false;
      if (transactionId && String(transaction.id || "") === transactionId) return true;
      if (messageId && String(transaction.messageId || "") === messageId) return true;
      if (orderId && String(transaction.orderId || "") === orderId) return true;
      if (conversationId && String(transaction.conversationId || "") === conversationId) return true;
      return false;
    }) || null;
  };

  const getWalletReceiptUrl = (transaction) => {
    if (!transaction?.id) return "";
    return `carteira.html?transaction=${encodeURIComponent(transaction.id)}&receipt=1`;
  };

  const getChargeReceiptActionHtml = (conversation, message) => {
    const transaction = getWalletTransactionForCharge(conversation, message);
    if (isProfessionalConversationView(conversation)) {
      const receiptUrl = getWalletReceiptUrl(transaction);
      if (!receiptUrl) return "";
      return `<a class="message-bubble__charge-pay doke-btn doke-btn--ghost" href="${escapeHtml(receiptUrl)}" data-message-receivable>Ver recebível</a>`;
    }
    return '<button class="message-bubble__charge-pay doke-btn doke-btn--ghost" type="button" data-message-receipt>Ver comprovante</button>';
  };

  const getConversationDisputePresentation = (conversation) => {
    const dispute = getWalletDisputeForConversation(conversation);
    const explicit = conversation?.order?.disputeStatus || conversation?.disputeStatus || "";
    const status = normalizeStatusToken(dispute?.status || explicit || (getOrderStatus(conversation) === "disputed" ? "open" : ""));
    if (!status) return null;

    if (status === "resolvida_profissional" || status === "released") {
      return { state: "resolvida", label: "Repasse liberado", title: "Contestação encerrada", text: "Contestação encerrada. Repasse liberado ao profissional.", dispute };
    }

    if (status === "resolvida_cliente" || status === "reembolsado" || status === "refunded") {
      return { state: "reembolsado", label: "Reembolsado", title: "Contestação encerrada", text: "Contestação encerrada. Cliente reembolsado.", dispute };
    }

    if (["em_analise", "under_review", "responded"].includes(status)) {
      return { state: "analise", label: "Em análise", title: "Pedido em análise", text: "Mantenha a conversa centralizada aqui até a análise ser concluída.", dispute };
    }

    return { state: "contestacao", label: "Em contestação", title: "Pedido em contestação", text: "Mantenha a conversa centralizada aqui até a análise ser concluída.", dispute };
  };

  // Valor e pagamento conferidos no servidor. Símbolo: os metadados da mensagem, escritos por quem a
  // envia, não conseguem criar essa chave.
  const VERIFIED_QUOTE = Symbol("verifiedQuote");
  const getAdministrativeOutcome = (conversation) => {
    const dispute = getConversationDisputePresentation(conversation);
    if (["resolvida", "reembolsado"].includes(dispute?.state)) return dispute;
    const decision = [...(conversation?.messages || [])].reverse().find(isInstitutionalDecision);
    const resolution = normalizeStatusToken(decision?.resolution);
    if (["refund", "refunded", "refund_client", "cliente"].includes(resolution)) {
      return { state: "reembolsado", label: "Reembolsado", text: "Contestação encerrada. Cliente reembolsado." };
    }
    if (["release", "released", "release_professional", "profissional"].includes(resolution)) {
      return { state: "resolvida", label: "Repasse liberado", text: "Contestação encerrada. Repasse liberado ao profissional." };
    }
    if (!decision && conversation?.messages.some(isLegacyDisputeDecision)) {
      return { state: "resolvida", label: "Repasse liberado", text: "Contestação encerrada. Repasse liberado ao profissional." };
    }
    return null;
  };
  const isInstitutionalDecision = (message) => message.type === 'dispute_decision';
  const isDisputeOpening = (message) => message.type === 'completion_contest';
  const isDisputeResponse = (message) => message.type === 'completion_contest_response';
  const isLegacyDisputeDecision = (message) => message.type === 'completion_contest_closed';
  const usesVersionedProposalApproval = () => window.Doke?.services?.orders?.canApproveProposalVersion?.() === true;
  const getVerifiedProposalDecision = (conversation) => usesVersionedProposalApproval()
    ? (conversation?.messages || []).find(message => message[VERIFIED_QUOTE]?.decision?.budgetId)?.[VERIFIED_QUOTE]?.decision || null
    : null;
  // Aceita "1.234,56", "1234,56" e "50.00".
  const parseAmountCents = (value) => {
    const digits = String(value).replace(/[^\d.,]/g, "");
    const decimal = digits.includes(",") ? digits.replace(/\./g, "").replace(",", ".")
      : /\.\d{1,2}$/.test(digits) ? digits : digits.replace(/\./g, "");
    return Math.round(Number(decimal) * 100);
  };

  const getProposalCardPresentation = (conversation, message) => {
    const professionalView = isProfessionalConversationView(conversation);
    const orderStatus = getOrderStatus(conversation);
    const rejected = orderStatus === "cancelled" && conversation?.order?.cancellationType === "proposal_rejected";
    const approved = !usesVersionedProposalApproval()
      && (Boolean(conversation?.order?.proposalApprovedAt) || ["in_progress", "completed"].includes(orderStatus));
    const outcome = getAdministrativeOutcome(conversation);
    const verified = message[VERIFIED_QUOTE];
    if (message.proposalHistory && !verified) {
      const declined = message.proposalHistory.status === "declined";
      return {
        label: "Proposta", status: declined ? "Recusada" : message.proposalHistory.status === "expired" ? "Expirada" : "Substituída",
        state: "rejected", text: message.proposalHistory.declineReason || "", details: [],
        note: "", actionHtml: "", passive: true
      };
    }
    if (message.type === "proposal_rejected") {
      return {
        label: "Proposta", status: "Recusada", state: "rejected",
        text: message.text, details: [], note: "", actionHtml: "", passive: true
      };
    }
    // Quando o próprio profissional aceita, quem fecha a contestação é ele: não é decisão da Kontrat.
    const accepted = verified?.dispute?.status === "refunded" && verified.dispute.resolved_by === verified.dispute.professional_id;
    if (accepted || outcome && (verified?.completion || verified?.paid)) {
      const refunded = accepted || outcome.state === "reembolsado";
      return {
        label: accepted ? "O profissional aceitou" : "Decisão da Kontrat",
        status: refunded ? (professionalView ? "Cliente reembolsado" : "Dinheiro devolvido") : "Pagamento liberado",
        state: "completed",
        text: refunded
          ? (professionalView ? "O valor voltou para o cliente." : "O valor voltou para você.")
          : (professionalView ? "O valor foi liberado para você." : "O valor foi para o profissional."),
        details: [],
        note: "Pagamento de teste: nenhum valor real foi movimentado.",
        actionHtml: getChargeReceiptActionHtml(conversation, message), passive: true
      };
    }
    if (verified?.paid && !verified.completion && isDisputePresentationActive(getConversationDisputePresentation(conversation))) {
      const dispute = getWalletDisputeForConversation(conversation);
      const response = getDisputeResponseText(dispute);
      return {
        label: "Problema relatado", status: "Kontrat analisando", state: "pending",
        text: "O pagamento fica protegido até a decisão.",
        details: dispute ? [getDisputeReasonLabel(dispute)] : [],
        note: response ? `${professionalView ? "Você" : "Profissional"}: ${response}` : "",
        actionHtml: orderDetailButton, passive: true
      };
    }

    if (message[VERIFIED_QUOTE]?.completion) {
      const { approved, paymentReleased, contested, loading, cents, photoUrl, responsePhotoUrl, dispute, rating } = message[VERIFIED_QUOTE];
      // rating: número quando já avaliado, 0 quando falta avaliar, indefinido enquanto não se sabe.
      const reviewItem = !approved ? ""
        : rating === 0 && !professionalView
          ? '<button class="message-bubble__charge-pay doke-btn doke-btn--primary" type="button" data-message-review>Avaliar</button>' : "";
      const link = (url, label) => url
        ? `<a class="message-bubble__charge-meta" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`
        : "";
      const photoLink = link(photoUrl, contested ? "Foto do cliente" : "Ver foto enviada") + link(responsePhotoUrl, "Foto do profissional");
      // Mesmo padrão de produto e aluguel: 48h para "Aceitar" ou "Não aceitar"; serviço não realizado vai direto para a equipe.
      const open = contested && dispute?.status === "open";
      const answerBy = Date.parse(dispute?.created_at) + 48 * 3600000;
      const waitingAnswer = open && dispute.reason !== "Serviço não realizado" && dispute.description !== "professional_absent" && answerBy > Date.now();
      const deadline = waitingAnswer
        ? new Date(answerBy).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).replace(",", " às")
        : "";
      const contestButton = open && professionalView
        ? '<button class="message-bubble__charge-pay doke-btn doke-btn--tonal" type="button" data-message-respond-contest>Não aceitar</button><button class="message-bubble__charge-pay doke-btn doke-btn--primary" type="button" data-message-accept-contest>Aceitar</button>'
        : "";
      const waiting = !approved && !contested;
      const needsAnswer = waiting && !professionalView;
      if (approved && paymentReleased) {
        return {
          label: "", status: "Pagamento liberado", state: "approved",
          kicker: "Pedido concluído", heading: "Deu tudo certo!",
          completionIcon: true, text: professionalView ? "O cliente aprovou o serviço e o valor foi liberado para você." : "Você aprovou o serviço e o valor foi para o profissional.",
          details: [], note: "", actionHtml: reviewItem + photoLink, passive: !reviewItem
        };
      }
      return {
        label: "",
        status: approved ? "Aprovado"
          : contested ? (contestButton ? "Falta você responder" : waitingAnswer ? "Aguardando o profissional" : "Kontrat analisando")
            : needsAnswer ? "Falta você aprovar" : "Aguardando o cliente",
        state: approved ? "approved" : "pending",
        kicker: needsAnswer ? "Conclusão do serviço" : approved ? "Conclusão confirmada" : "Valor protegido",
        heading: needsAnswer ? "O serviço foi realizado?" : "",
        completionIcon: needsAnswer,
        text: approved
          ? "O cliente confirmou o serviço. Consulte o estado do pagamento nos detalhes."
          : contested
            ? (dispute?.reason || "O pagamento fica protegido até a decisão.")
            : professionalView
              ? "Aguardando o cliente conferir e aprovar o serviço."
              : "O profissional informou que terminou o serviço.",
        details: contested && dispute?.description ? [`${professionalView ? "Cliente" : "Você"}: ${dispute.description}`] : [],
        note: approved
          ? "Nenhum valor real foi movimentado."
          : contested
            ? (dispute?.professional_response
              ? `${professionalView ? "Você" : "Profissional"}: ${dispute.professional_response}`
              : !deadline ? "A equipe vai decidir. O pagamento fica protegido."
                : professionalView ? `Sem resposta até ${deadline}, a equipe decide.` : `O profissional tem até ${deadline} para responder.`)
            : professionalView
              ? "O valor é liberado quando o cliente aprovar. Pagamento de teste."
              : "Você não paga nada a mais. Ao confirmar, o valor vai para o profissional e não dá para desfazer.",
        actionHtml: loading
          ? '<span class="message-bubble__charge-meta">Carregando...</span>'
          : waiting && !professionalView
          ? `${reportOrderButton}<button class="message-bubble__charge-pay doke-btn doke-btn--primary" type="button" data-message-approve-completion${cents > 0 ? "" : " disabled"}>Confirmar conclusão</button>`
          : (contested ? orderDetailButton : "") + contestButton + reviewItem + photoLink,
        passive: contestButton || (approved && rating === 0 && !professionalView) ? false : !waiting || professionalView
      };
    }

    if (message[VERIFIED_QUOTE]?.charge) {
      const paid = Boolean(message[VERIFIED_QUOTE]?.paid);
      const payable = message[VERIFIED_QUOTE]?.cents > 0;
      return {
        label: "",
        status: paid ? "Pago (teste)" : "Aguardando pagamento",
        state: paid ? "approved" : "pending",
        kicker: "Cobrança extra",
        text: message.chargeDescription || "Valor adicional deste pedido.",
        details: [],
        note: "Pagamento de teste: nenhum valor real é cobrado.",
        actionHtml: paid
          ? ''
          : professionalView
            ? ''
            : `<button class="message-bubble__charge-pay doke-btn doke-btn--primary" type="button" data-message-pay-quote${payable ? "" : " disabled"}>Pagar</button>`,
        passive: paid || professionalView
      };
    }

    if (message[VERIFIED_QUOTE]?.paid) {
      const released = verified?.paymentState === "released";
      return {
        label: "Proposta paga",
        status: released ? "Pagamento liberado" : "Pagamento protegido",
        state: "approved",
        text: released
          ? (professionalView ? "O valor foi liberado para você." : "O valor foi para o profissional.")
          : (professionalView ? "Quando terminar o serviço, marque como concluído." : "O valor só vai para o profissional quando você aprovar o serviço."),
        details: [],
        note: "Pagamento de teste: nenhum valor real foi cobrado.",
        actionHtml: "",
        passive: true
      };
    }

    const decision = message[VERIFIED_QUOTE]?.decision;
    if (message.serverProposal && decision?.budgetId) {
      return {
        label: "Proposta aprovada", status: professionalView ? "Aguardando pagamento do cliente" : "Aguardando pagamento", state: "approved",
        kicker: "", text: "",
        details: [],
        note: "",
        actionHtml: professionalView ? "" : '<button class="message-bubble__charge-pay doke-btn doke-btn--primary" type="button" data-message-pay-approved-quote>Realizar pagamento</button>',
        passive: professionalView
      };
    }

    if (professionalView) {
      if (rejected) {
        return {
          label: "Proposta recusada",
          status: "Pedido encerrado",
          state: "rejected",
          kicker: "Cliente recusou a proposta",
          text: message.text || "O cliente recusou a proposta e o pedido foi encerrado.",
          details: [],
          note: conversation?.order?.refusalReason || "A decisão ficou registrada no pedido.",
          actionHtml: '',
          passive: true
        };
      }
      if (approved) {
        const canIssueCharge = getFinancialActionKind(conversation) === "charge";
        return {
          label: "Proposta aprovada",
          status: "Atendimento liberado",
          state: "approved",
          kicker: "Cliente aprovou a proposta",
          text: message.text || "O cliente aprovou os valores. O atendimento pode seguir e a cobrança será emitida separadamente.",
          details: [],
          note: canIssueCharge
            ? "Envie a cobrança para liberar o pagamento do cliente."
            : "Proposta e cobrança são registros distintos.",
          actionHtml: canIssueCharge
            ? '<button class="message-bubble__charge-pay doke-btn doke-btn--primary" type="button" data-messages-charge-action>Enviar cobrança</button>'
            : '<span class="message-bubble__charge-meta">Atendimento em andamento</span>',
          passive: !canIssueCharge
        };
      }
      return {
        label: "Proposta enviada",
        status: "Aguardando decisão",
        state: "pending",
        kicker: "Proposta para aprovação",
        text: message.text || "O cliente ainda precisa responder.",
        details: [],
        note: "",
        actionHtml: '',
        passive: true
      };
    }

    if (rejected) {
      return {
        label: "Proposta recusada",
        status: "Pedido encerrado",
        state: "rejected",
        kicker: "Decisão registrada",
        text: message.text || "A proposta foi recusada e o pedido foi encerrado.",
        details: [],
        note: conversation?.order?.refusalReason || "A decisão ficou registrada no histórico.",
        actionHtml: '',
        passive: true
      };
    }
    if (approved) {
      return {
        label: "Proposta aprovada",
        status: "Atendimento liberado",
        state: "approved",
        kicker: "Proposta aceita",
        text: message.text || "Você aprovou a proposta. A cobrança será enviada separadamente pelo profissional.",
        details: [],
        note: "A aprovação não confirma pagamento.",
        actionHtml: '<span class="message-bubble__charge-meta">Aguardando cobrança</span>',
        passive: true
      };
    }
    if (message.serverProposal) {
      const quote = message[VERIFIED_QUOTE];
      const versioned = usesVersionedProposalApproval();
      const payable = quote?.cents > 0 && (!versioned || Boolean(quote.budgetId));
      return {
        label: "Proposta recebida",
        status: versioned ? "Aguardando aprovação" : "Aguardando pagamento",
        state: "pending",
        kicker: "Proposta do profissional",
        text: "",
        details: [],
        note: versioned ? "Aprovar esta versão não realiza pagamento." : payable
          ? "Pagamento em modo de teste: nenhum valor real é cobrado."
          : "Aguarde o valor da proposta para pagar.",
        actionHtml: orderStatus === "quoted"
          ? (versioned ? `<button class="message-bubble__charge-pay doke-btn doke-btn--ghost" type="button" data-message-reject-proposal${payable ? "" : " disabled"}>Recusar proposta</button>` : "")
            + `<button class="message-bubble__charge-pay doke-btn doke-btn--primary" type="button" data-message-pay-quote${payable ? "" : " disabled"}>${versioned ? "Aprovar proposta" : "Pagar"}</button>`
          : "",
        passive: false
      };
    }
    return {
      label: "Proposta enviada",
      status: "Aguardando sua decisão",
      state: "pending",
      kicker: "Proposta para aprovação",
      text: message.text || "Revise os valores e escolha aprovar ou recusar a proposta.",
      details: [],
      note: "O atendimento é liberado depois do pagamento.",
      actionHtml: '<button class="message-bubble__charge-pay doke-btn doke-btn--primary" type="button" data-message-approve-proposal>Pagar proposta</button><button class="message-bubble__charge-pay doke-btn doke-btn--ghost" type="button" data-message-reject-proposal' + (message[VERIFIED_QUOTE]?.budgetId ? '' : ' disabled') + '>Recusar proposta</button>',
      passive: false
    };
  };

  const getChargeCardPresentation = (conversation, message) => {
    const professionalView = isProfessionalConversationView(conversation);
    const ownerView = professionalView && message?.mine === true;
    const orderStatus = getOrderStatus(conversation);
    const paymentStatus = normalizeStatusToken(conversation?.order?.paymentStatus || message?.paymentStatus || "");
    const completionStatus = normalizeStatusToken(conversation?.order?.completionStatus || message?.completionStatus || "");
    const disputeActive = Boolean(getConversationDisputePresentation(conversation));
    const reviewed = message?.reviewed === true || Boolean(conversation?.order?.reviewId || conversation?.order?.reviewedAt);
    const completed = reviewed || message?.completed === true || orderStatus === "completed" || paymentStatus === "released";
    const paid = message?.paid === true || ["paid", "confirmed", "held", "released"].includes(paymentStatus);
    const completionRequested = completionStatus === "requested";

    if (ownerView) {
      if (reviewed) {
        return {
          label: "Cobrança concluída",
          status: "Avaliação recebida",
          state: "reviewed",
          kicker: "Atendimento avaliado",
          text: message.text || "O cliente concluiu o fluxo e registrou a avaliação do atendimento.",
          details: [],
          note: "Fluxo encerrado com avaliação registrada.",
          actionHtml: '<span class="message-bubble__charge-meta">Concluído</span>' + getChargeReceiptActionHtml(conversation, message),
          passive: true
        };
      }
      if (completed) {
        return {
          label: "Cobrança concluída",
          status: "Pagamento liberado",
          state: "completed",
          kicker: "Atendimento finalizado",
          text: message.text || "O cliente confirmou a conclusão e o pagamento em garantia foi liberado.",
          details: [],
          note: "Pedido encerrado. A avaliação do cliente pode chegar a qualquer momento.",
          actionHtml: '<span class="message-bubble__charge-meta">Saldo liberado</span>' + getChargeReceiptActionHtml(conversation, message),
          passive: true
        };
      }
      if (disputeActive) {
        return {
          label: "Cobrança em análise",
          status: "Contestação aberta",
          state: "disputed",
          kicker: "Liberação suspensa",
          text: message.text || "O cliente relatou um problema e o pagamento permanece protegido enquanto a contestação é analisada.",
          details: [],
          note: "A conclusão fica bloqueada até a resolução da contestação.",
          actionHtml: '<span class="message-bubble__charge-meta">Em contestação</span>' + getChargeReceiptActionHtml(conversation, message),
          passive: true
        };
      }
      if (paid && completionRequested) {
        return {
          label: "Conclusão solicitada",
          status: "Aguardando cliente",
          state: "completion-requested",
          kicker: "Serviço informado como concluído",
          text: message.text || "Você informou a conclusão do serviço. O cliente deve confirmar a entrega ou relatar um problema.",
          details: [],
          note: "O valor continua protegido até a confirmação do cliente.",
          actionHtml: '<span class="message-bubble__charge-meta">Aguardando confirmação</span>' + getChargeReceiptActionHtml(conversation, message),
          passive: true
        };
      }
      if (paid) {
        return {
          label: "Cobrança paga",
          status: "Pagamento em garantia",
          state: "paid",
          kicker: "Execução em andamento",
          text: message.text || "O pagamento está protegido pela Kontrat. Solicite a conclusão somente depois de finalizar o serviço.",
          details: [],
          note: "A solicitação permitirá que o cliente confirme a entrega ou relate um problema.",
          actionHtml: '<button class="message-bubble__charge-pay is-complete doke-btn doke-btn--success" type="button" data-message-request-completion>Solicitar conclusão</button>' + getChargeReceiptActionHtml(conversation, message),
          passive: false
        };
      }
      return {
        label: "Cobrança enviada",
        status: "Aguardando pagamento",
        state: "pending",
        kicker: "Pagamento pendente",
        text: message.text || "A cobrança foi enviada ao cliente e ainda aguarda pagamento.",
        details: [],
        note: "O atendimento continua em andamento; pagamento ainda não confirmado.",
        actionHtml: '<span class="message-bubble__charge-meta">Aguardando cliente</span>',
        passive: true
      };
    }

    if (reviewed) {
      return {
        label: "Cobrança paga",
        status: "Atendimento avaliado",
        state: "reviewed",
        kicker: "Fluxo concluído",
        text: message.text || "O atendimento foi concluído e avaliado.",
        details: [],
        note: "Fluxo encerrado com avaliação registrada.",
        actionHtml: getChargeReceiptActionHtml(conversation, message),
        passive: true
      };
    }
    if (completed) {
      return {
        label: "Cobrança paga",
        status: "Pagamento liberado",
        state: "completed",
        kicker: "Atendimento concluído",
        text: message.text || "A conclusão foi confirmada e o pagamento em garantia foi liberado.",
        details: [],
        note: "Avalie o atendimento para encerrar o fluxo.",
        actionHtml: '<button class="message-bubble__charge-pay is-done doke-btn doke-btn--ghost" type="button" data-message-review>Avaliar</button>' + getChargeReceiptActionHtml(conversation, message),
        passive: false
      };
    }
    if (disputeActive) {
      return {
        label: "Cobrança em análise",
        status: "Contestação aberta",
        state: "disputed",
        kicker: "Problema registrado",
        text: message.text || "O pagamento permanece em garantia enquanto a contestação é analisada.",
        details: [],
        note: "A conclusão e a liberação ficam suspensas até a resolução.",
        actionHtml: getChargeReceiptActionHtml(conversation, message),
        passive: true
      };
    }
    if (paid && completionRequested) {
      return {
        label: "Conclusão solicitada",
        status: "Confirme a entrega",
        state: "completion-requested",
        kicker: "O profissional concluiu o serviço",
        text: message.text || "Confirme a conclusão para liberar o pagamento ou relate um problema.",
        details: [],
        note: "O valor só será liberado após sua confirmação.",
        actionHtml: '<button class="message-bubble__charge-pay is-complete doke-btn doke-btn--success" type="button" data-message-complete>Confirmar conclusão</button>' + getChargeReceiptActionHtml(conversation, message),
        passive: false
      };
    }
    if (paid) {
      return {
        label: "Cobrança paga",
        status: "Pagamento em garantia",
        state: "paid",
        kicker: "Atendimento em execução",
        text: message.text || "O pagamento está protegido pela Kontrat enquanto o profissional executa o serviço.",
        details: [],
        note: "A confirmação será liberada quando o profissional solicitar a conclusão.",
        actionHtml: '<span class="message-bubble__charge-meta">Aguardando conclusão</span>' + getChargeReceiptActionHtml(conversation, message),
        passive: true
      };
    }
    return {
      label: "Cobrança recebida",
      status: "Aguardando pagamento",
      state: "pending",
      kicker: "Pagamento pendente",
      text: message.text || "A cobrança foi emitida com base na proposta aprovada.",
      details: [],
      note: "O pagamento será confirmado apenas na etapa própria.",
      actionHtml: '<button class="message-bubble__charge-pay doke-btn doke-btn--primary" type="button" data-message-pay>Pagar agora</button>',
      passive: false
    };
  };

  const getFinancialCardPresentation = (conversation, message) => {
    if (message.type !== "proposal_rejected" && !isProposalMessage(conversation, message)) return getChargeCardPresentation(conversation, message);
    const card = getProposalCardPresentation(conversation, message);
    // Os itens aparecem sempre iguais, em qualquer situação da proposta.
    return message.proposalItems?.length ? { ...card, details: [...message.proposalItems, ...card.details] } : card;
  };

  // Um cartão por pedido: mostra o momento atual. O que já passou vira uma linha.
  const isHistoricProposal = (message) => message.type === "proposal_rejected" || Boolean(message.proposalHistory && !message[VERIFIED_QUOTE]);
  const isDisputeEvent = (message) => isDisputeOpening(message) || isDisputeResponse(message) || isInstitutionalDecision(message) || isLegacyDisputeDecision(message);
  const getCurrentOrderMessage = (conversation) => {
    const events = (conversation?.messages || []).filter((message) => isFinancialMessage(conversation, message)
      && !isHistoricProposal(message) && !conversation.proposalDuplicateIds?.has(message.id));
    if (!events.length) return null;
    const last = (match) => events.filter(match).pop();
    if (getConversationDisputePresentation(conversation) || getAdministrativeOutcome(conversation)) {
      return last((message) => message[VERIFIED_QUOTE]?.completion) || last((message) => message[VERIFIED_QUOTE]?.paid) || events[events.length - 1];
    }
    // Uma decisão pendente nunca fica escondida atrás de um aviso mais novo.
    return last((message) => !getFinancialCardPresentation(conversation, message).passive) || events[events.length - 1];
  };
  // Concluir e relatar problema acompanham o cartão atual, onde a pessoa está lendo.
  const getProgressAction = (conversation) => {
    if (getCompletionNotice(conversation)) return { html: "", note: "" };
    const actions = getPaidOrderActions(conversation);
    if (actions.canReport) return { html: reportOrderButton, note: "" };
    if (actions.canRequest) return { html: '<button class="message-bubble__charge-pay doke-btn doke-btn--primary" type="button" data-messages-complete-order>Marcar como concluído</button>', note: "" };
    const waitingCharge = isProfessionalConversationView(conversation) && getOrderStatus(conversation) === "in_progress"
      && (conversation.messages || []).some((message) => message[VERIFIED_QUOTE]?.charge && !message[VERIFIED_QUOTE].paid);
    return { html: "", note: waitingCharge ? "Você poderá concluir o serviço depois deste pagamento." : "" };
  };
  // Hora só entra quando é a hora do próprio fato: a da proposta é a do envio, não a do pagamento.
  const getOrderEventLine = (conversation, message) => {
    const professionalView = isProfessionalConversationView(conversation);
    const timed = (text) => message.time ? `${text}, ${message.time}` : text;
    if (isDisputeOpening(message)) return timed(professionalView ? "O cliente relatou um problema" : "Você relatou um problema");
    if (isDisputeResponse(message)) return timed(professionalView ? "Você respondeu ao problema" : "O profissional respondeu");
    if (isInstitutionalDecision(message) || isLegacyDisputeDecision(message)) {
      const outcome = getAdministrativeOutcome(conversation);
      return timed(!outcome ? "A Kontrat encerrou a análise"
        : outcome.state === "reembolsado" ? "A Kontrat decidiu: cliente reembolsado" : "A Kontrat decidiu: pagamento liberado ao profissional");
    }
    const quote = message[VERIFIED_QUOTE];
    const amount = /\d/.test(String(message.amount || "")) ? ` de ${message.amount}` : "";
    if (quote?.completion) return timed(professionalView ? "Você marcou o serviço como concluído" : "O profissional terminou o serviço");
    if (quote?.charge) return `Cobrança extra${amount} ${quote.paid ? "paga" : "enviada"}`;
    if (message.type === "proposal_rejected") return timed("Proposta recusada");
    if (message.proposalHistory && !quote) {
      const { status, declineReason } = message.proposalHistory;
      return `Proposta${amount} ${status === "declined" ? "recusada" : status === "expired" ? "expirou" : "substituída"}${status === "declined" && declineReason ? `: ${declineReason}` : ""}`;
    }
    if (isChargeMessage(conversation, message)) return `Cobrança${amount} enviada`;
    return `Proposta${amount} ${quote?.paid ? "paga" : quote?.approved ? "aprovada" : "enviada"}`;
  };

  const syncChargeActionVisibility = (conversation) => {
    const actionKind = getFinancialActionKind(conversation);
    const allowed = Boolean(actionKind);
    const button = document.querySelector("[data-messages-charge]");
    if (!button) return false;
    const label = actionKind === "charge" ? "Cobrança" : "Proposta";
    const text = button.querySelector("span");
    if (text) text.textContent = label;
    button.setAttribute("aria-label", actionKind === "charge" ? "Enviar cobrança" : "Enviar proposta");
    button.hidden = !allowed;
    button.setAttribute("aria-hidden", allowed ? "false" : "true");
    button.disabled = !allowed;
    return allowed;
  };

  const getCurrentMessageAuthorProfile = () => {
    const sessionUser = window.Doke?.session?.getCurrentUser?.() || window.DokeAuth?.service?.getCurrentUser?.() || {};
    const resolved = window.DokeMessageAuthor?.resolve?.({
      name: sessionUser.displayName || sessionUser.name || sessionUser.fullName || sessionUser.email || 'Você',
      avatarUrl: sessionUser.avatarUrl || sessionUser.avatar || sessionUser.photoUrl || sessionUser.photo || '',
      initials: sessionUser.initials || sessionUser.avatarInitials || ''
    }, 'Você') || { name: 'Você', url: '', initials: 'VC' };
    return resolved;
  };

  const resolveThreadMessageAuthor = (message, conversation) => {
    const current = getCurrentMessageAuthorProfile();
    if (message?.mine) return current;
    // Com o perfil real da outra pessoa carregado, ele vale mais do que o nome guardado na mensagem.
    const peerName = conversation?.peerProfileResolved
      ? (conversation.name || conversation.peerName || 'Membro')
      : (message?.author || conversation?.name || conversation?.peerName || 'Membro');
    return window.DokeMessageAuthor?.resolve?.({
      name: peerName,
      avatarUrl: message?.authorAvatarUrl || message?.avatarUrl || conversation?.avatarUrl || conversation?.photoUrl || conversation?.avatar || '',
      initials: message?.authorInitials || conversation?.peerInitials || conversation?.initials || ''
    }, peerName) || { name: peerName, url: '', initials: getConversationInitials(peerName) };
  };

  // Perfil da outra pessoa da conversa: profissional abre o perfil público; cliente, o perfil de cliente.
  const getPeerProfileUrl = (conversation) => {
    const me = String(getCurrentUserId() || '');
    const clientId = String(conversation?.order?.clientId || conversation?.clientId || '');
    const professionalId = String(conversation?.order?.professionalId || conversation?.professionalId || conversation?.order?.providerId || '');
    let peerId = '';
    let peerIsProfessional = false;
    if (me && me === professionalId && clientId) peerId = clientId;
    else if (me && me === clientId && professionalId) { peerId = professionalId; peerIsProfessional = true; }
    else if (professionalId) { peerId = professionalId; peerIsProfessional = true; }
    else peerId = clientId;
    if (!peerId || peerId === me) return '';
    return peerIsProfessional ? `perfil.html?id=${encodeURIComponent(peerId)}` : `perfil-cliente.html?id=${encodeURIComponent(peerId)}`;
  };

  // Foto que abre o perfil: vira link acessível (Enter/Espaço) quando há perfil para abrir.
  const profileLinkAttributes = (url, name) => (url
    ? ` role="link" tabindex="0" data-profile-url="${escapeHtml(url)}" aria-label="Ver perfil de ${escapeHtml(name || 'contato')}"`
    : ' aria-hidden="true"');

  const renderMessageAuthorAvatar = (author, profileUrl = '') => {
    const attributes = profileLinkAttributes(profileUrl, author?.name);
    if (author?.url) {
      return `<span class="message-author-avatar doke-avatar"${attributes}><img src="${escapeHtml(author.url)}" alt="" loading="lazy" decoding="async"></span>`;
    }
    return `<span class="message-author-avatar doke-avatar"${attributes}>${escapeHtml(author?.initials || 'K')}</span>`;
  };

  // Links temporários dos anexos guardados: o servidor devolve só o caminho do arquivo.
  const attachmentUrlCache = new Map();
  const ATTACHMENT_URL_LIFETIME_MS = 240000;
  const ATTACHMENT_URL_RETRY_MS = 60000;
  const applyCachedAttachmentUrls = (attachment) => {
    if (!attachment?.path) return attachment;
    const cached = attachmentUrlCache.get(attachment.path);
    if (!cached || !cached.url || cached.expiresAt <= Date.now()) return attachment;
    return { ...attachment, url: cached.url, downloadUrl: cached.downloadUrl || cached.url, previewable: true };
  };

  const normalizeLocalMessage = (message, conversation) => {
    const currentUserId = getCurrentUserId();
    const senderId = message?.senderId || message?.authorId || '';
    const mine = senderId ? Boolean(currentUserId && String(senderId) === String(currentUserId)) : message?.mine === true;
    const attachmentRepository = window.Doke?.repositories?.attachments;
    const rawAttachments = Array.isArray(message?.attachments)
      ? message.attachments
      : message?.attachment
        ? [message.attachment]
        : [];
    const attachments = (attachmentRepository?.normalizeAll
      ? attachmentRepository.normalizeAll(rawAttachments)
      : rawAttachments).map(applyCachedAttachmentUrls);
    const attachment = attachments[0] || null;
    const type = message?.type || (attachment && /^image\//i.test(attachment.type || "") ? "image" : attachment && /^audio\//i.test(attachment.type || "") ? "audio" : attachment ? "attachment" : "text");
    const attachmentSeconds = Number(attachment?.duration) || 0;
    return {
      id: message?.id || "",
      senderId: message?.senderId || message?.authorId || "",
      author: mine ? "Você" : (message?.author && message.author !== "Você" ? message.author : conversation?.name) || "Contato",
      authorAvatarUrl: message?.authorAvatarUrl || message?.avatarUrl || "",
      authorInitials: message?.authorInitials || "",
      createdAt: message?.createdAt || message?.sentAt || message?.timestamp || "",
      time: message?.time || "agora",
      text: message?.text || message?.body || "",
      mine,
      read: message?.read === true || message?.status === "read",
      type,
      resolution: message?.resolution || "",
      rejectedBudgetId: message?.rejectedBudgetId || "",
      attachments,
      attachment,
      src: attachment?.url || message?.src || "",
      duration: message?.duration || (attachmentSeconds ? `${String(Math.floor(attachmentSeconds / 60)).padStart(2, "0")}:${String(attachmentSeconds % 60).padStart(2, "0")}` : ""),
      speed: message?.speed || "1x",
      amount: message?.amount || "",
      installments: message?.installments || "",
      paid: message?.paid === true,
      completed: message?.completed === true,
      reviewed: message?.reviewed === true,
      paymentMethod: message?.paymentMethod || "",
      paidAmount: message?.paidAmount || "",
      walletTransactionId: message?.walletTransactionId || "",
      transactionId: message?.transactionId || "",
      walletReleased: message?.walletReleased === true,
      replyTo: message?.replyTo || null
    };
  };

  const deliveryLabels = {
    pending: 'Enviando…',
    recoverable: 'Ainda não recebemos a confirmação. A mensagem pode ter sido entregue.',
    confirmed: 'Enviada',
    conflict: 'Não foi possível confirmar esta mensagem. Confira a conversa antes de enviar outra.',
    cancelled: 'Tentativas interrompidas. A mensagem ainda pode ter sido entregue.'
  };

  const reconcileMessageDeliveries = (conversationId, conversation) => {
    const deliveries = window.Doke?.services?.messageDelivery?.list(conversationId) || [];
    deliveries.forEach((entry) => {
      const index = conversation.messages.findIndex((message) => message.deliveryCommandId === entry.commandId
        || (entry.state === 'confirmed' && message.id && message.id === entry.message.id));
      const canonical = index >= 0 && entry.state === 'confirmed' && conversation.messages[index].id === entry.message.id;
      const message = Object.assign({}, index >= 0 ? conversation.messages[index] : {},
        canonical ? {} : normalizeLocalMessage(entry.message, conversation), { deliveryCommandId: entry.commandId, deliveryState: entry.state });
      if (index >= 0) conversation.messages[index] = message;
      else conversation.messages.push(message);
      if (entry.state === 'confirmed' && message.id) {
        conversation.messages = conversation.messages.filter((item) => item === message || item.id !== message.id);
      }
    });
  };

  // Aviso curto no pé da tela. Vários pontos da página já o chamavam sem que existisse.
  let messagesToastTimer = null;
  const showCopyToast = (message) => {
    const text = String(message || "").trim();
    if (!text) return;
    let toast = document.querySelector("[data-messages-toast]");
    if (!toast) {
      toast = document.createElement("div");
      toast.className = "messages-toast";
      toast.setAttribute("data-messages-toast", "");
      toast.setAttribute("role", "status");
      toast.setAttribute("aria-live", "polite");
      document.body.appendChild(toast);
    }
    toast.textContent = text;
    toast.classList.add("is-visible");
    window.clearTimeout(messagesToastTimer);
    messagesToastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 3200);
  };

  // Só o que o servidor sabe: enviada ou vista. "Entregue" não é registrado, então não aparece.
  const renderMessageReceipt = (message) => {
    if (!message.mine) return "";
    // Enviando: um relógio no lugar dos traços, para o balão ter o mesmo tamanho do enviado.
    if (message.deliveryState === "pending") return '<span class="message-receipt" role="img" aria-label="Enviando" data-message-delivery="pending"><svg viewBox="0 0 18 12" aria-hidden="true"><circle cx="9" cy="6" r="5"></circle><path d="M9 3.5V6l2 1.2"></path></svg></span>';
    if (message.deliveryState && message.deliveryState !== "confirmed") return "";
    if (!message.deliveryState && !message.id) return "";
    const seen = message.read === true;
    return `<span class="message-receipt${seen ? " message-receipt--seen" : ""}" role="img" aria-label="${seen ? "Vista" : "Enviada"}"${message.deliveryState ? ' data-message-delivery="confirmed"' : ""}><svg viewBox="0 0 18 12" aria-hidden="true">${seen ? '<path d="m1 6.5 3.5 3.5L12 2"></path><path d="m7.5 9 1 1L17 2"></path>' : '<path d="m4 6.5 3.5 3.5L15 2"></path>'}</svg></span>`;
  };

  const renderMessageDelivery = (message) => {
    // A confirmada vai na linha do horário, para o balão não crescer.
    if (!message.deliveryState || ['pending', 'confirmed'].includes(message.deliveryState)) return '';
    const key = escapeHtml(message.deliveryCommandId);
    // As ações aparecem só se o envio não for confirmado.
    const canCancel = message.deliveryState === 'recoverable';
    return `<div class="message-delivery" data-message-delivery="${escapeHtml(message.deliveryState)}">
      <span class="message-delivery__status">${deliveryLabels[message.deliveryState] || ''}</span>
      ${canCancel ? `<div class="message-delivery__actions">
        ${message.deliveryState === 'recoverable' ? `<button type="button" class="doke-btn doke-btn--ghost doke-btn--sm" data-message-delivery-retry="${key}" aria-label="Tentar confirmar novamente esta mensagem">Tentar novamente</button>` : ''}
        <button type="button" class="doke-btn doke-btn--ghost doke-btn--sm" data-message-delivery-cancel="${key}">Interromper tentativas</button>
      </div>` : ''}
    </div>`;
  };

  // O servidor entrega o histórico com o estado de cada mensagem; o que ainda não foi
  // lido e veio do outro lado é o que conta como não lida. Só vale com a API ativa:
  // a conversa aberta é marcada como lida por renderThread.
  const countUnreadFromServer = (conversation) => {
    if (window.Doke?.services?.messages?.getMessagesProviderStatus?.().messagesApiActive !== true) return 0;
    const me = String(getCurrentUserId() || "");
    if (!me) return 0;
    return (conversation?.messages || []).filter((message) => {
      const sender = String(message?.senderId || message?.authorId || "");
      if (!sender || sender === me) return false;
      if (message?.read === true) return false;
      const status = String(message?.status || "sent");
      return status === "sent" || status === "delivered";
    }).length;
  };

  const mapLocalConversation = (conversation) => {
    const order = conversation?.order || {};
    const hasOrderContext = Boolean(conversation?.orderId || order.id);
    return {
      avatar: conversation?.avatar || conversation?.peerInitials || "",
      avatarUrl: conversation?.avatarUrl || conversation?.photoUrl || (/^(data:image\/|blob:|https?:\/\/|assets\/|\/)/i.test(String(conversation?.avatar || "")) ? conversation.avatar : ""),
      peerInitials: conversation?.peerInitials || "",
      name: conversation?.name || conversation?.peerName || "Profissional",
      peerProfileResolved: conversation?.peerProfileResolved === true,
      peerRole: conversation?.peerRole || "professional",
      lastSeen: conversation?.lastSeen || "Conversa do pedido",
      unread: Number(conversation?.unread || conversation?.unreadCount || 0) || countUnreadFromServer(conversation),
      group: hasOrderContext ? "orders" : conversation?.group || "contacts",
      orderId: conversation?.orderId || order.id || "",
      orderLink: conversation?.orderLink,
      createdAt: conversation?.createdAt || "",
      lastMessageAt: conversation?.lastMessageAt || "",
      serviceId: conversation?.serviceId || order.serviceId || "",
      order: Object.assign({}, order, {
        id: conversation?.orderId || order.id || "",
        clientId: conversation?.clientId || order.clientId || "",
        clientName: conversation?.clientName || order.clientName || "Cliente",
        professionalId: conversation?.professionalId || order.professionalId || order.providerId || "",
        professionalName: conversation?.professionalName || order.providerName || order.provider || "Profissional",
        title: order.title || order.serviceTitle || conversation?.orderTitle || "Pedido de serviço",
        status: order.status || conversation?.status || "",
        statusLabel: order.statusLabel || conversation?.statusLabel || "Aguardando resposta",
        budget: order.budget || order.servicePriceLabel || conversation?.budget || "A definir",
        category: order.serviceCategory || order.category || conversation?.category || "Serviço",
        location: order.location || order.serviceRegion || conversation?.location || ""
      }),
      messages: (conversation?.messages || []).map((message) => normalizeLocalMessage(message, conversation))
    };
  };

  const ORDER_STATUS_PRESENTATION = {
    accepted: { label: "Pedido aceito", lastSeen: "Conversa liberada", unlocked: true },
    conversation: { label: "Pedido aceito", lastSeen: "Conversa liberada", unlocked: true },
    quoted: { label: "Proposta enviada", lastSeen: "Proposta enviada", unlocked: true },
    in_progress: { label: "Em andamento", lastSeen: "Atendimento em andamento", unlocked: true },
    completed: { label: "Concluído", lastSeen: "Pedido concluído", unlocked: true },
    cancelled: { label: "Pedido recusado", lastSeen: "Pedido recusado", unlocked: false }
  };

  const isWaitingForAcceptanceCopy = (value) => /aguardando\s+(aceite|resposta)/i.test(String(value || ""));

  const getLocalOrderById = (orderId) => {
    const id = String(orderId || "").trim();
    if (!id) return null;
    const service = window.Doke?.services?.orders;
    if (!service || typeof service.listLocal !== "function") return null;
    try {
      return (service.listLocal({ currentUser: true }) || []).find((order) => String(order?.id || "") === id) || null;
    } catch (error) {
      console.warn("[DokeMessages:reconcileLocalOrderStatus]", error);
      return null;
    }
  };

  const reconcileLocalConversationOrder = (conversation) => {
    const orderId = String(conversation?.orderId || conversation?.order?.id || "").trim();
    const authoritativeOrder = getLocalOrderById(orderId);
    const authoritativeStatus = String(authoritativeOrder?.status || "").trim();
    const presentation = ORDER_STATUS_PRESENTATION[authoritativeStatus];
    if (!authoritativeOrder || !presentation) return { conversation, changed: false };

    const nextOrder = Object.assign({}, conversation.order || {}, authoritativeOrder, {
      status: authoritativeStatus,
      statusLabel: authoritativeOrder.statusLabel || presentation.label
    });
    const nextLocked = !presentation.unlocked;
    const nextLastSeen = authoritativeOrder.statusLabel || presentation.lastSeen;
    const nextLastMessage = isWaitingForAcceptanceCopy(conversation.lastMessage)
      ? presentation.lastSeen
      : conversation.lastMessage;
    const changed = String(conversation.status || conversation.order?.status || "") !== authoritativeStatus
      || String(conversation.statusLabel || conversation.order?.statusLabel || "") !== String(nextOrder.statusLabel || "")
      || conversation.locked !== nextLocked
      || String(conversation.lastSeen || "") !== String(nextLastSeen || "")
      || String(conversation.order?.status || "") !== authoritativeStatus
      || String(conversation.order?.statusLabel || "") !== String(nextOrder.statusLabel || "")
      || String(conversation.lastMessage || "") !== String(nextLastMessage || "");

    if (!changed) return { conversation, changed: false };

    return {
      changed: true,
      conversation: Object.assign({}, conversation, {
        orderId: orderId || authoritativeOrder.id || "",
        serviceId: conversation.serviceId || authoritativeOrder.serviceId || "",
        clientId: conversation.clientId || authoritativeOrder.clientId || "",
        professionalId: conversation.professionalId || authoritativeOrder.professionalId || authoritativeOrder.providerId || "",
        status: authoritativeStatus,
        statusLabel: nextOrder.statusLabel,
        locked: nextLocked,
        lastSeen: nextLastSeen,
        lastMessage: nextLastMessage,
        order: nextOrder
      })
    };
  };

  // Cor da etiqueta de status: a mesma do cartão do pedido dentro da conversa.
  const getListStatusTone = (label) => {
    const normalized = String(label || "").toLowerCase();
    if (normalized.includes("conclu") || normalized.includes("final")) return "done";
    if (normalized.includes("cancel") || normalized.includes("recus") || normalized.includes("contest") || normalized.includes("encerr")) return "stop";
    if (normalized.includes("aguard") || normalized.includes("propost") || normalized.includes("orçament")) return "wait";
    return "info";
  };

  const ORDER_UNLOCKED_STATUSES = new Set(["conversation", "accepted", "responded", "quoted", "in_progress", "completed"]);

  const getOrderStatus = (conversation) => {
    const explicit = String(conversation?.order?.status || conversation?.status || "").trim();
    if (explicit) return explicit;
    const label = String(conversation?.order?.statusLabel || conversation?.statusLabel || "").toLowerCase();
    if (label.includes("aceito") || label.includes("liberad")) return "conversation";
    if (label.includes("recus")) return "cancelled";
    return "pending";
  };
  const isOrderConversationUnlocked = (conversation) => ORDER_UNLOCKED_STATUSES.has(getOrderStatus(conversation));
  const isOrderPendingAcceptance = (conversation) => getOrderStatus(conversation) === "pending";
  const isOrderDeclined = (conversation) => getOrderStatus(conversation) === "cancelled";
  // "Cancelado" no banco também cobre reembolso e desistência: o aviso diz quem encerrou o pedido.
  const getClosedOrderNotice = (conversation) => {
    if (getAdministrativeOutcome(conversation)?.state === "reembolsado") {
      return { title: "Pedido encerrado", text: "O valor foi devolvido ao cliente. A conversa fica aqui para consulta." };
    }
    const reason = conversation.order?.refusalReason ? ` Motivo: ${conversation.order.refusalReason}` : "";
    return {
      dispute_refund: { title: "Pedido encerrado", text: "O valor foi devolvido ao cliente. A conversa fica aqui para consulta." },
      proposal_rejected: { title: "Proposta recusada", text: `O cliente recusou a proposta.${reason}` },
      client_cancelled_before_payment: { title: "Pedido cancelado", text: `O cliente cancelou antes do pagamento.${reason}` },
      professional_cancelled_before_payment: { title: "Pedido cancelado", text: `O profissional cancelou antes do pagamento.${reason}` }
    }[conversation.order?.cancellationType] || { title: "Pedido recusado", text: `Pedido recusado pelo profissional.${reason}` };
  };

  const getMessagePreview = (message, conversation = null) => {
    if (!message) return "";
    // Mensagem própria ainda sem confirmação do servidor não pode parecer entregue na lista.
    if (message.deliveryState === "pending") return "Enviando…";
    if (["recoverable", "conflict", "cancelled"].includes(message.deliveryState)) return "Não enviada";
    if (message.type === "audio") return "Áudio enviado";
    if (message.type === "image") return "Imagem enviada";
    if (message.type === "attachment") return message.attachment?.name || message.attachments?.[0]?.name || "Arquivo enviado";
    // Conclusão e cobrança usam o mesmo cartão da proposta; a lista precisa distinguir.
    if (message[VERIFIED_QUOTE]?.completion) return "Serviço concluído";
    if (message[VERIFIED_QUOTE]?.charge) return `Cobrança ${message.amount || "enviada"}`;
    const financialKind = getFinancialMessageKind(conversation, message);
    if (financialKind === "proposal") return `Proposta ${message.amount || "enviada"}`;
    if (financialKind === "charge") return `Cobrança ${message.amount || "enviada"}`;
    return String(message.text || "");
  };

  const getConversationServiceLabel = (conversation) => [conversation?.order?.title, conversation?.order?.serviceTitle, conversation?.orderTitle]
    .map((value) => String(value || "").trim())
    .find((value) => value && value !== "Pedido de serviço") || "";

  const collectConversationFiles = (messages) => {
    const files = [];
    (messages || []).forEach((message) => {
      if (message.type !== "image" && message.type !== "attachment") return;
      const attached = message.attachments?.length ? message.attachments : [message.attachment].filter(Boolean);
      attached.forEach((file) => files.push({ ...file, name: file.name || "Arquivo", image: message.type === "image" }));
    });
    return files.reverse();
  };

  const resolveThreadScroll = (requested, isSameThread, wasAtEnd) => (
    requested === "end" || !isSameThread || wasAtEnd ? "end" : "preserve");

  const renderLocalConversationItem = (id, conversation) => {
    const serviceLabel = getConversationServiceLabel(conversation);
    const lastMessage = conversation.messages[conversation.messages.length - 1];
    const disputePresentation = getAdministrativeOutcome(conversation) || getConversationDisputePresentation(conversation);
    const isOrderConversation = Boolean(conversation.orderId || conversation.order?.id);
    const statusLabel = disputePresentation ? disputePresentation.label : conversation.order?.statusLabel || "Aguardando resposta";
    return `
      <button class="message-item doke-message-card doke-card doke-selectable-card" type="button" data-message-id="${escapeHtml(id)}" data-domain-card="message" data-local-conversation="true"${disputePresentation ? ` data-message-dispute-state="${escapeHtml(disputePresentation.state)}"` : ""}>
        <span class="message-item__avatar doke-avatar"${profileLinkAttributes(getPeerProfileUrl(conversation), conversation.name)}>${conversation.avatarUrl ? `<img src="${escapeHtml(conversation.avatarUrl)}" alt="" loading="lazy" decoding="async">` : escapeHtml(conversation.avatar || getConversationInitials(conversation.name))}</span>
        <span class="message-item__content">
          <span class="message-item__line"><strong>${escapeHtml(conversation.name)}</strong><span class="message-item__time">${escapeHtml(getConversationActivityLabel(conversation))}</span></span>
          ${serviceLabel ? `<span class="message-item__service">${escapeHtml(serviceLabel)}</span>` : ""}
          ${isOrderConversation ? `<span class="message-item__deal-status doke-badge" data-status-tone="${getListStatusTone(statusLabel)}">${escapeHtml(statusLabel)}</span>` : ""}
          <span class="message-item__preview">${escapeHtml(getMessagePreview(lastMessage, conversation) || "Sem mensagens ainda.")}</span>
          <span class="message-item__status">${escapeHtml(conversation.lastSeen || "Conversa do pedido")}</span>
        </span>
        <span class="message-item__badge doke-badge" ${conversation.unread ? "" : "hidden"}>${escapeHtml(conversation.unread || "")}</span>
      </button>
    `;
  };

  const getConversationActivity = (conversation) => {
    if (!conversation) return 0;
    return (conversation.messages || []).reduce((latest, message) =>
      ((message.deliveryState && message.deliveryState !== "confirmed") || !message.createdAt ? latest : Math.max(latest, Date.parse(message.createdAt) || 0)),
    Math.max(Date.parse(conversation.lastMessageAt) || 0, Date.parse(conversation.createdAt) || 0));
  };
  const getConversationActivityLabel = (conversation) => {
    const activity = getConversationActivity(conversation);
    if (!activity) return "";
    const date = new Date(activity);
    return date.toDateString() === new Date().toDateString()
      ? date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
      : date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  };

  const getConversationLists = (root) => ({
    ordersList: root.querySelector("[data-messages-orders-list]") || root.querySelector(".messages-list"),
    contactsList: root.querySelector("[data-messages-contacts-list]") || root.querySelector(".messages-list")
  });

  const isRenderedList = (list) => {
    if (!list || !list.isConnected) return false;
    const listStyle = window.getComputedStyle?.(list);
    if (listStyle?.display === "none" || listStyle?.visibility === "hidden") return false;
    const block = list.closest(".messages-block");
    const blockStyle = block ? window.getComputedStyle?.(block) : null;
    if (blockStyle?.display === "none" || blockStyle?.visibility === "hidden") return false;
    return true;
  };

  const getConversationTargetList = (root, conversation) => {
    const { ordersList, contactsList } = getConversationLists(root);
    if (conversation?.group === "orders" && isRenderedList(ordersList)) return ordersList;
    return contactsList || ordersList;
  };

  const ensureLocalConversationCard = (root, conversationId, conversation) => {
    if (!root || !conversationId || !conversation) return false;
    const targetList = getConversationTargetList(root, conversation);
    if (!targetList) return false;

    const existingCard = Array.from(root.querySelectorAll(".message-item[data-message-id]")).find((item) => item.dataset.messageId === String(conversationId));
    if (existingCard) {
      if (existingCard.parentElement !== targetList) {
        targetList.prepend(existingCard);
        return true;
      }
      return false;
    }

    targetList.insertAdjacentHTML("afterbegin", renderLocalConversationItem(conversationId, conversation));
    return true;
  };

  const getConversationScopeKey = () => {
    const user = getCurrentUser();
    return user?.id ? `${String(user.id)}:${String(user.role || "guest")}` : "guest";
  };

  const clearHydratedConversationScope = (root) => {
    Object.keys(conversations).forEach((conversationId) => delete conversations[conversationId]);
    root?.querySelectorAll?.('[data-local-conversation="true"]').forEach((card) => card.remove());
  };

  const hydrateLocalConversations = (root, sourceConversations) => {
    const service = window.Doke?.services?.messages;
    const { ordersList } = getConversationLists(root);
    const scopeKey = getConversationScopeKey();
    const scopeChanged = scopeKey !== hydratedConversationScope;

    if (scopeChanged) {
      clearHydratedConversationScope(root);
      hydratedConversationScope = scopeKey;
    }

    if (!ordersList) {
      return { scopeChanged, count: 0, conversationIds: [] };
    }

    const localConversations = sourceConversations || service?.listLocalConversations?.({ currentUser: true }) || [];
    const apiActive = window.Doke?.services?.messages?.getMessagesProviderStatus?.().messagesApiActive === true;
    const currentConversationIds = new Set();
    localConversations.slice().reverse().forEach((conversation) => {
      if (!conversation?.id) return;
      const conversationId = String(conversation.id);
      currentConversationIds.add(conversationId);
      const reconciliation = apiActive ? { conversation, changed: false } : reconcileLocalConversationOrder(conversation);
      const sourceConversation = reconciliation.conversation || conversation;
      if (reconciliation.changed && !conversation.orderLink) {
        const repository = window.Doke?.repositories?.messages;
        repository?.save?.(sourceConversation)?.catch?.((error) => console.warn("[DokeMessages:saveReconciledConversation]", error));
      }
      const mapped = mapLocalConversation(sourceConversation);
      const delivery = window.Doke?.services?.messageDelivery;
      const entries = delivery?.list(conversationId) || [];
      const unresolved = entries.some((entry) => entry.state !== 'confirmed');
      const previous = conversations[conversationId];
      if (unresolved) {
        // The read surface has no command correlation. Hold unknown outgoing rows until ACK, never match by text.
        const knownIds = new Set(entries.flatMap((entry) => entry.knownMessageIds.concat(entry.state === 'confirmed' ? [entry.message.id] : [])));
        previous?.messages.forEach((message) => { if (message.id) knownIds.add(message.id); });
        mapped.messages = mapped.messages.filter((message) => !message.mine || knownIds.has(message.id));
      }
      mapped.messages.forEach((message) => {
        const prior = previous?.messages.find((item) => item.id && item.id === message.id && item.deliveryState === 'confirmed');
        if (prior) Object.assign(message, { deliveryState: 'confirmed', deliveryCommandId: prior.deliveryCommandId });
      });
      const canonicalMessages = mapped.messages.slice();
      reconcileMessageDeliveries(conversationId, mapped);
      delivery?.reconcileRead(conversationId, canonicalMessages);
      const isOrderConversation = Boolean(mapped.orderId || mapped.order?.id || mapped.group === "orders");
      mapped.group = isOrderConversation ? "orders" : "contacts";
      conversations[conversationId] = Object.assign({}, conversations[conversationId] || {}, mapped);
      ensureLocalConversationCard(root, conversationId, conversations[conversationId]);
    });

    Object.keys(conversations).forEach((conversationId) => {
      if (!currentConversationIds.has(conversationId)) delete conversations[conversationId];
    });
    root.querySelectorAll('[data-local-conversation="true"]').forEach((card) => {
      if (!currentConversationIds.has(String(card.dataset.messageId || ""))) card.remove();
    });

    return {
      scopeChanged,
      count: currentConversationIds.size,
      conversationIds: Array.from(currentConversationIds)
    };
  };

  const persistConversationMessage = (conversationId, message) => {
    const delivery = window.Doke?.services?.messageDelivery;
    if (!delivery) throw new Error('O envio está indisponível. Seu texto foi preservado.');
    const operation = delivery.send(conversationId, {
      body: message.text || message.body || "",
      text: message.text || message.body || "",
      type: message.type || "text",
      src: message.src || "",
      attachments: Array.isArray(message.attachments) ? message.attachments : [],
      attachment: message.attachment || null,
      duration: message.duration || "",
      speed: message.speed || "1x",
      amount: message.amount || "",
      installments: message.installments || "",
      senderId: message.senderId || getCurrentUserId(),
      mine: message.mine !== false,
      author: message.author || "Você",
      replyTo: message.replyTo || null
    }, { knownMessageIds: (conversations[conversationId]?.messages || []).map((item) => item.id).filter(Boolean) });
    message.deliveryCommandId = operation.commandId;
    return operation.completion.then((persisted) => {
      Object.assign(message, normalizeLocalMessage(persisted, conversations[conversationId]));
      return persisted;
    });
  };

  const publishConversationNotification = (conversationId, message, kind = 'message') => {
    const conversation = conversations[conversationId] || {};
    const currentUserId = String(getCurrentUserId() || '');
    const recipientAccountKey = String(
      currentUserId && currentUserId === String(conversation.professionalId || '')
        ? (conversation.clientId || '')
        : (conversation.professionalId || conversation.clientId || '')
    ).trim();
    if (!recipientAccountKey || recipientAccountKey === currentUserId) return;
    const isMention = kind === 'mention';
    window.DokeInAppNotifications?.publish({
      type: isMention ? 'direct_message_mention' : 'direct_message',
      category: 'messages',
      recipientAccountKey,
      userId: recipientAccountKey,
      actorId: currentUserId,
      actorName: getCurrentUser()?.name || 'Nova mensagem',
      eventKey: `direct-message:${conversationId}:${Date.now()}`,
      title: isMention ? 'Você foi mencionado' : `Nova mensagem de ${getCurrentUser()?.name || 'um contato'}`,
      body: String(message?.text || (message?.type === 'image' ? 'Imagem' : message?.type === 'audio' ? 'Áudio' : 'Nova mensagem')).slice(0, 140),
      targetUrl: `mensagens.html?conversation=${encodeURIComponent(conversationId)}`,
      actionLabel: 'Abrir conversa',
      conversationId,
      scopeKey: `conversation:${conversationId}`,
      actions: [
        { label: 'Responder', action: 'quick-reply', conversationId },
        { label: 'Abrir', url: `mensagens.html?conversation=${encodeURIComponent(conversationId)}` }
      ]
    });
  };

  const persistConversationState = (conversationId) => {
    const conversation = conversations[conversationId];
    const repository = window.Doke?.repositories?.messages;
    if (!conversation || !repository || typeof repository.save !== "function") return Promise.resolve(null);
    return repository.save(conversation).catch((error) => {
      console.warn("[DokeMessages:saveConversationState]", error);
      return null;
    });
  };

  const syncConversationOrderStatus = (conversation, order) => {
    if (!conversation || !order) return;
    conversation.order = Object.assign({}, conversation.order || {}, order);
    conversation.status = order.status || conversation.status;
    conversation.statusLabel = order.statusLabel || conversation.statusLabel;
    conversation.lastSeen = order.statusLabel || conversation.lastSeen;
  };

  let activeMessagesCleanup = null;

  const clearMessagesRouteState = () => {
    document.body?.classList.remove(
      "messages-thread-is-open",
      "messages-chat-is-focused",
      "chat-room-mobile-open",
      "is-media-lightbox-open",
      "messages-receipt-modal-open",
      "messages-completion-modal-open",
      "orders-detail-open",
      "mobile-home-drawer-open"
    );
    document.documentElement?.classList.remove(
      "messages-thread-is-open",
      "messages-chat-is-focused",
      "chat-room-mobile-open",
      "is-media-lightbox-open"
    );
    document.documentElement?.style.removeProperty("--messages-shell-sidebar-width");
    document.documentElement?.style.removeProperty("--messages-app-inline-size");
    ["overflow", "overflow-x", "overflow-y", "height", "position", "top", "width"].forEach((property) => {
      document.documentElement?.style.removeProperty(property);
      document.body?.style.removeProperty(property);
    });
    document.querySelectorAll("[data-charge-modal][open], [data-image-lightbox][open], [data-message-completion-modal][open]").forEach((dialog) => {
      try { dialog.close(); } catch (error) { dialog.removeAttribute("open"); }
    });
  };

  const showMessagesInitializationError = (root, error, hydration = null) => {
    if (!root) return;
    root.dataset.messagesReady = "error";
    root.dataset.pageHydration = "error";
    root.dataset.viewState = "error";
    root.setAttribute("aria-busy", "false");
    root.querySelectorAll("[data-messages-hydration-skeleton], [data-messages-hydration-ready], [data-messages-empty]").forEach((node) => {
      node.hidden = true;
      node.setAttribute("aria-hidden", "true");
    });
    if (hydration?.isHydrating() && root.isConnected) hydration.error(error, { source: "messages-initialization" });
    const errorNode = root.querySelector("[data-state-error]");
    if (!errorNode) return;
    errorNode.hidden = false;
    errorNode.removeAttribute("aria-hidden");
    errorNode.textContent = error?.message || "Não foi possível iniciar as mensagens.";
    if (!errorNode.querySelector("[data-messages-init-retry]")) {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "doke-btn doke-btn--secondary";
      retry.dataset.messagesInitRetry = "true";
      retry.textContent = "Tentar novamente";
      retry.addEventListener("click", () => {
        window.DokeCleanupMessages?.();
        root.dataset.pageHydration = "hydrating";
        root.dataset.viewState = "loading";
        root.setAttribute("aria-busy", "true");
        errorNode.hidden = true;
        errorNode.setAttribute("aria-hidden", "true");
        root.querySelectorAll("[data-messages-hydration-skeleton]").forEach((node) => {
          node.hidden = false;
          node.setAttribute("aria-hidden", "false");
        });
        Promise.resolve(window.DokeInitMessages?.({ retry: true })).catch((retryError) => {
          showMessagesInitializationError(root, retryError);
        });
      });
      errorNode.append(document.createTextNode(" "), retry);
    }
  };

  const registerMessagesCleanup = (cleanup) => {
    activeMessagesCleanup = cleanup;
  };

  window.DokeCleanupMessages = () => {
    try { activeMessagesCleanup?.(); } catch (error) { console.error("[DokeMessages:cleanup]", error); }
    activeMessagesCleanup = null;
    window.DokeMessagesInitTask = null;
    clearMessagesRouteState();
  };

  document.addEventListener("doke:route-leaving", (event) => {
    if (event.detail?.from === "/mensagens.html") {
      window.DokeCleanupMessages?.(event.detail);
    }
  });
  window.addEventListener("pagehide", clearMessagesRouteState);
  window.addEventListener("beforeunload", clearMessagesRouteState);

  const withMessagesAccessTimeout = (task, timeoutMs = 3500) => new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('A sessão demorou demais para liberar as mensagens.'));
    }, timeoutMs);

    Promise.resolve(task).then((value) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    }, (error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(error);
    });
  });

  const readAuthorizedConversations = (service, fresh) => {
    if (!service?.listConversations) throw new Error('O serviço de mensagens não está disponível.');
    return service.listConversations({ currentUser: true, fresh });
  };

  const initMessagesPage = (options = {}) => {
    const root = document.querySelector("[data-messages-page]");
    if (!root) return Promise.resolve(null);
    if (root.dataset.messagesReady === "true" || root.dataset.messagesReady === "initializing") {
      return window.DokeMessagesInitTask || Promise.resolve(root);
    }

    const opening = window.DokeMessagesOpening?.take(root);
    clearMessagesRouteState();
    root.dataset.messagesReady = "initializing";
    let hydration = null;

    try {
    const drawerController = new AbortController();
    const routeCleanupCallbacks = [() => drawerController.abort(), clearMessagesRouteState];
    const addRouteCleanup = (cleanup) => {
      if (typeof cleanup === "function") routeCleanupCallbacks.push(cleanup);
    };
    registerMessagesCleanup(() => {
      while (routeCleanupCallbacks.length) {
        const cleanup = routeCleanupCallbacks.pop();
        try { cleanup(); } catch (error) { console.error("[DokeMessages:route-cleanup]", error); }
      }
      if (root.isConnected) {
        selectedConversationIds.clear();
        selectedMessageIndexes.clear();
        root.classList.remove("messages-app--thread-open", "is-selection-mode");
        messagesList?.setAttribute("aria-multiselectable", "false");
        delete root.dataset.messagesMode;
        delete root.dataset.messagesReady;
      }
      document.body?.classList.remove(
        "messages-receipt-modal-open",
        "messages-completion-modal-open",
        "orders-detail-open"
      );
    });
    const initMessagesDrawer = window.DokeHomeDrawer?.create?.({ signal: drawerController.signal });
    if (typeof initMessagesDrawer === "function") initMessagesDrawer();

    let items = [];
    const refreshConversationItems = () => {
      items = Array.from(root.querySelectorAll(".message-item[data-message-id]"));
      return items;
    };
    const prepareConversationItems = () => {
      refreshConversationItems().forEach((item) => {
        item.classList.add("doke-selectable-card");
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", selectedConversationIds?.has?.(item.dataset.messageId) ? "true" : "false");
        if (!item.hasAttribute("tabindex")) item.tabIndex = 0;
      });
    };
    refreshConversationItems();
    const messagesList = root.querySelector("[data-chat-sidebar-scroll]") || root.querySelector("[data-messages-contacts-list]") || root.querySelector(".messages-list");
    const searchForms = Array.from(root.querySelectorAll("[data-messages-search-form]"));
    const searchInputs = Array.from(root.querySelectorAll("[data-messages-search-input]"));
    const resetSearchButton = root.querySelector("[data-messages-reset-search]");
    const emptyState = root.querySelector("[data-messages-empty]");
    const directLink = new URLSearchParams(window.location.search);
    const hasDirectLink = ["conversation", "order", "orderId", "pedido"].some((key) => directLink.has(key));
    root.toggleAttribute("data-direct-thread", hasDirectLink);
    hydration = window.DokePageHydration?.create({
      page: 'mensagens',
      root,
      emptySelectors: ['[data-messages-empty]'],
      skeletonSelectors: ['[data-messages-hydration-skeleton]'],
      readySelectors: ['[data-messages-hydration-ready]:not([data-messages-composer])'],
      skeletonMode: options.retry === true || hasDirectLink ? 'always' : 'hard-load',
      readyPolicy: 'internal-immediate',
      preserveReadyDuringHydration: true,
      waitFor: ['dom', 'auth', 'local-conversations'],
      minDuration: 0,
      maxDuration: 8000,
      hasItems: () => Array.from(root.querySelectorAll('.message-item[data-message-id]'))
        .some((item) => !item.hidden && item.dataset.deleted !== 'true')
    }) || null;
    hydration?.start();
    const ordersCount = root.querySelector("[data-messages-orders-count]");
    const contactsCount = root.querySelector("[data-messages-contacts-count]");
    const mobileCount = root.querySelector("[data-messages-mobile-count]");
    const threadBody = root.querySelector("[data-thread-body]");
    const threadEmpty = root.querySelector("[data-messages-thread-empty]");
    const threadAvatar = root.querySelector("[data-thread-avatar]");
    const threadName = root.querySelector("[data-thread-name]");
    const threadLastSeen = root.querySelector("[data-thread-last-seen]");
    const composer = root.querySelector("[data-messages-composer]");
    const composerInput = root.querySelector("[data-messages-composer-input]");
    const backButton = root.querySelector("[data-messages-back]");
    const threadActions = root.querySelector(".messages-thread__actions");
    const chargeButton = root.querySelector("[data-messages-charge]");
    const threadCallToggle = root.querySelector("[data-thread-call-toggle]");
    const threadVideoCallButton = root.querySelector("[data-thread-video-call]");
    const threadMoreToggle = root.querySelector("[data-thread-more-toggle]");
    const chatFocusToggle = root.querySelector("[data-messages-focus-toggle]");
    const chatFocusLabel = root.querySelector("[data-messages-focus-label]");
    const threadCallMenu = root.querySelector("[data-thread-call-menu]");
    const threadMoreMenu = root.querySelector("[data-thread-more-menu]");
    const searchCloseButtons = Array.from(root.querySelectorAll(".orders-header-search__close"));
    const searchToggleButtons = Array.from(document.querySelectorAll("[data-messages-mobile-search-toggle]"));
    const filterToggles = Array.from(document.querySelectorAll("[data-messages-filter-toggle]"));
    const desktopFilterToggle = root.querySelector("[data-messages-desktop-filter-toggle]");
    const filterButtons = Array.from(root.querySelectorAll("[data-messages-filter]"));
    const archiveToggles = Array.from(root.querySelectorAll("[data-messages-archive-toggle]"));
    const clearFilterButtons = Array.from(root.querySelectorAll("[data-messages-clear-filter]"));
    const activeChips = Array.from(root.querySelectorAll("[data-messages-active-chip]"));
    const headerControls = Array.from(root.querySelectorAll("[data-messages-header-controls], .messages-header-controls"));
    const selectToggles = Array.from(document.querySelectorAll("[data-messages-select-toggle]"));
    const desktopSelectToggle = root.querySelector("[data-messages-desktop-select-toggle]");
    const selectModeButtons = Array.from(root.querySelectorAll("[data-messages-select-mode]"));
    const desktopFiltersPanel = root.querySelector("[data-messages-desktop-filters-panel]");
    const desktopSelectPanel = root.querySelector("[data-messages-desktop-select-panel]");
    const imageInput = root.querySelector("[data-messages-image-input]");
    const imageTool = imageInput?.closest(".messages-composer__tool, .doke-chat-composer__tool");
    const sendButton = composer?.querySelector('button[type="submit"]');
    const emojiButton = root.querySelector("[data-messages-emoji]");
    const audioButton = root.querySelector("[data-messages-audio]");
    const usesServerMessages = () => window.Doke?.services?.messages?.getMessagesProviderStatus?.().messagesApiActive === true;
    const replyPreview = root.querySelector("[data-messages-reply-preview]");
    const replyAuthor = root.querySelector("[data-messages-reply-author]");
    const replyText = root.querySelector("[data-messages-reply-text]");
    const selectionBar = root.querySelector("[data-messages-selection]");
    const selectionCount = root.querySelector("[data-messages-selection-count]");
    const selectionClear = root.querySelector("[data-messages-clear-selection]");
    const selectionDelete = root.querySelector("[data-messages-delete-selected]");
    const selectionForward = root.querySelector("[data-messages-forward-selected]");
    const audioDraft = root.querySelector("[data-messages-audio-draft]");
    const audioTime = root.querySelector("[data-messages-audio-time]");
    const audioCancelButton = root.querySelector("[data-messages-audio-cancel]");
    const imageDraft = root.querySelector("[data-messages-image-draft]");
    const imagePreview = root.querySelector("[data-messages-image-preview]");
    const filePreview = root.querySelector("[data-messages-file-preview]");
    const attachmentDraftTitle = root.querySelector("[data-messages-attachment-title]");
    const attachmentDraftMeta = root.querySelector("[data-messages-attachment-meta]");
    const imageCancelButton = root.querySelector("[data-messages-image-cancel]");
    const lightbox = document.querySelector("[data-image-lightbox]");
    const lightboxImage = document.querySelector("[data-image-lightbox-image]");
    const lightboxClose = document.querySelector("[data-image-lightbox-close]");
    const chargeModal = document.querySelector("[data-charge-modal]");
    const chargeForm = document.querySelector("[data-charge-form]");
    const chargeAmountInput = document.querySelector("[data-charge-amount]");
    const chargeInstallments = document.querySelector("[data-charge-installments]");
    const chargeCancelButtons = document.querySelectorAll("[data-charge-cancel]");
    const completionModal = document.querySelector("[data-message-completion-modal]");
    const completionCloseButtons = Array.from(document.querySelectorAll("[data-message-completion-close]"));
    const completionPanels = Array.from(document.querySelectorAll("[data-message-completion-panel]"));
    const completionConfirm = document.querySelector("[data-message-completion-confirm]");
    const completionSubmit = document.querySelector("[data-message-completion-submit]");
    const completionReview = document.querySelector("[data-message-completion-review]");
    const completionError = document.querySelector("[data-message-completion-error]");
    const completionNote = document.querySelector("[data-message-completion-note]");
    const completionIssueButton = document.querySelector("[data-message-completion-issue]");
    const mobileControls = root.querySelector("[data-messages-mobile-controls]") || root.querySelector(".messages-header-controls:not(.messages-header-controls--desktop)");
    const desktopControls = root.querySelector("[data-messages-desktop-controls]");
    const mobileFiltersPanel = root.querySelector("[data-messages-filters-panel]");
    const mobileSelectPanel = root.querySelector("[data-messages-select-panel]");
    const filterToggleButtons = [...filterToggles, desktopFilterToggle].filter(Boolean);
    const selectToggleButtons = [...selectToggles, desktopSelectToggle].filter(Boolean);
    const filterPanels = [mobileFiltersPanel, desktopFiltersPanel].filter(Boolean);
    const conversationSelectPanels = [mobileSelectPanel, desktopSelectPanel].filter(Boolean);
    const filterSummaryRows = Array.from(root.querySelectorAll("[data-messages-filter-summary]"));
    const cardSelectionCountNodes = Array.from(root.querySelectorAll("[data-messages-card-selection-count]"));
    const archiveConversationButtons = Array.from(root.querySelectorAll("[data-messages-archive-conversations]"));
    const clearSelectedButtons = Array.from(root.querySelectorAll("[data-messages-clear-selected]"));

    let selectedMessageIndexes = new Set();
    let selectedConversationIds = new Set();
    let selectedFilterKeys = new Set();
    let filterReturnFocus = null;
    let selectionMode = false;
    // Preferências por usuário (fixar, silenciar, arquivar, não lida, ocultar): serviço conversation-preferences.
    const conversationPreferencesApi = () => window.Doke?.services?.conversationPreferences?.forUser(getCurrentUserId() || "guest") || null;
    const getConversationPrefs = (id) => conversationPreferencesApi()?.get(id) || {};
    const isConversationMuted = (id) => Boolean(window.Doke?.services?.conversationPreferences?.isMutedEntry(getConversationPrefs(id)));
    const updateConversationPrefs = (id, patch) => {
      const next = conversationPreferencesApi()?.update(id, patch) || {};
      syncVisibility();
      refreshConversationCards();
      return next;
    };
    let receiptModal = null;
    let receiptModalReturnFocus = null;

    const formatReceiptCurrency = (value) => {
      if (typeof value === "number" && Number.isFinite(value)) {
        return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      }
      const text = String(value || "").trim();
      if (!text) return "R$ 0,00";
      if (/^R\$/.test(text)) return text;
      const numeric = Number(text.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", "."));
      if (Number.isFinite(numeric)) return numeric.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      return text;
    };

    const formatReceiptDate = (value) => {
      const raw = String(value || "").trim();
      if (!raw) return "";
      const date = new Date(raw);
      if (Number.isNaN(date.getTime())) return raw;
      return date.toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    };

    const getReceiptOrderCode = (order = {}) => {
      const code = order.code || order.orderCode || order.number;
      if (code) return String(code).startsWith("#") ? String(code) : `#${code}`;
      const id = String(order.id || order.orderId || "").trim();
      return id ? `#${id.slice(0, 8).toUpperCase()}` : "";
    };

    const buildMessageReceipt = (conversation, message) => {
      const order = conversation?.order || {};
      const transaction = getWalletTransactionForCharge(conversation, message) || {};
      const refunded = getAdministrativeOutcome(conversation)?.state === "reembolsado";
      const transactionId = transaction.id || message?.walletTransactionId || message?.transactionId || "";
      return {
        status: refunded ? "Valor devolvido ao cliente" : message?.completed || order.status === "completed" ? "Pedido concluído" : "Pagamento confirmado",
        amount: formatReceiptCurrency(message?.paidAmount || message?.amount || transaction.grossAmount || transaction.amount || order.budget),
        service: getConversationServiceLabel(conversation),
        professional: order.professionalName || order.providerName || order.provider || conversation?.professionalName || conversation?.name || "Profissional",
        orderCode: getReceiptOrderCode(order),
        method: message?.paymentMethod || transaction.paymentMethod || "Pagamento pela Kontrat",
        date: formatReceiptDate(transaction.updatedAt || transaction.createdAt || message?.paidAt || order.updatedAt || order.createdAt),
        transactionId,
        source: message?.[VERIFIED_QUOTE] ? "Pagamento de teste: nenhum valor real foi movimentado." : ""
      };
    };

    const createReceiptModal = () => {
      if (receiptModal?.isConnected) return receiptModal;
      receiptModal = document.createElement("div");
      receiptModal.className = "messages-receipt-modal doke-overlay doke-overlay--action";
      receiptModal.dataset.messageReceiptModal = "true";
      receiptModal.hidden = true;
      receiptModal.setAttribute("aria-hidden", "true");
      receiptModal.innerHTML = `
        <span class="messages-receipt-modal__backdrop doke-overlay__backdrop" data-message-receipt-close aria-hidden="true"></span>
        <section class="messages-receipt-modal__card doke-overlay__surface doke-modal-surface doke-modal-surface--compact" role="dialog" aria-modal="true" aria-labelledby="messages-receipt-title" tabindex="-1">
          <div class="messages-receipt-header doke-overlay__header doke-modal-header">
            <div>
              <h2 class="doke-modal-title" id="messages-receipt-title">Comprovante</h2>
            </div>
            <button class="messages-receipt-modal__close doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" aria-label="Fechar comprovante" data-message-receipt-close>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg>
            </button>
          </div>
          <div class="messages-receipt-body doke-overlay__body doke-modal-body">
            <svg class="doke-success-check" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" pathLength="1"></circle><path d="M20 33l8 8 17-18" pathLength="1"></path></svg>
            <dl class="messages-completion-summary" aria-label="Dados do comprovante">
              <div><dt>Status</dt><dd data-receipt-status>Pagamento confirmado</dd></div>
              <div><dt>Valor pago</dt><dd data-receipt-amount>R$ 0,00</dd></div>
              <div><dt>Profissional</dt><dd data-receipt-professional>Profissional</dd></div>
              <div><dt>Serviço</dt><dd data-receipt-service>Pedido de serviço</dd></div>
              <div><dt>Pedido</dt><dd data-receipt-order>#DK</dd></div>
              <div><dt>Forma de pagamento</dt><dd data-receipt-method>Pagamento pela Kontrat</dd></div>
              <div><dt>Data</dt><dd data-receipt-date>Registrado no pedido</dd></div>
              <div><dt>ID da transação</dt><dd data-receipt-transaction></dd></div>
            </dl>
            <p class="doke-modal-description" data-receipt-source hidden></p>
          </div>
          <div class="messages-receipt-actions doke-overlay__actions doke-modal-actions doke-modal-actions--single">
            <button class="messages-receipt-button doke-btn doke-btn--primary" type="button" data-message-receipt-close>Fechar</button>
          </div>
        </section>
      `;
      document.body.appendChild(receiptModal);
      return receiptModal;
    };

    const closeReceiptModal = () => {
      if (!receiptModal) return;
      receiptModal.hidden = true;
      receiptModal.setAttribute("aria-hidden", "true");
      document.body.classList.remove("messages-receipt-modal-open");
      receiptModalReturnFocus?.focus?.({ preventScroll: true });
      receiptModalReturnFocus = null;
    };

    // Dado que não existe não ocupa linha no comprovante.
    const setReceiptText = (selector, value) => {
      receiptModal?.querySelectorAll(selector).forEach((node) => {
        node.textContent = value || "";
        (node.closest("dl > div") || node).hidden = !value;
      });
    };

    const openReceiptModal = (conversation, message, trigger) => {
      createReceiptModal();
      const receipt = buildMessageReceipt(conversation, message);
      receiptModalReturnFocus = trigger || document.activeElement;
      setReceiptText("[data-receipt-status]", receipt.status);
      setReceiptText("[data-receipt-amount]", receipt.amount);
      setReceiptText("[data-receipt-professional]", receipt.professional);
      setReceiptText("[data-receipt-service]", receipt.service);
      setReceiptText("[data-receipt-order]", receipt.orderCode);
      setReceiptText("[data-receipt-method]", receipt.method);
      setReceiptText("[data-receipt-date]", receipt.date);
      setReceiptText("[data-receipt-transaction]", receipt.transactionId);
      setReceiptText("[data-receipt-source]", receipt.source);
      receiptModal.hidden = false;
      receiptModal.setAttribute("aria-hidden", "false");
      document.body.classList.add("messages-receipt-modal-open");
      receiptModal.querySelector(".doke-modal-surface")?.focus?.({ preventScroll: true });
    };

    let pendingCompletion = null;
    let completionOverlay = null;

    messagesList?.setAttribute("role", "listbox");
    messagesList?.setAttribute("aria-multiselectable", "false");

    prepareConversationItems();
    let replyToMessage = null;
    let audioDraftSeconds = 0;
    let audioDraftTimer = null;
    let imageDraftSrc = "";
    let imageDraftFile = null;
    let imageDraftObjectUrl = "";
    let activeThreadMessageIndex = -1;
    const advancedMessageFilter = { query: "", author: "all", period: "all", attachment: "all" };

    const updateComposerDraftState = () => {
      if (!composer) return;
      const hasVisibleDraft = [replyPreview, audioDraft, imageDraft].some((item) => item && !item.hidden);
      composer.classList.toggle("has-composer-draft", hasVisibleDraft);
      syncSendMode();
    };

    // No celular, com o campo vazio, o botão de enviar grava áudio (como nos apps de conversa).
    const syncSendMode = () => {
      if (!composer || !sendButton || !audioButton) return;
      const empty = !String(composerInput?.value || "").trim()
        && ![audioDraft, imageDraft].some((item) => item && !item.hidden);
      const mic = empty && isMobileViewport();
      composer.toggleAttribute("data-mic", mic);
      sendButton.setAttribute("aria-label", mic ? "Gravar áudio" : "Enviar mensagem");
    };


    const filterLabels = {
      all: "Tudo",
      unread: "Não lidas",
      orders: "Pedidos",
      products: "Produtos",
      contacts: "Conversas",
      archived: "Arquivadas"
    };

    const isMobileViewport = () => window.innerWidth <= 760;
    const getActiveFilterKeys = () => Array.from(selectedFilterKeys);
    const getActiveFilterLabels = () => getActiveFilterKeys().map((key) => filterLabels[key]).filter(Boolean);

    const syncComposerPlaceholder = () => {
      if (!composerInput) return;
      composerInput.placeholder = window.innerWidth <= 760 ? "Mensagem" : "Digite sua mensagem...";
    };

    const getVisibleSearchInput = () => {
      return searchInputs.find((input) => input.offsetParent !== null) || searchInputs[0] || null;
    };

    const pageParams = new URLSearchParams(window.location.search);
    const requestedConversationId = pageParams.get("conversation");
    const requestedOrderId = pageParams.get("order") || pageParams.get("orderId") || pageParams.get("pedido");
    const hasRequestedOrder = ["order", "orderId", "pedido"].some((key) => pageParams.has(key));
    const hasDirectThreadRequest = pageParams.has("conversation") || hasRequestedOrder;
    const matchesRequestedOrder = (conversation) => {
      if (!requestedOrderId) return false;
      const link = conversation?.orderLink;
      if (link) return link.logicalId === requestedOrderId || link.canonicalId === requestedOrderId.toLowerCase();
      return String(conversation?.orderId || conversation?.order?.id || "") === requestedOrderId;
    };
    const resolveRequestedConversationId = () => {
      if (requestedConversationId) {
        if (!Object.prototype.hasOwnProperty.call(conversations, requestedConversationId)) return "";
        const conversation = conversations[requestedConversationId];
        return !hasRequestedOrder || (matchesRequestedOrder(conversation) && conversation?.orderLink?.valid !== false)
          ? requestedConversationId : "";
      }
      const matches = Object.keys(conversations).filter((id) => matchesRequestedOrder(conversations[id]));
      if (matches.length !== 1 || conversations[matches[0]].orderLink?.valid === false) return "";
      return matches[0];
    };
    const firstListedConversationId = items.find((item) => item.dataset.messageId && conversations[item.dataset.messageId])?.dataset.messageId || "";
    let activeId = hasDirectThreadRequest ? resolveRequestedConversationId() : firstListedConversationId;

    if (activeId && conversations[activeId]) {
      ensureLocalConversationCard(root, activeId, conversations[activeId]);
      prepareConversationItems();
    }

    const isCompactThreadViewport = () => window.innerWidth <= 1180;
    const isMobileRoomViewport = () => window.innerWidth <= 560;

    const setCompactThreadOpen = (isOpen) => {
      const open = Boolean(isOpen) && isCompactThreadViewport();
      const mobileOpen = open && isMobileRoomViewport();
      root.classList.toggle("messages-app--thread-open", open);
      root.dataset.messagesMode = open ? "thread" : "list";
      document.body.classList.toggle("messages-thread-is-open", open);
      document.documentElement.classList.toggle("messages-thread-is-open", open);
      document.body.classList.toggle("chat-room-mobile-open", mobileOpen);
      document.documentElement.classList.toggle("chat-room-mobile-open", mobileOpen);
      document.documentElement.removeAttribute("data-messages-direct-thread");
    };
    const normalize = (value) => String(value || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    const getLatestChargeMessage = (conversationId) => getActualChargeMessage(conversations[conversationId]);

    const requestDeclineReason = (kind) => {
      if (window.DokeDeclineReasonDialog) return window.DokeDeclineReasonDialog.request({ kind });
      showCopyToast("Não foi possível abrir a justificativa. Recarregue a página e tente novamente.");
      return Promise.resolve(null);
    };

    const startAdjustMessage = () => {
      if (!composerInput || composerInput.disabled) return;
      if (!composerInput.value.trim()) composerInput.value = "Gostaria de pedir um ajuste no serviço: ";
      composerInput.dispatchEvent(new Event("input", { bubbles: true }));
      composerInput.focus();
    };

    const requestIssueReport = (conversation, message, trigger, signal) => {
      const orderTitle = conversation?.order?.title || conversation?.order?.serviceTitle || conversation?.orderTitle || "";
      if (window.DokeIssueReportDialog && typeof window.DokeIssueReportDialog.request === "function") {
        return window.DokeIssueReportDialog.request({
          trigger,
          orderTitle,
          title: "Pedir ajuda à Kontrat",
          text: "Conte o que aconteceu. O repasse ficará pausado enquanto o pedido é analisado.",
          submitLabel: "Pedir ajuda",
          beforeCompletion: true,
          paths: { talk: () => composerInput?.focus(), adjust: startAdjustMessage },
          signal,
          onSubmit: (report) => submitIssueReport(conversation, message, report)
        });
      }
      showCopyToast("Não foi possível abrir o relato. Recarregue a página e tente novamente.");
      return Promise.resolve(null);
    };

    const submitIssueReport = (conversation, message, report) => {
      const wallet = window.Doke?.services?.wallet;
      if (!wallet || typeof wallet.openDispute !== "function") return Promise.reject(new Error("Contestação indisponível."));
      const orderId = conversation?.order?.id || conversation?.orderId || pageParams.get("order") || "";
      if (!orderId) return Promise.reject(new Error("Pedido não identificado."));
      return wallet.openDispute({
        orderId,
        transactionId: message?.walletTransactionId || message?.transactionId || "",
        messageId: message?.id || conversation?.messageId || "",
        conversationId: conversation?.id || activeId || "",
        professionalId: conversation?.professionalId || conversation?.order?.professionalId || "",
        clientId: getCurrentUserId() || conversation?.clientId || conversation?.order?.clientId || "",
        reason: report.reason,
        reasonCode: report.reasonCode,
        openedBy: "client"
      });
    };

    let activeOrderDetail = null;
    let orderDetailOverlay = null;

    const orderDetailIcons = {
      close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg>',
      chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.5h16v10H8.2L4 20V6.5Z"></path><path d="M8 10h8"></path><path d="M8 13h5"></path></svg>',
    };

    const createMessagesOrderDetailLayer = () => {
      let layer = document.querySelector("[data-messages-order-detail-layer]");
      if (layer) return layer;

      layer = document.createElement("dialog");
      layer.className = "doke-system-dialog";
      layer.addEventListener("cancel", (event) => {
        event.preventDefault();
        closeMessagesOrderDetail();
      }, { signal: drawerController.signal });
      let pressedBackdrop = false;
      layer.addEventListener("pointerdown", (event) => {
        pressedBackdrop = event.target === layer;
      }, { signal: drawerController.signal });
      layer.addEventListener("click", (event) => {
        if (event.target.closest("[data-messages-order-detail-close]") || (pressedBackdrop && event.target === layer)) {
          closeMessagesOrderDetail();
        }
        pressedBackdrop = false;
      }, { signal: drawerController.signal });
      layer.dataset.messagesOrderDetailLayer = "true";
      layer.setAttribute("aria-labelledby", "messages-order-detail-title");
      layer.setAttribute("aria-describedby", "messages-order-detail-description");
      layer.innerHTML = `
        <section class="doke-system-dialog__surface doke-system-dialog__surface--wide doke-system-dialog__surface--scrollable">
          <header class="doke-system-dialog__header">
            <div>
              <h2 class="doke-system-dialog__title" id="messages-order-detail-title" tabindex="-1" data-detail-title></h2>
              <p class="doke-system-dialog__message" id="messages-order-detail-description" data-detail-subtitle hidden></p>
            </div>
            <button class="doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-messages-order-detail-close aria-label="Fechar detalhes do pedido">${orderDetailIcons.close}</button>
          </header>
          <div class="doke-system-dialog__body" role="region" aria-label="Informações do pedido" tabindex="0">
            <section class="orders-detail-section orders-detail-glance">
              <p class="orders-detail-glance__value" data-detail-budget></p>
              <p class="orders-detail-glance__status" data-detail-action>
                <strong data-detail-action-title></strong>
              </p>
              <ol class="orders-detail-path" data-detail-timeline aria-label="Etapas do pedido"></ol>
            </section>

            <section class="orders-detail-section" data-detail-overview>
              <div class="orders-detail-peer">
                <span class="orders-detail-peer__avatar doke-avatar" data-detail-peer-avatar aria-hidden="true"></span>
                <span><strong data-detail-company></strong><small data-detail-peer-label></small></span>
              </div>
              <dl class="orders-detail-list">
                <div class="orders-detail-row"><dt>Local</dt><dd data-detail-address></dd></div>
                <div class="orders-detail-row" data-detail-schedule-row hidden><dt data-detail-schedule-label>Agenda do serviço</dt><dd data-detail-schedule></dd></div>
                <div class="orders-detail-row"><dt>Prazo</dt><dd data-detail-deadline></dd></div>
                <div class="orders-detail-row"><dt>O que fazer</dt><dd data-detail-scope></dd></div>
                <div class="orders-detail-row"><dt>Pagamento</dt><dd data-detail-payment></dd></div>
                <div class="orders-detail-row"><dt>Materiais</dt><dd data-detail-materials></dd></div>
              </dl>
            </section>

            <section class="orders-detail-section" data-detail-dispute-section hidden></section>

            <section class="orders-detail-section" data-detail-attachments-section>
              <span class="orders-detail-section__eyebrow">Anexos enviados</span>
              <div class="orders-detail-attachments" data-detail-attachments></div>
            </section>
          </div>
          <footer class="doke-system-dialog__actions">
            <button class="doke-btn doke-btn--primary doke-btn--pill" type="button" data-messages-order-detail-close>
              ${orderDetailIcons.chat}<span>Voltar para conversa</span>
            </button>
          </footer>
        </section>
      `;

      document.body.appendChild(layer);
      return layer;
    };

    const getConversationChargeMessage = (conversation) => getActualChargeMessage(conversation);

    // As mesmas etapas de Pedidos. Fora do caminho (em análise ou encerrado), mostra o desfecho.
    const getMessagesOrderTimeline = (conversation) => {
      const status = getOrderStatus(conversation);
      const outcome = getAdministrativeOutcome(conversation);
      const contested = status === "disputed" || isDisputePresentationActive(getConversationDisputePresentation(conversation));
      let labels = ["Pedido", "Proposta", "Pago", "Feito", "Aprovado"];
      let current = status === "completed" ? 4
        : status === "in_progress" ? (getCompletionNotice(conversation) ? 3 : 2)
          : status === "quoted" ? 1 : 0;
      if (outcome || contested) {
        labels = ["Pedido", "Pago", "Problema relatado", ...(outcome ? [outcome.state === "reembolsado" ? "Dinheiro devolvido" : "Pagamento liberado"] : [])];
        current = labels.length - 1;
      } else if (status === "cancelled") {
        labels = ["Pedido", getClosedOrderNotice(conversation).title];
        current = 1;
      }
      return labels.map((label, index) => ({ label, done: index < current, current: index === current }));
    };

    const getCanonicalSchedulePresentation = (order) => {
      const presenter = window.Doke?.patterns?.orderSchedulePresentation;
      if (presenter?.getPresentation) return presenter.getPresentation(order || {});
      const source = Array.isArray(order?.serviceAvailabilitySchedule)
        ? order.serviceAvailabilitySchedule
        : Array.isArray(order?.serviceSnapshot?.availabilitySchedule)
          ? order.serviceSnapshot.availabilitySchedule
          : [];
      const availability = source.map((item) => {
        const day = item?.label || item?.dayLabel || item?.day || "Dia";
        const time = [item?.start, item?.end].filter(Boolean).join("–") || item?.time || "A combinar";
        return `${day} ${time}`.trim();
      }).filter(Boolean).join(" • ") || "Agenda a combinar";
      return {
        authority: "none",
        title: "Disponibilidade do profissional",
        value: availability,
        label: `Disponibilidade do anúncio: ${availability}`,
        detail: "Nenhum agendamento foi confirmado para este pedido.",
        readOnly: true
      };
    };

    const getOrderScheduleItems = (order) => {
      const presentation = getCanonicalSchedulePresentation(order);
      if (!presentation?.value) return [];
      return [{
        day: presentation.title || "Agenda do pedido",
        time: presentation.value
      }];
    };

    const getOrderAttachmentItems = (order) => (Array.isArray(order?.attachments) ? order.attachments : [])
      .filter(Boolean)
      .map((attachment, index) => ({
        name: attachment?.name || attachment?.filename || `Anexo ${index + 1}`,
        type: attachment?.type || attachment?.mimeType || "",
        size: Number(attachment?.size) || 0,
        url: attachment?.url || attachment?.dataUrl || attachment?.preview || "",
        downloadUrl: attachment?.downloadUrl || attachment?.url || attachment?.dataUrl || attachment?.preview || "",
        previewable: Boolean(attachment?.previewable || attachment?.url || attachment?.dataUrl || attachment?.preview)
      }));

    const formatAttachmentSize = (size) => {
      const value = Number(size) || 0;
      if (!value) return "Arquivo anexado";
      if (value < 1024) return `${value} B`;
      if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
      return `${(value / (1024 * 1024)).toFixed(1).replace(".0", "")} MB`;
    };


    const getPrimaryMessageAttachment = (message) => message?.attachment || message?.attachments?.[0] || null;

    const renderMessageImageAttachment = (message) => {
      const attachment = getPrimaryMessageAttachment(message);
      const src = attachment?.url || message?.src || "";
      const downloadUrl = attachment?.downloadUrl || src;
      if (!src) {
        return `<div class="message-bubble__attachment message-bubble__attachment--unavailable"><strong>${escapeHtml(attachment?.name || "Imagem")}</strong><span>Prévia indisponível</span></div>`;
      }
      return `
        <div class="message-bubble__image">
          <img src="${escapeHtml(src)}" alt="${escapeHtml(attachment?.name || "Imagem enviada na conversa")}" loading="lazy" decoding="async">
        </div>
        ${downloadUrl ? `<a class="message-bubble__attachment-download" href="${escapeHtml(downloadUrl)}" target="_blank" rel="noopener" download="${escapeHtml(attachment?.name || "imagem")}">Baixar imagem</a>` : ""}
      `;
    };

    const renderMessageFileAttachment = (message) => {
      const attachment = getPrimaryMessageAttachment(message);
      if (!attachment) return `<p>${escapeHtml(message?.text || "Arquivo enviado")}</p>`;
      const downloadUrl = attachment.downloadUrl || attachment.url || "";
      const fileType = attachment.type === "application/pdf" ? "PDF" : "Arquivo";
      return `
        <div class="message-bubble__attachment">
          <span class="message-bubble__attachment-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M7 3.5h7l4 4v13H7z"></path><path d="M14 3.5v4h4"></path><path d="M9.5 13h5"></path><path d="M9.5 16h5"></path></svg>
          </span>
          <span class="message-bubble__attachment-copy">
            <strong>${escapeHtml(attachment.name || "Arquivo enviado")}</strong>
            <span>${escapeHtml(`${fileType} • ${formatAttachmentSize(attachment.size)}`)}</span>
          </span>
          ${downloadUrl ? `<a class="message-bubble__attachment-action doke-btn doke-btn--ghost doke-btn--sm" href="${escapeHtml(downloadUrl)}" target="_blank" rel="noopener" download="${escapeHtml(attachment.name || "anexo")}">Baixar</a>` : `<span class="message-bubble__attachment-status">Indisponível</span>`}
        </div>
      `;
    };

    const getMessagesOrderDetails = (conversation) => {
      const order = conversation?.order || {};
      const professionalView = isProfessionalConversationView(conversation);
      const peerLabel = professionalView ? "Cliente" : "Profissional";
      const peerName = professionalView
        ? order.clientName || conversation?.name || "Cliente"
        : order.professionalName || conversation?.name || "Profissional";
      const title = order.title || "Pedido de serviço";
      const location = order.location || "A combinar";
      const budget = order.budget || "A definir";
      const charge = getConversationChargeMessage(conversation);
      const status = getOrderStatus(conversation);

      const statusMap = {
        pending: {
          statusLabel: order.statusLabel || "Aguardando resposta",
          smartBadge: professionalView ? "Ação pendente" : "Aguardando retorno",
          riskLabel: "Médio",
          riskTone: "risk",
          actionTitle: professionalView ? "Responder pedido" : "Aguardando aceite",
          actionNote: professionalView
            ? "Revise o escopo e aceite ou recuse este pedido para liberar o próximo passo."
            : "O profissional ainda precisa responder ao pedido antes de enviar proposta.",
        },
        accepted: {
          statusLabel: order.statusLabel || "Pedido aceito",
          smartBadge: "Conversa liberada",
          riskLabel: "Baixo",
          riskTone: "info",
          actionTitle: professionalView ? "Enviar proposta" : "Acompanhar proposta",
          actionNote: professionalView
            ? "Use a conversa para enviar a proposta e formalizar o próximo passo do atendimento."
            : "A proposta do profissional deve chegar por esta conversa antes do pagamento.",
        },
        conversation: {
          statusLabel: order.statusLabel || "Pedido aceito",
          smartBadge: "Conversa liberada",
          riskLabel: "Baixo",
          riskTone: "info",
          actionTitle: professionalView ? "Enviar proposta" : "Acompanhar proposta",
          actionNote: professionalView
            ? "Use a conversa para enviar a proposta e formalizar o próximo passo do atendimento."
            : "A proposta do profissional deve chegar por esta conversa antes do pagamento.",
        },
        responded: {
          statusLabel: order.statusLabel || "Respondido",
          smartBadge: "Negociação ativa",
          riskLabel: "Baixo",
          riskTone: "info",
          actionTitle: professionalView ? "Enviar proposta" : "Acompanhar resposta",
          actionNote: professionalView
            ? "Formalize a proposta para registrar valor, prazo e condições antes da decisão do cliente."
            : "Acompanhe a negociação e confirme os detalhes antes do pagamento.",
        },
        quoted: {
          statusLabel: order.statusLabel || "Proposta enviada",
          smartBadge: "Aguardando decisão",
          riskLabel: "Médio",
          riskTone: "risk",
          actionTitle: professionalView ? "Acompanhar proposta" : "Decidir proposta",
          actionNote: professionalView
            ? "Aguarde a decisão do cliente e mantenha a conversa pronta para iniciar o atendimento."
            : "Revise valores, prazo e escopo antes de aprovar ou recusar.",
        },
        in_progress: {
          statusLabel: order.statusLabel || "Em andamento",
          smartBadge: charge?.paid ? "Pagamento confirmado" : charge ? "Cobrança enviada" : "Proposta aprovada",
          riskLabel: "Baixo",
          riskTone: "success",
          actionTitle: professionalView ? "Atualizar atendimento" : "Acompanhar atendimento",
          actionNote: professionalView
            ? "Mantenha o cliente atualizado na conversa enquanto executa o serviço."
            : "Use a conversa para acompanhar o andamento e receber atualizações do profissional.",
        },
        completed: {
          statusLabel: order.statusLabel || "Concluído",
          smartBadge: "Serviço concluído",
          riskLabel: "Baixo",
          riskTone: "success",
          actionTitle: professionalView ? "Solicitar avaliação" : "Avaliar profissional",
          actionNote: professionalView
            ? "Feche o ciclo pedindo avaliação e registrando a conclusão do atendimento."
            : "Registre sua avaliação para concluir a experiência após o serviço.",
        },
        cancelled: {
          statusLabel: order.statusLabel || "Pedido recusado",
          smartBadge: "Fluxo encerrado",
          riskLabel: "Baixo",
          riskTone: "info",
          actionTitle: getClosedOrderNotice(conversation).title,
          actionNote: getClosedOrderNotice(conversation).text,
        },
        disputed: {
          statusLabel: "Em análise",
          smartBadge: "Pagamento protegido",
          riskLabel: "Médio",
          riskTone: "info",
          actionTitle: "Kontrat analisando",
          actionNote: "O pagamento fica protegido até a decisão.",
        }
      };

      const config = statusMap[status] || statusMap.pending;

      return {
        title,
        subtitle: location ? `${peerName} • ${location}` : peerName,
        peerLabel,
        peerName,
        status,
        statusLabel: config.statusLabel,
        smartBadge: config.smartBadge,
        riskLabel: config.riskLabel,
        riskTone: config.riskTone,
        address: location,
        requestType: order.requestType || "Solicitação de orçamento",
        scope: order.scope || order.details || order.description || "",
        budget,
        payment: order.payment || (charge?.amount ? `${charge.amount}${charge.installments ? ` · ${charge.installments}` : ""}` : "A combinar na proposta"),
        deadline: [order.desiredDate || order.daté || "", order.shift || ""].filter(Boolean).join(" • ") || order.timeline || order.deadline || (status === "in_progress" ? "Atendimento em andamento" : "A combinar"),
        materials: order.materials || order.serviceIncludedItems || order.serviceSnapshot?.includedItems || "A confirmar com o profissional",
        scheduleItems: getOrderScheduleItems(order),
        scheduleAuthority: getCanonicalSchedulePresentation(order).authority,
        attachments: getOrderAttachmentItems(order),
        actionTitle: config.actionTitle,
        actionNote: config.actionNote
      };
    };

    const setOrderDetailText = (layer, selector, value, fallback = "—") => {
      const node = layer.querySelector(selector);
      if (node) node.textContent = String(value || "").trim() || fallback;
    };

    const ORDER_FILE_ICON = '<span class="orders-detail-attachment__icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/></svg></span>';

    // A coluna dos anexos existe desde a abertura: a janela não muda de tamanho quando as fotos chegam.
    const renderOrderDetailAttachments = (layer, attachments, emptyText = "Nenhum anexo enviado.") => {
      const target = layer.querySelector("[data-detail-attachments]");
      if (!target) return;
      if (!attachments.length) {
        target.innerHTML = `<p class="orders-detail-attachments__placeholder">${escapeHtml(emptyText)}</p>`;
        return;
      }
      target.innerHTML = attachments.map((attachment) => {
        const name = escapeHtml(attachment.name || "Imagem anexada");
        const url = String(attachment.url || "").trim();
        if (/^https:\/\//.test(url)) {
          const image = /^image\//.test(attachment.type || "");
          const preview = image ? `<img src="${escapeHtml(url)}" alt="${name}" loading="lazy">` : ORDER_FILE_ICON;
          return `<a class="orders-detail-attachment orders-detail-attachment--${image ? "image" : "file"}" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"${image ? ` data-media-lightbox data-media-src="${escapeHtml(url)}" data-media-alt="${name}"` : ""}>${preview}<span>${name}</span></a>`;
        }
        return `<article class="orders-detail-attachment orders-detail-attachment--file">${ORDER_FILE_ICON}<span><strong>${name}</strong></span></article>`;
      }).join("");
    };

    // No servidor a lista não fica no pedido: vem da pasta privada dele.
    const loadOrderDetailAttachments = (layer, orderId, attachments) => {
      const target = layer.querySelector("[data-detail-attachments]");
      if (!target) return;
      target.dataset.orderId = String(orderId || "");
      const repository = window.Doke?.repositories?.attachments;
      const loading = !attachments.length && Boolean(orderId) && Boolean(repository?.listOrderFiles);
      renderOrderDetailAttachments(layer, attachments, loading ? "Carregando anexos…" : undefined);
      if (!loading) return;
      const current = () => layer.isConnected && target.dataset.orderId === String(orderId);
      repository.listOrderFiles(orderId).then((files) => {
        if (current()) renderOrderDetailAttachments(layer, files);
      }).catch(() => {
        if (current()) target.innerHTML = '<p class="orders-detail-attachment__status">Não foi possível carregar os anexos. Feche e abra o pedido de novo.</p>';
      });
    };

    const renderMessagesOrderDetail = (layer, details, conversation) => {
      setOrderDetailText(layer, "[data-detail-title]", details.title);
      setOrderDetailText(layer, "[data-detail-action-title]", details.actionTitle);
      setOrderDetailText(layer, "[data-detail-peer-label]", details.peerLabel);
      setOrderDetailText(layer, "[data-detail-company]", details.peerName);
      setOrderDetailText(layer, "[data-detail-address]", details.address);
      setOrderDetailText(layer, "[data-detail-scope]", details.scope);
      setOrderDetailText(layer, "[data-detail-budget]", details.budget);
      setOrderDetailText(layer, "[data-detail-payment]", details.payment);
      setOrderDetailText(layer, "[data-detail-deadline]", details.deadline);
      setOrderDetailText(layer, "[data-detail-materials]", details.materials);

      const avatar = layer.querySelector("[data-detail-peer-avatar]");
      if (avatar) {
        avatar.innerHTML = conversation?.avatarUrl
          ? `<img src="${escapeHtml(conversation.avatarUrl)}" alt="" loading="lazy" decoding="async">`
          : escapeHtml(String(details.peerName || "K").replace("@", "").slice(0, 2).toUpperCase());
      }

      const scheduleRow = layer.querySelector("[data-detail-schedule-row]");
      const schedule = (details.scheduleItems || [])[0];
      if (scheduleRow) {
        scheduleRow.hidden = !schedule;
        scheduleRow.dataset.scheduleAuthority = details.scheduleAuthority || "none";
      }
      setOrderDetailText(layer, "[data-detail-schedule-label]", schedule?.day, "Agenda do serviço");
      setOrderDetailText(layer, "[data-detail-schedule]", schedule?.time);

      // Campo sem informação não ocupa linha.
      layer.querySelectorAll(".orders-detail-row dd").forEach((value) => {
        const empty = /^(—|a definir.*|(agenda |pagamento )?a combinar.*|a confirmar com.*|endereço a confirmar|não informad.*)$/i.test(value.textContent.trim());
        const row = value.parentElement;
        if (empty) row.hidden = true;
        else if (!row.hasAttribute("data-detail-schedule-row")) row.hidden = false;
      });

      const action = layer.querySelector("[data-detail-action]");
      if (action) {
        action.dataset.risk = details.riskTone === "risk" ? "high" : "low";
        action.dataset.status = details.status;
      }

      // Caminho do pedido: as quatro etapas, como em Pedidos.
      const path = layer.querySelector("[data-detail-timeline]");
      if (path) {
        const steps = getMessagesOrderTimeline(conversation);
        path.innerHTML = steps.map((step) => `<li data-step="${step.current ? "current" : step.done ? "done" : "next"}"${step.current ? ' aria-current="step"' : ""}>${escapeHtml(step.label)}</li>`).join("");
      }

      const dispute = layer.querySelector("[data-detail-dispute-section]");
      if (dispute) {
        const html = renderDisputeTimelineEvent(conversation);
        dispute.hidden = !html;
        dispute.innerHTML = html;
      }

      loadOrderDetailAttachments(layer, conversation?.order?.id || conversation?.orderId, details.attachments || []);
    };

    const openMessagesOrderDetail = (trigger) => {
      const conversation = conversations[activeId];
      if (!conversation?.order?.id && !conversation?.orderId) return;
      const layer = createMessagesOrderDetailLayer();
      if (layer.open) return;
      const title = layer.querySelector("[data-detail-title]");
      activeOrderDetail = { trigger, conversationId: activeId };
      renderMessagesOrderDetail(layer, getMessagesOrderDetails(conversation), conversation);
      layer.removeAttribute("aria-hidden");
      document.body.classList.add("orders-detail-open");
      layer.showModal();
      const overlay = window.Doke?.overlayExperience;
      orderDetailOverlay = overlay?.open({
        id: "messages-order-detail",
        root: layer,
        surface: layer.querySelector(".doke-system-dialog__surface"),
        trigger,
        initialFocus: title,
        onRequestClose: ({ reason }) => closeMessagesOrderDetail({
          restoreFocus: reason !== overlay.closeReasons.ROUTE_CHANGE
        })
      });
      title?.focus({ preventScroll: true });
    };

    const closeMessagesOrderDetail = ({ restoreFocus = true } = {}) => {
      const layer = document.querySelector("[data-messages-order-detail-layer]");
      if (!layer?.open) return;
      const opened = activeOrderDetail;
      activeOrderDetail = null;
      layer.close();
      orderDetailOverlay?.close({ restoreFocus: false });
      orderDetailOverlay = null;
      document.body.classList.remove("orders-detail-open");
      if (!restoreFocus || opened?.conversationId !== activeId) return;
      const isVisible = (node) => node?.isConnected && !node.disabled && node.getClientRects().length > 0;
      const inlineAction = threadBody?.querySelector("[data-messages-order-context] [data-messages-open-order-detail]");
      const target = [opened.trigger, inlineAction, threadContact].find(isVisible);
      target?.focus({ preventScroll: true });
    };

    const renderDisputeTimelineEvent = (conversation) => {
      const presentation = getConversationDisputePresentation(conversation);
      if (!presentation) return "";
      const reasonLabel = getDisputeReasonLabel(presentation.dispute);
      const responseText = getDisputeResponseText(presentation.dispute);
      const statusCopy = isDisputePresentationActive(presentation)
        ? "O pagamento fica protegido até a decisão."
        : presentation.text;
      return `
        <section class="messages-dispute-timeline-event" data-messages-dispute-event data-messages-dispute-state="${escapeHtml(presentation.state)}" aria-label="Evento de contestação do pedido">
          <div class="messages-dispute-timeline-event__icon" aria-hidden="true">!</div>
          <div class="messages-dispute-timeline-event__content">
            <strong>${escapeHtml(presentation.title || "Pedido contestado")}</strong>
            <p>${escapeHtml(statusCopy)}</p>
            <span>Motivo: ${escapeHtml(reasonLabel)}</span>
          </div>
        </section>
        ${responseText ? `
        <section class="messages-dispute-timeline-event messages-dispute-timeline-event--response" data-messages-dispute-response-event aria-label="Resposta do profissional à contestação">
          <div class="messages-dispute-timeline-event__icon" aria-hidden="true">✓</div>
          <div class="messages-dispute-timeline-event__content">
            <strong>Resposta do profissional enviada</strong>
            <p>${escapeHtml(responseText)}</p>
            <span>Acompanhe a resolução por esta conversa.</span>
          </div>
        </section>` : ""}
      `;
    };

    const formatOrderSchedule = (schedule) => {
      const entries = Array.isArray(schedule) ? schedule : [];
      return entries
        .filter((entry) => entry && (entry.label || entry.day) && entry.start && entry.end)
        .slice(0, 3)
        .map((entry) => `${entry.label || entry.day} ${entry.start}–${entry.end}`)
        .join(" • ");
    };

    const splitOrderItems = (value) => String(value || "")
      .split(/[\n,;]+/)
      .map((item) => item.trim())
      .filter(Boolean);

    const getOrderAttachmentCount = (order) => Array.isArray(order?.attachments) ? order.attachments.length : 0;

    const getOrderImage = (order) => {
      const images = Array.isArray(order?.serviceImages) ? order.serviceImages : [];
      return order?.serviceImage || order?.serviceSnapshot?.image || images[0] || "";
    };

    // A tela redesenha a conversa a cada atualização; o cartão aberto continua aberto.
    const openOrderDetails = new Set();
    root.addEventListener('toggle', (event) => {
      if (!event.target.matches?.('[data-messages-order-details]')) return;
      if (event.target.open) openOrderDetails.add(activeId);
      else openOrderDetails.delete(activeId);
    }, true);

    // Cor do status, como no laboratório: laranja espera, verde concluído, vermelho contestação ou encerrado.
    const getStatusTone = (status, dispute) => {
      if (dispute) return isDisputePresentationActive(dispute) ? 'stop' : 'done';
      if (status === 'completed') return 'done';
      if (status === 'cancelled' || status === 'disputed') return 'stop';
      return status === 'pending' || status === 'quoted' ? 'wait' : 'info';
    };

    // Conversas de item (produto ou aluguel): id -> nome do item e situação.
    let itemConversations = new Map();
    let itemRead = null;
    const checkedConversations = new Set();
    // Produto e aluguel mostram o mesmo cartão e ficam no mesmo filtro.
    const itemSources = () => [window.KontratProductOrders, window.KontratRentalBox].filter(Boolean);
    const syncProductConversations = () => {
      const api = window.DokeSupabase?.getClient();
      if (!api || !window.KontratProductOrders) return Promise.resolve();
      const scope = getConversationScopeKey();
      if (itemRead?.scope === scope) return itemRead.promise;
      const request = { scope };
      itemRead = request;
      request.promise = Promise.all(itemSources().map((source) => source.conversations(api))).then((found) => {
        if (itemRead !== request || !accountAuthorized || !root.isConnected || scope !== getConversationScopeKey()) return;
        const next = new Map(found.flat().map((entry) => [entry.id, entry]));
        const same = next.size === itemConversations.size
          && [...next].every(([id, entry]) => itemConversations.get(id)?.status === entry.status);
        if (same) return;
        itemConversations = next;
        next.forEach((_entry, id) => checkedConversations.add(id));
        if (root.dataset.messagesReady === 'true') syncVisibility();
      }).catch((error) => console.warn("[DokeMessages:productConversations]", error)).finally(() => {
        if (itemRead === request) itemRead = null;
      });
      return request.promise;
    };

    // Na lista, a conversa de um item diz qual é e como está, como a de um serviço.
    const labelItemConversation = (item) => {
      const entry = itemConversations.get(item.dataset.messageId);
      const preview = item.querySelector(".message-item__preview");
      if (!entry || !preview) return;
      const ensure = (className) => item.querySelector("." + className) || preview.parentElement.insertBefore(
        Object.assign(document.createElement("span"), { className: className === "message-item__deal-status" ? className + " doke-badge" : className }), preview);
      ensure("message-item__service").textContent = entry.name;
      const status = ensure("message-item__deal-status");
      status.textContent = entry.status;
      status.dataset.statusTone = getListStatusTone(entry.status);
    };

    // Conversa de um pedido de produto ou de aluguel: o cartão mostra o item. null = carregando ou não é de item.
    const productOrders = new Map();
    // Enquanto se procura o item, a conversa não se declara vazia.
    const productOrderSearches = new Set();
    const getProductOrder = (id) => {
      if (productOrders.has(id)) return productOrders.get(id);
      const api = window.DokeSupabase?.getClient();
      if (!api || !window.KontratProductOrders) return null;
      productOrders.set(id, null);
      productOrderSearches.add(id);
      const find = async () => {
        for (const source of itemSources()) {
          const found = await source.forConversation(api, id);
          if (found) return found;
        }
        return null;
      };
      find().then((found) => {
        productOrders.set(id, found);
        productOrderSearches.delete(id);
        if (activeId === id) renderThread(id, { scrollTo: "preserve" });
      }).catch((error) => { productOrderSearches.delete(id); productOrders.delete(id); console.warn("[DokeMessages:productOrder]", error); });
      return null;
    };

    const renderProductOrderContext = (product) => `
      <section class="messages-order-card messages-order-card--inline doke-card doke-order-card" data-domain-card="order" data-messages-product-context aria-label="Item desta conversa">
        <details class="messages-order-card__details" data-messages-order-details open>
          <summary class="messages-order-card__head doke-order-card__meta">
            <span class="messages-order-card__summary">
              <span class="messages-order-card__summary-title doke-order-card__title">${escapeHtml(product.name)}</span>
              <strong class="doke-badge doke-order-card__status">${escapeHtml(product.status)}</strong>
            </span>
            <span class="messages-order-card__more">Ver pedido</span>
          </summary>
          <div class="messages-order-card__body doke-order-card__body">
            ${product.cover ? `<div class="messages-order-card__media"><img src="${escapeHtml(product.cover)}" alt="" loading="lazy" decoding="async"></div>` : ``}
            <dl class="messages-order-card__facts">
              ${product.facts.map(([label, value, wide]) => `<div${wide ? ' class="messages-order-card__fact-wide"' : ''}><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(String(value))}</dd></div>`).join('')}
            </dl>
            <div class="messages-order-card__actions doke-order-card__actions" data-messages-product-actions>
              <a class="messages-order-card__button doke-btn doke-btn--ghost" href="${escapeHtml(product.href)}">Abrir pedido</a>
            </div>
          </div>
        </details>
      </section>`;

    const renderLinkedOrderContext = (conversation, hasCurrentCard = false) => {
      const order = conversation?.order || {};
      const professionalView = isProfessionalConversationView(conversation);
      const orderStatus = getOrderStatus(conversation);
      const disputePresentation = getAdministrativeOutcome(conversation) || getConversationDisputePresentation(conversation);
      const statusLabel = disputePresentation ? disputePresentation.label : order.statusLabel || 'Em negociação';
      const isDeclined = isOrderDeclined(conversation);
      const canAccept = canTransitionConversationOrder(conversation, 'accepted');
      const proposalDecision = getVerifiedProposalDecision(conversation);
      const canDeclineRequest = professionalView && orderStatus === 'pending' && canTransitionConversationOrder(conversation, 'cancelled');
      const canRejectProposal = !proposalDecision && !professionalView && orderStatus === 'quoted' && canTransitionConversationOrder(conversation, 'cancelled');
      const payableQuote = getPayableQuote(conversation);
      const quoteHasActions = Boolean(payableQuote?.serverProposal);
      const canDecline = canDeclineRequest || (canRejectProposal && !quoteHasActions && Boolean(payableQuote?.[VERIFIED_QUOTE]?.budgetId));
      const ordersService = window.Doke?.services?.orders;
      const canCancelBeforePayment = Boolean(
        ordersService?.canCancelBeforePayment?.(order, getCurrentUser())
        && !canDecline
      );
      const canQuote = !proposalDecision && canTransitionConversationOrder(conversation, 'quoted');
      const canApproveProposal = canTransitionConversationOrder(conversation, 'in_progress');
      const financialActionKind = getFinancialActionKind(conversation);
      const schedulePresentation = getCanonicalSchedulePresentation(order);
      const included = splitOrderItems(order.serviceIncludedItems).slice(0, 3);
      const attachmentCount = getOrderAttachmentCount(order);
      const serviceImage = getOrderImage(order);
      const scope = order.scope || order.details || order.description || 'Escopo não informado';
      const pendingNotice = orderStatus === 'pending'
        ? (professionalView
          ? 'Revise o pedido antes de aceitar. A conversa completa é liberada após o aceite.'
          : 'Aguardando o profissional revisar e aceitar sua solicitação.')
        : '';
      let primaryLabel = 'Aguardando aceite';
      let primaryClass = 'doke-btn--ghost';
      let primaryAttrs = 'aria-disabled="true" disabled';

      if (disputePresentation && !isDisputePresentationActive(disputePresentation)) {
        primaryLabel = disputePresentation.state === 'reembolsado' ? 'Cliente reembolsado' : 'Repasse liberado';
      } else if (canAccept) {
        primaryLabel = 'Aceitar pedido';
        primaryClass = 'doke-btn--primary';
        primaryAttrs = 'data-messages-accept-order';
      } else if (isDeclined) {
        primaryLabel = 'Pedido recusado';
      } else if (canQuote) {
        primaryLabel = 'Enviar proposta';
        primaryClass = 'doke-btn--primary';
        primaryAttrs = 'data-messages-proposal-action';
      } else if (financialActionKind === 'charge' && !hasCurrentCard) {
        primaryLabel = 'Enviar cobrança';
        primaryClass = 'doke-btn--primary';
        primaryAttrs = 'data-messages-charge-action';
      } else if (canApproveProposal && payableQuote && !quoteHasActions) {
        primaryLabel = usesVersionedProposalApproval() ? 'Aprovar proposta' : 'Pagar proposta';
        primaryClass = 'doke-btn--primary';
        primaryAttrs = 'data-messages-approve-proposal';
      } else if (orderStatus === 'accepted' || orderStatus === 'conversation' || orderStatus === 'responded') {
        primaryLabel = professionalView ? 'Proposta indisponível' : 'Aguardando proposta';
      } else if (orderStatus === 'quoted') {
        primaryLabel = professionalView ? 'Proposta enviada' : 'Ver proposta';
      } else if (orderStatus === 'in_progress') {
        primaryLabel = getCompletionNotice(conversation)
          ? (professionalView ? 'Aguardando aprovação' : 'Aguardando sua aprovação')
          : getConversationChargeMessage(conversation) ? 'Cobrança enviada' : 'Em atendimento';
      } else if (orderStatus === 'disputed') {
        primaryLabel = 'Em contestação';
      } else if (orderStatus === 'completed') {
        primaryLabel = 'Pedido concluído';
      }

      // Recolhido, o cartão mostra serviço, status e só o que pede uma decisão.
      const primaryAvailable = !primaryAttrs.includes('disabled');
      const declineButton = canDecline ? `<button class="messages-order-card__button doke-btn doke-btn--ghost" type="button" data-messages-decline-order>${professionalView ? "Recusar" : "Recusar proposta"}</button>` : "";
      const decisionButtons = [
        declineButton,
        primaryAvailable ? `<button class="messages-order-card__button doke-btn ${primaryClass}" type="button" ${primaryAttrs}>${primaryLabel}</button>` : ""
      ].join('');

      return `
      <section class="messages-order-card messages-order-card--inline doke-card doke-order-card" data-domain-card="order" data-messages-order-context aria-label="Pedido vinculado à conversa">
        <details class="messages-order-card__details" data-messages-order-details${openOrderDetails.has(activeId) ? " open" : ""}>
          <summary class="messages-order-card__head doke-order-card__meta">
            <span class="messages-order-card__summary">
              <span class="messages-order-card__summary-title doke-order-card__title">${escapeHtml(order.title || 'Pedido de serviço')}</span>
              ${hasCurrentCard ? "" : `<strong class="doke-badge doke-order-card__status" data-status-tone="${getStatusTone(orderStatus, disputePresentation)}">${escapeHtml(statusLabel)}</strong>`}
            </span>
            <span class="messages-order-card__more">Ver pedido</span>
          </summary>
          <div class="messages-order-card__body doke-order-card__body">
            ${serviceImage ? `<div class="messages-order-card__media"><img src="${escapeHtml(serviceImage)}" alt="" loading="lazy" decoding="async"></div>` : ``}
            <div class="messages-order-card__copy">
              ${order.serviceCategory || (order.category && order.category !== 'Serviço') ? `<span class="messages-order-card__category">${escapeHtml(order.serviceCategory || order.category)}</span>` : ''}
              <p class="messages-order-card__scope">${escapeHtml(scope)}</p>
            </div>
            <dl class="messages-order-card__facts">
              <div><dt>Estimativa</dt><dd>${escapeHtml(order.budget || order.servicePriceLabel || 'A definir')}</dd></div>
              <div><dt>Local</dt><dd>${escapeHtml(order.location || order.serviceRegion || 'A combinar')}</dd></div>
              ${schedulePresentation?.value ? `<div class="messages-order-card__fact-wide" data-schedule-authority="${escapeHtml(schedulePresentation.authority || 'none')}"><dt>${escapeHtml(schedulePresentation.title || 'Agenda do pedido')}</dt><dd>${escapeHtml(schedulePresentation.value)}</dd></div>` : ``}
              ${attachmentCount ? `<div><dt>Anexos</dt><dd>${attachmentCount} arquivo${attachmentCount === 1 ? '' : 's'}</dd></div>` : ``}
            </dl>
            ${included.length ? `<div class="messages-order-card__included"><strong>Incluído no serviço</strong><span>${included.map(escapeHtml).join(' • ')}</span></div>` : ``}
            <div class="messages-order-card__actions doke-order-card__actions">
              ${order.id || conversation.orderId ? `<button class="messages-order-card__button messages-order-card__button--ghost doke-btn doke-btn--ghost" type="button" data-messages-open-order-detail aria-haspopup="dialog">Ver detalhes</button>` : ""}
              ${canCancelBeforePayment ? `<button class="messages-order-card__button doke-btn doke-btn--ghost" type="button" data-messages-cancel-order>Cancelar pedido</button>` : ""}
            </div>
          </div>
        </details>
        ${pendingNotice ? `<p class="messages-order-card__notice">${escapeHtml(pendingNotice)}</p>` : ``}
        ${decisionButtons ? `<div class="messages-order-card__actions doke-order-card__actions">${decisionButtons}</div>` : ""}
      </section>
    `;
    };
    const syncPaymentFlowFromQuery = () => {
      const conversationId = pageParams.get("conversation");
      if (!conversationId || !conversations[conversationId]) return;
      // Query parameters are navigation hints only. Financial and completion
      // state must always come from the repositories/services after hydration.
    };
    const updateOrderFromConversation = (status, options = {}) => {
      const conversation = conversations[activeId];
      const orderId = conversation?.order?.id || conversation?.orderId;
      const service = window.Doke?.services?.orders;
      if (!orderId || !service) return Promise.resolve(null);
      const action = status === 'quoted' && typeof service.quote === 'function'
        ? service.quote(orderId, options)
        : status === 'in_progress' && typeof service.approveProposal === 'function'
          ? service.approveProposal(orderId, options)
          : status === 'in_progress'
            ? Promise.reject(new Error('Não foi possível concluir agora. Recarregue a página e tente de novo.'))
            : typeof service.updateStatus === 'function'
              ? service.updateStatus(orderId, status, options)
              : Promise.resolve(null);
      return action.then((order) => {
        syncConversationOrderStatus(conversation, order);
        return persistConversationState(activeId).then(() => order);
      });
    };

    // Aprovação registra a versão. O atendimento só começa com o pagamento retido.
    const getPayableQuote = (conversation) => (conversation?.messages || []).find((message) => {
      const quote = message[VERIFIED_QUOTE];
      return quote && !quote.charge && !quote.completion && !quote.paid && !quote.approved;
    }) || null;
    const payActiveProposal = () => {
      const quoteMessage = getPayableQuote(conversations[activeId]);
      if (quoteMessage) decideOrPayQuote(quoteMessage);
      else showCopyToast("Não foi possível localizar a proposta. Recarregue a conversa.");
    };

    const decideOrPayQuote = async (message) => {
      const orders = window.Doke?.services?.orders;
      if (!orders?.canApproveProposalVersion?.()) {
        showCopyToast("Não foi possível aprovar a proposta neste ambiente.");
        return;
      }
      const id = activeId;
      const conversation = conversations[id];
      const orderId = conversation?.order?.id || conversation?.orderId;
      const quote = message?.[VERIFIED_QUOTE];
      if (!orderId || !quote?.budgetId || quote.approved || quote.approving) return;
      quote.approving = true;
      const key = `${orderId}:${getOrderStatus(conversation)}`;
      try {
        const result = await orders.approveProposal(orderId, { budgetId: quote.budgetId });
        if (result?.decision?.budgetId !== quote.budgetId) throw new Error("Não foi possível confirmar a versão aprovada.");
        if (proposalOrders.get(key)?.budgetId === quote.budgetId) {
          proposalOrders.set(key, { ...proposalOrders.get(key), decision: result.decision });
        }
        if (activeId === id) showCopyToast("Proposta aprovada. Nenhum pagamento foi realizado.");
      } catch (error) {
        const replaced = (error?.serverCode || error?.code) === 'DOKE_PROPOSAL_CHANGED';
        if (replaced && proposalOrders.get(key)?.budgetId === quote.budgetId) proposalOrders.delete(key);
        if (activeId === id) showCopyToast(replaced
          ? "A proposta mudou. Confira o novo valor antes de aprovar."
          : error?.message || "Não foi possível aprovar esta proposta.");
      } finally {
        quote.approving = false;
        if (activeId === id) renderThread(id, { scrollTo: "preserve" });
      }
    };

    const rejectActiveProposal = (trigger) => {
      const conversation = conversations[activeId];
      const orderId = conversation?.order?.id || conversation?.orderId;
      const ordersService = window.Doke?.services?.orders;
      if (!conversation || !orderId || !ordersService?.rejectProposal) {
        showCopyToast("Não foi possível localizar a proposta vinculada.");
        return Promise.resolve(null);
      }
      if (getVerifiedProposalDecision(conversation) || !canTransitionConversationOrder(conversation, 'cancelled')) {
        renderThread(activeId, { scrollTo: "preserve" });
        showCopyToast("Esta proposta já não pode ser recusada.");
        return Promise.resolve(null);
      }

      const currentMessage = getPayableQuote(conversation);
      const messageIndex = trigger?.closest('[data-message-index]')?.dataset.messageIndex;
      if (messageIndex !== undefined && conversation.messages[Number(messageIndex)] !== currentMessage) {
        showCopyToast("Esta proposta já não pode ser recusada.");
        return Promise.resolve(null);
      }
      const budgetId = currentMessage?.[VERIFIED_QUOTE]?.budgetId;
      if (!budgetId) {
        showCopyToast("Aguarde o carregamento da proposta.");
        return Promise.resolve(null);
      }
      return requestDeclineReason("reject").then((reason) => {
        if (!reason || !reason.trim()) return null;
        if (trigger) {
          trigger.disabled = true;
          trigger.setAttribute('aria-busy', 'true');
        }
        return ordersService.rejectProposal(orderId, reason.trim(), { rejectionSource: 'messages-proposal', budgetId }).then((order) => {
          syncConversationOrderStatus(conversation, order);
          conversation.lastSeen = order?.statusLabel || 'Proposta recusada';
          conversation.lastMessage = 'Proposta recusada pelo cliente';
          return refreshAuthorizedConversationSurface({ preferRequested: true }).then(() => order);
        }).then((order) => {
          renderThread(activeId, { scrollTo: "preserve" });
          showCopyToast("Proposta recusada. O profissional pode enviar uma nova proposta.");
          return order;
        }).catch((error) => {
          renderThread(activeId, { scrollTo: "preserve" });
          showCopyToast(error?.message || "Não foi possível recusar a proposta.");
          return null;
        });
      });
    };

    const cancelActiveOrderBeforePayment = (trigger) => {
      const conversation = conversations[activeId];
      const order = conversation?.order || {};
      const orderId = order.id || conversation?.orderId;
      const ordersService = window.Doke?.services?.orders;
      if (!conversation || !orderId || typeof ordersService?.cancelBeforePayment !== 'function') {
        showCopyToast('O cancelamento do pedido está indisponível.');
        return Promise.resolve(null);
      }
      if (typeof ordersService.canCancelBeforePayment !== 'function' || !ordersService.canCancelBeforePayment(order, getCurrentUser())) {
        renderThread(activeId, { scrollTo: 'preserve' });
        showCopyToast('Este pedido já não pode ser cancelado por este fluxo.');
        return Promise.resolve(null);
      }

      return requestDeclineReason("cancel").then((reason) => {
        if (!reason || !reason.trim()) return null;
        if (trigger) {
          trigger.disabled = true;
          trigger.setAttribute('aria-busy', 'true');
          trigger.textContent = 'Cancelando...';
        }
        return ordersService.cancelBeforePayment(orderId, reason.trim(), { cancellationSource: 'messages-order-card' }).then((savedOrder) => {
          syncConversationOrderStatus(conversation, savedOrder);
          conversation.lastSeen = savedOrder?.statusLabel || 'Pedido cancelado';
          conversation.lastMessage = 'Pedido cancelado antes do pagamento';
          return persistConversationState(activeId).then(() => savedOrder);
        }).then((savedOrder) => {
          renderThread(activeId, { scrollTo: 'preserve' });
          showCopyToast('Pedido cancelado. Nenhum valor foi movimentado.');
          return savedOrder;
        }).catch((error) => {
          renderThread(activeId, { scrollTo: 'preserve' });
          showCopyToast(error?.message || 'Não foi possível cancelar o pedido.');
          return null;
        });
      });
    };

    // Proposta e cobrança são pagas num modal, sem sair da conversa.
    const openPaymentDialog = (message, kind) => {
      const conversationId = activeId;
      const conversation = conversations[conversationId];
      const orderId = conversation?.order?.id || conversation?.orderId || "";
      if (!message || !orderId || !window.DokeTestPayment) {
        showCopyToast("Não foi possível abrir o pagamento. Recarregue a conversa.");
        return;
      }
      const chargeId = message.chargeId || "";
      window.DokeTestPayment.open({
        kind,
        orderId,
        chargeId,
        budgetId: message[VERIFIED_QUOTE]?.budgetId || "",
        provider: conversation?.name || "",
        service: conversation?.order?.title || "",
        onPaid: () => {
          if (kind === "charge") chargeRows.set(chargeId, { ...(chargeRows.get(chargeId) || {}), status: "paid" });
          else proposalOrders.forEach((known, key) => {
            if (key.startsWith(`${orderId}:`)) proposalOrders.set(key, { ...known, paid: true });
          });
          ["orders:", "messages:", "notifications:", "wallet:"].forEach((prefix) => {
            window.Doke?.experience?.cache?.invalidate?.(prefix, { prefix: true });
          });
          refreshAuthorizedConversationSurface({ preferRequested: true });
          if (activeId === conversationId) renderThread(conversationId, { scrollTo: "preserve" });
        }
      });
    };

    const openPaymentPageForCharge = (message, source = "chat") => {
      if (!message) return;
      const conversation = conversations[activeId];
      const orderId = conversation?.order?.id || conversation?.orderId || pageParams.get('order') || '';
      const params = new URLSearchParams();
      if (orderId) params.set('order', orderId);
      if (activeId) params.set('conversation', activeId);
      if (message.id) params.set('message', message.id);
      params.set('source', source);
      const target = `pagamento-profissional.html?${params.toString()}`;
      if (window.DokeNavigate && typeof window.DokeNavigate === 'function') {
        window.DokeNavigate(target);
        return;
      }
      window.location.href = target;
    };

    const confirmChargePayment = (message) => {
      openPaymentPageForCharge(message);
    };

    const syncCounts = () => {
      const visibleItems = refreshConversationItems().filter((item) => !item.hidden && item.dataset.deleted !== "true");
      const { ordersList, contactsList } = getConversationLists(root);
      const ordersListVisible = isRenderedList(ordersList);
      const orders = ordersListVisible
        ? visibleItems.filter((item) => item.parentElement === ordersList || conversations[item.dataset.messageId]?.group === "orders").length
        : 0;
      const contacts = visibleItems.filter((item) => {
        if (!contactsList) return conversations[item.dataset.messageId]?.group === "contacts";
        return item.parentElement === contactsList || (!ordersListVisible && conversations[item.dataset.messageId]?.group === "orders");
      }).length;
      const unread = visibleItems.reduce((total, item) => total + Number(conversations[item.dataset.messageId]?.unread || 0), 0);
      if (ordersCount) ordersCount.textContent = String(orders);
      const ordersBlock = root.querySelector("[data-messages-orders-block]");
      if (ordersBlock) ordersBlock.hidden = orders === 0;
      if (contactsCount) contactsCount.textContent = String(contacts);
      if (mobileCount) mobileCount.textContent = String(unread);
    };

    const setSearchExpanded = (expanded) => {
      root.classList.toggle("is-search-open", expanded);
      searchToggleButtons.forEach((button) => button.setAttribute("aria-expanded", expanded ? "true" : "false"));
      if (!expanded) {
        searchCloseButtons.forEach((button) => button.blur());
      }
    };

    const setToggleExpanded = (toggles, expanded) => {
      toggles.forEach((toggle) => toggle?.setAttribute("aria-expanded", expanded ? "true" : "false"));
    };

    const updateConversationSelectionUI = () => {
      const total = selectedConversationIds.size;
      refreshConversationItems().forEach((item) => {
        const selected = selectedConversationIds.has(item.dataset.messageId);
        item.classList.toggle("is-selected", selected);
        item.setAttribute("aria-selected", selected ? "true" : "false");
      });
      cardSelectionCountNodes.forEach((node) => {
        node.textContent = `${total} ${total === 1 ? "selecionada" : "selecionadas"}`;
      });
      archiveConversationButtons.forEach((button) => {
        button.disabled = total === 0;
      });
      clearSelectedButtons.forEach((button) => {
        button.disabled = total === 0;
      });
    };

    const setSelectionMode = (enabled, options = {}) => {
      const { preserveSelection = false } = options;
      selectionMode = enabled;
      root.classList.toggle("is-selection-mode", enabled);
      messagesList?.setAttribute("aria-multiselectable", enabled ? "true" : "false");
      if (!enabled) {
        setToggleExpanded(selectToggles, false);
        desktopSelectToggle?.setAttribute("aria-expanded", "false");
        if (!preserveSelection) {
          selectedConversationIds.clear();
          updateConversationSelectionUI();
        }
      }
      if (enabled) {
        updateConversationSelectionUI();
      }
    };

    const closeFiltersPanel = ({ restoreFocus = false } = {}) => {
      const wasOpen = filterPanels.some((panel) => !panel.hidden);
      filterPanels.forEach((panel) => {
        panel.hidden = true;
      });
      setToggleExpanded(filterToggleButtons, false);
      if (restoreFocus && wasOpen && filterReturnFocus?.isConnected) {
        filterReturnFocus.focus({ preventScroll: true });
      }
    };

    const closeSelectPanel = (options = {}) => {
      const { preserveSelectionMode = false } = options;
      conversationSelectPanels.forEach((panel) => {
        panel.hidden = true;
      });
      setToggleExpanded(selectToggleButtons, false);
      if (!preserveSelectionMode) {
        setSelectionMode(false);
      }
    };

    const openFiltersPanel = () => {
      const targetPanel = (isMobileViewport() ? mobileFiltersPanel : desktopFiltersPanel) || desktopFiltersPanel || mobileFiltersPanel;
      if (!targetPanel) return;
      filterReturnFocus = document.activeElement;
      filterPanels.forEach((panel) => {
        panel.hidden = panel !== targetPanel;
      });
      closeSelectPanel();
      setSearchExpanded(false);
      setToggleExpanded(filterToggleButtons, true);
      syncHeaderControls();
      const focusTarget = targetPanel.querySelector('[aria-pressed="true"]') || targetPanel.querySelector('button:not([disabled])');
      focusTarget?.focus({ preventScroll: true });
    };

    const openSelectPanel = () => {
      closeFiltersPanel();
      const targetPanel = isMobileViewport() ? mobileSelectPanel : desktopSelectPanel;
      conversationSelectPanels.forEach((panel) => {
        panel.hidden = panel !== targetPanel;
      });
      setSearchExpanded(false);
      setSelectionMode(true, { preserveSelection: true });
      setToggleExpanded(selectToggleButtons, true);
      syncHeaderControls();
    };

    const syncFilterButtons = () => {
      filterButtons.forEach((button) => {
        const key = button.dataset.messagesFilter || "all";
        const isActive = key === "all" ? selectedFilterKeys.size === 0 : selectedFilterKeys.has(key);
        button.classList.toggle("is-active", isActive);
        if (button.getAttribute("aria-pressed") !== String(isActive)) button.setAttribute("aria-pressed", String(isActive));
      });
      archiveToggles.forEach((button) => button.setAttribute("aria-pressed", selectedFilterKeys.has("archived") ? "true" : "false"));
    };

    const syncActiveFilterChip = () => {
      const activeLabels = getActiveFilterLabels();
      const showSummary = activeLabels.length > 0 && !selectionMode && !filterPanels.some((panel) => !panel.hidden);
      activeChips.forEach((chip) => {
        chip.textContent = activeLabels.join(" • ") || filterLabels.all;
        chip.hidden = !showSummary;
      });
      clearFilterButtons.forEach((button) => {
        button.hidden = !showSummary;
      });
      filterSummaryRows.forEach((row) => {
        row.hidden = !showSummary;
      });
    };

    const syncHeaderControls = () => {
      const mobileFilterOpen = Boolean(mobileFiltersPanel && !mobileFiltersPanel.hidden);
      const mobileSelectOpen = Boolean(mobileSelectPanel && !mobileSelectPanel.hidden);
      const desktopFilterOpen = Boolean(desktopFiltersPanel && !desktopFiltersPanel.hidden);
      const desktopSelectOpen = Boolean(desktopSelectPanel && !desktopSelectPanel.hidden);
      const hasFilterSummary = getActiveFilterLabels().length > 0 && !selectionMode && !mobileFilterOpen && !desktopFilterOpen;

      syncActiveFilterChip();
      updateConversationSelectionUI();

      if (mobileControls) {
        mobileControls.hidden = !isMobileViewport() || !(mobileFilterOpen || mobileSelectOpen || hasFilterSummary);
      }
      if (desktopControls) {
        desktopControls.hidden = isMobileViewport() || !(desktopFilterOpen || desktopSelectOpen || hasFilterSummary);
      }
    };

    const resetActionSurfaces = ({ restoreFilterFocus = false } = {}) => {
      closeFiltersPanel({ restoreFocus: restoreFilterFocus });
      closeSelectPanel();
      setSearchExpanded(false);
      syncHeaderControls();
    };

    const getSearchQuery = () => normalize(searchInputs.find((input) => String(input.value || "").trim())?.value || "");

    const matchesConversationFilter = (conversation, conversationId = "") => {
      if (!conversation) return false;
      const prefs = conversationId ? getConversationPrefs(conversationId) : {};
      // Excluída da lista: só volta quando chega mensagem nova.
      if (prefs.hiddenCount && (conversation.messages?.length || 0) <= prefs.hiddenCount) return false;
      const archived = prefs.archived === true;
      if (archived && !selectedFilterKeys.has("archived")) return false;
      if (selectedFilterKeys.has("archived") && !archived) return false;
      if (selectedFilterKeys.size === 0) return true;
      // Cada conversa é de um tipo só: produto, pedido de serviço ou conversa comum.
      const scopeKeys = ["orders", "products", "contacts"].filter((key) => selectedFilterKeys.has(key));
      const kind = itemConversations.has(conversationId) ? "products" : conversation.group === "orders" ? "orders" : "contacts";
      if (scopeKeys.length && !scopeKeys.includes(kind)) return false;
      if (selectedFilterKeys.has("unread") && Number(conversation.unread || 0) <= 0 && prefs.unread !== true) {
        return false;
      }
      return true;
    };

    const toggleFilterKey = (key) => {
      if (!key || key === "all") {
        selectedFilterKeys.clear();
      } else {
        selectedFilterKeys = selectedFilterKeys.has(key) ? new Set() : new Set([key]);
      }
      syncFilterButtons();
      syncVisibility();
      syncHeaderControls();
      syncProductConversations();
    };


    const refreshConversationCards = () => {
      refreshConversationItems().forEach((item) => {
        const id = item.dataset.messageId;
        const conversation = id ? conversations[id] : null;
        if (!conversation) return;
        const preview = item.querySelector(".message-item__preview");
        const status = item.querySelector(".message-item__status");
        const badge = item.querySelector(".message-item__badge");
        const time = item.querySelector(".message-item__time");
        if (time) time.textContent = getConversationActivityLabel(conversation);
        const lastMessage = conversation.messages[conversation.messages.length - 1];

        if (preview) {
          preview.textContent = lastMessage ? getMessagePreview(lastMessage) : "Sem mensagens ainda.";
        }

        if (status) {
          status.textContent = conversation.lastSeen;
        }

        if (badge) {
          const manualUnread = getConversationPrefs(id).unread === true;
          badge.hidden = !conversation.unread && !manualUnread;
          badge.textContent = conversation.unread ? String(conversation.unread) : (manualUnread ? "" : "0");
          badge.classList.toggle("message-item__badge--dot", manualUnread && !conversation.unread);
        }
      });
      syncConversationListPresentation();
    };

    const clearSelection = () => {
      selectedMessageIndexes = new Set();
      if (selectionBar) selectionBar.hidden = true;
      if (selectionCount) selectionCount.textContent = "0 selecionadas";
    };

    const syncSelectionBar = () => {
      const total = selectedMessageIndexes.size;
      if (!selectionBar || !selectionCount) return;
      selectionBar.hidden = total === 0;
      selectionCount.textContent = `${total} ${total === 1 ? "selecionada" : "selecionadas"}`;
    };

    const scrollThreadToBottom = (smooth = false) => {
      if (!threadBody) return;
      window.requestAnimationFrame(() => {
        threadBody.scrollTo({
          top: threadBody.scrollHeight,
          behavior: smooth ? "smooth" : "auto"
        });
      });
    };

    const isThreadAtEnd = () => threadBody.scrollHeight - threadBody.clientHeight - threadBody.scrollTop <= 32;

    // Fotos carregam depois e aumentam a conversa; quem estava no fim continua no fim.
    let threadPinnedToEnd = true;
    let threadLastScrollTop = 0;
    // Só a pessoa subindo solta do fim; a foto que cresce não muda scrollTop.
    threadBody?.addEventListener("scroll", () => {
      if (isThreadAtEnd()) threadPinnedToEnd = true;
      else if (threadBody.scrollTop < threadLastScrollTop) threadPinnedToEnd = false;
      threadLastScrollTop = threadBody.scrollTop;
    }, { passive: true });
    threadBody?.addEventListener("load", () => { if (threadPinnedToEnd) scrollThreadToBottom(false); }, true);

    const getConversationLockMessage = (conversation) => {
      if (!conversation || !(conversation.group === "orders" || conversation.orderId || conversation.order?.id)) return "";
      if (isOrderDeclined(conversation)) return getClosedOrderNotice(conversation).text;
      if (isOrderPendingAcceptance(conversation)) {
        return isProfessionalConversationView(conversation)
          ? "Aceite o pedido para liberar a conversa com o cliente. Para recusar, informe uma justificativa."
          : "A conversa será liberada quando o profissional aceitar o pedido.";
      }
      return "";
    };

    const syncComposerLock = (conversation) => {
      if (!composer) return;
      if (composer.hidden !== !conversation) composer.hidden = !conversation;
      const lockedMessage = getConversationLockMessage(conversation);
      const locked = Boolean(lockedMessage);
      composer.classList.toggle("is-locked", locked);
      if (composerInput) {
        composerInput.disabled = locked;
        // A explicação não cabe no campo; ela já aparece no quadro da conversa.
        composerInput.placeholder = locked ? (isOrderDeclined(conversation) ? "Conversa encerrada" : "Conversa bloqueada") : (window.innerWidth <= 760 ? "Mensagem" : "Digite sua mensagem...");
      }
      [imageTool, audioButton, emojiButton, sendButton, chargeButton].forEach((button) => {
        if (!button) return;
        button.disabled = locked || (button === chargeButton && !canUseChargeAction(conversation));
      });
    };

    const syncThreadActionAvailability = (conversation) => {
      const hasConversation = Boolean(conversation);
      const hasOrderContext = Boolean(conversation?.orderId || conversation?.order?.id);
      const hasMore = hasConversation;
      const setAvailable = (button, available) => {
        if (!button) return;
        button.hidden = !available;
        button.disabled = !available;
        button.setAttribute("aria-hidden", String(!available));
      };
      setAvailable(threadCallToggle, false);
      setAvailable(threadVideoCallButton, false);
      setAvailable(threadMoreToggle, hasMore);
      if (!hasMore && threadMoreMenu) closeThreadMoreMenu();
      if (threadActions) {
        const visible = hasOrderContext || hasMore || canUseChargeAction(conversation);
        threadActions.hidden = !visible;
        threadActions.setAttribute("aria-hidden", String(!visible));
      }

      return { hasConversation, hasOrderContext };
    };

    const setThreadEmptyCopy = (titleText, description) => {
      const title = threadEmpty?.querySelector("h3");
      const text = threadEmpty?.querySelector("p");
      if (title) title.textContent = titleText;
      if (text) {
        text.textContent = description;
        text.hidden = !description;
      }
    };

    const threadSkeleton = () => root.querySelector(".messages-hydration-skeleton__thread-body")?.outerHTML || "";
    const renderEmptyThread = ({ requested = false } = {}) => {
      root.dataset.messagesThreadState = "empty";
      activeId = "";
      clearSelection();
      refreshConversationItems().forEach((item) => {
        item.classList.remove("is-active");
        item.removeAttribute("aria-current");
      });
      if (threadAvatar) { threadAvatar.hidden = true; threadAvatar.textContent = ""; delete threadAvatar.dataset.profileUrl; }
      if (threadName) { threadName.textContent = "Mensagens"; delete threadName.dataset.profileUrl; }
      if (threadLastSeen) threadLastSeen.textContent = "";
      // Sem conversa, o celular mostra a lista; só quem veio por um link fica esperando a conversa abrir.
      const opening = !requested && hasDirectThreadRequest && root.dataset.messagesReady !== "true";
      if (requested && root.dataset.messagesReady !== "true") setCompactThreadOpen(true);
      else if (!requested && !opening) setCompactThreadOpen(false);
      syncThreadActionAvailability(null);
      if (chargeButton) syncChargeActionVisibility(null);
      if (threadBody) {
        threadBody.innerHTML = "";
        threadBody.hidden = true;
      }
      if (threadEmpty) {
        threadEmpty.hidden = false;
        setThreadEmptyCopy(
          requested ? "Conversa indisponível" : opening ? "Abrindo conversa…" : "Selecione uma conversa",
          requested ? "Confira o pedido ou volte para a lista." : ""
        );
      }
      // Enquanto a conversa do link não chega, o desenho dela fica no lugar do aviso.
      if (opening && threadBody && threadSkeleton()) {
        threadBody.innerHTML = threadSkeleton();
        threadBody.hidden = false;
        if (threadEmpty) threadEmpty.hidden = true;
      }
      if (composer) {
        if (!composer.hidden) composer.hidden = true;
        composer.classList.add("is-locked");
      }
      if (composerInput) {
        composerInput.disabled = true;
        composerInput.placeholder = "Selecione uma conversa para iniciar.";
      }
      [imageTool, audioButton, emojiButton, sendButton, chargeButton].forEach((button) => {
        if (button) button.disabled = true;
      });
    };

    const ensureAdvancedMessageSurfaces = () => {
      if (!root.querySelector('[data-message-pinned-banner]')) {
        const banner = document.createElement('button');
        banner.className = 'messages-pinned-banner';
        banner.dataset.messagePinnedBanner = '';
        banner.hidden = true;
        banner.innerHTML = `<button class="messages-pinned-banner__main" type="button" data-message-pinned-jump><span class="messages-pinned-banner__icon" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/></svg></span><span class="messages-pinned-banner__content"><strong data-message-pinned-author>Mensagem fixada</strong><span data-message-pinned-preview></span></span></button><span class="messages-pinned-banner__position" data-message-pinned-position></span><span class="messages-pinned-banner__nav"><button type="button" class="doke-icon-btn doke-icon-btn--flat" data-message-pinned-prev aria-label="Mensagem fixada anterior"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m15 6-6 6 6 6"/></svg></button><button type="button" class="doke-icon-btn doke-icon-btn--flat" data-message-pinned-next aria-label="Próxima mensagem fixada"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 6 6 6-6 6"/></svg></button></span>`;
        threadBody?.parentElement?.insertBefore(banner, threadBody);
      }
      if (!root.querySelector('[data-messages-advanced-search]')) {
        const panel = document.createElement('section');
        // Mesmo campo de busca da lista de conversas (mesmas classes), aplicado às mensagens desta conversa.
        panel.className = 'messages-advanced-search messages-sidebar-search messages-sidebar-search--modern doke-search-field workspace-search';
        panel.dataset.messagesAdvancedSearch = '';
        panel.hidden = true;
        panel.setAttribute('role', 'search');
        panel.setAttribute('aria-label', 'Buscar nesta conversa');
        panel.innerHTML = `
          <span class="messages-sidebar-search__icon doke-search-field__icon doke-icon-btn doke-icon-btn--flat" aria-hidden="true">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="5.75"></circle><path d="m16 16 4 4"></path></svg>
          </span>
          <input class="doke-search-field__input doke-input" type="search" placeholder="Buscar nesta conversa..." data-messages-advanced-query aria-label="Buscar nesta conversa" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
          <button class="messages-sidebar-search__close doke-search-field__button doke-icon-btn doke-icon-btn--flat" type="button" data-messages-advanced-search-close aria-label="Fechar busca">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg>
          </button>`;
        threadBody?.parentElement?.insertBefore(panel, threadBody);
      }
      if (!root.querySelector('[data-message-thread-panel]')) {
        const panel = document.createElement('aside');
        panel.className = 'messages-thread-replies';
        panel.dataset.messageThreadPanel = '';
        panel.hidden = true;
        panel.innerHTML = `<header><div><strong>Thread</strong><span data-message-thread-summary></span></div><button class="doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-message-thread-close aria-label="Fechar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg></button></header><div class="messages-thread-replies__list" data-message-thread-list></div><form data-message-thread-form><input class="doke-input" data-message-thread-input placeholder="Responder na thread"><button class="doke-btn doke-btn--primary" type="submit">Enviar</button></form>`;
        document.body.appendChild(panel);
      }
    };

    const getMessageText = (message) => String(message?.text || (message?.type === 'image' ? 'Imagem' : message?.type === 'audio' ? 'Áudio' : '')).trim();
    const ensureMessageAdvancedState = (message) => {
      if (!message || typeof message !== 'object') return message;
      if (!message.reactions || typeof message.reactions !== 'object') message.reactions = {};
      if (!Array.isArray(message.editHistory)) message.editHistory = [];
      if (!Array.isArray(message.threadReplies)) message.threadReplies = [];
      if (typeof message.pinned !== 'boolean') message.pinned = false;
      return message;
    };
    const messageMatchesAdvancedFilter = (message) => {
      const query = advancedMessageFilter.query.toLowerCase();
      if (query && !getMessageText(message).toLowerCase().includes(query)) return false;
      if (advancedMessageFilter.author === 'me' && !message.mine) return false;
      if (advancedMessageFilter.author === 'other' && message.mine) return false;
      const attachmentFilterType = advancedMessageFilter.attachment === 'file' ? 'attachment' : advancedMessageFilter.attachment;
      if (attachmentFilterType !== 'all' && message.type !== attachmentFilterType) return false;
      if (advancedMessageFilter.period !== 'all' && message.createdAt) {
        const created = Date.parse(message.createdAt);
        if (created) {
          const age = Date.now() - created;
          const max = advancedMessageFilter.period === 'today' ? 86400000 : advancedMessageFilter.period === '7d' ? 604800000 : 2592000000;
          if (age > max) return false;
        }
      }
      return true;
    };
    const renderMessageReactions = (message, index) => {
      ensureMessageAdvancedState(message);
      const entries = Object.entries(message.reactions).filter(([, users]) => Array.isArray(users) && users.length);
      if (!entries.length) return '';
      const userId = getCurrentUserId() || 'me';
      return `<div class="doke-chat-reactions">${entries.map(([emoji, users]) => `<button type="button" class="doke-chat-reaction" data-message-reaction="${escapeHtml(emoji)}" data-message-index="${index}" aria-label="Reagir com ${escapeHtml(emoji)}" aria-pressed="${users.includes(userId)}">${escapeHtml(emoji)} <span>${users.length}</span></button>`).join('')}</div>`;
    };
    const renderMessageThreadLink = (message, index) => {
      ensureMessageAdvancedState(message);
      if (!message.threadReplies.length) return '';
      return `<button class="message-thread-link doke-btn doke-btn--ghost doke-btn--sm" type="button" data-message-thread-open data-message-index="${message.originalIndex}">${message.threadReplies.length} ${message.threadReplies.length === 1 ? 'resposta' : 'respostas'}</button>`;
    };
    const persistAdvancedConversation = () => {
      try { persistConversationState(activeId); } catch (error) { console.warn('[DokeMessages:advanced-persist]', error); }
    };
    const getPinnedMessages = (conversation) => (conversation?.messages || [])
      .map((message, index) => ({ message: ensureMessageAdvancedState(message), index }))
      .filter(item => item.message.pinned)
      .sort((a, b) => String(b.message.pinnedAt || b.message.createdAt || '').localeCompare(String(a.message.pinnedAt || a.message.createdAt || '')));
    const getPinnedMessagePreview = (message) => {
      if (message?.type === 'image') return 'Imagem fixada';
      if (message?.type === 'audio') return 'Áudio fixado';
      if (message?.type === 'file') return message.fileName || 'Arquivo fixado';
      return getMessageText(message) || 'Mensagem fixada';
    };
    const highlightMessage = (index) => {
      const bubble = threadBody?.querySelector(`[data-message-bubble][data-message-index="${index}"]`);
      if (!bubble) return;
      bubble.scrollIntoView({ behavior: 'smooth', block: 'center' });
      bubble.classList.remove('is-pin-highlighted');
      requestAnimationFrame(() => bubble.classList.add('is-pin-highlighted'));
      window.setTimeout(() => bubble.classList.remove('is-pin-highlighted'), 2600);
    };
    let activePinnedIndex = 0;
    const renderPinnedBanner = (conversation) => {
      const banner = root.querySelector('[data-message-pinned-banner]');
      if (!banner) return;
      const pinned = getPinnedMessages(conversation);
      banner.hidden = pinned.length === 0;
      if (!pinned.length) {
        activePinnedIndex = 0;
        return;
      }
      activePinnedIndex = Math.min(activePinnedIndex, pinned.length - 1);
      const current = pinned[activePinnedIndex];
      banner.dataset.messageIndex = String(current.index);
      const author = banner.querySelector('[data-message-pinned-author]');
      const preview = banner.querySelector('[data-message-pinned-preview]');
      const position = banner.querySelector('[data-message-pinned-position]');
      const prev = banner.querySelector('[data-message-pinned-prev]');
      const next = banner.querySelector('[data-message-pinned-next]');
      if (author) author.textContent = `${current.message.mine ? 'Você' : (current.message.author || conversation.name)}:`;
      if (preview) preview.textContent = getPinnedMessagePreview(current.message);
      if (position) position.textContent = `${activePinnedIndex + 1}/${pinned.length}`;
      if (prev) prev.disabled = pinned.length < 2;
      if (next) next.disabled = pinned.length < 2;
    };
    const movePinnedBanner = (direction) => {
      const conversation = conversations[activeId];
      const pinned = getPinnedMessages(conversation);
      if (!pinned.length) return;
      activePinnedIndex = (activePinnedIndex + direction + pinned.length) % pinned.length;
      renderPinnedBanner(conversation);
    };

    ensureAdvancedMessageSurfaces();

    // Player de áudio: componente compartilhado (chat-audio-player.js). Aqui ficam só os avisos da página.
    const audioPlayerOptions = {
      onError: () => showCopyToast("Não foi possível tocar o áudio. Reabra a conversa e tente de novo."),
      onBlocked: () => showCopyToast("Não foi possível tocar o áudio.")
    };

    const ensureAttachmentUrls = (id) => {
      const attachmentRepository = window.Doke?.repositories?.attachments;
      const conversation = conversations[id];
      if (!attachmentRepository?.resolveUrls || !conversation) return;
      const now = Date.now();
      const missing = new Map();
      (conversation.messages || []).forEach((message) => {
        (message.attachments || []).forEach((attachment) => {
          if (!attachment?.path) return;
          const cached = attachmentUrlCache.get(attachment.path);
          if (cached && cached.retryAt > now) return;
          // Link ainda válido por mais de 30 s: nada a fazer. Link que este cache não gerencia: também não.
          if (cached && cached.expiresAt - now >= 30000) return;
          if (attachment.url && !cached) return;
          missing.set(attachment.path, attachment);
        });
      });
      if (!missing.size) return;
      missing.forEach((attachment, path) => attachmentUrlCache.set(path, { url: "", expiresAt: 0, retryAt: now + ATTACHMENT_URL_RETRY_MS }));
      attachmentRepository.resolveUrls(Array.from(missing.values())).then((resolved) => {
        const finished = Date.now();
        (resolved || []).forEach((item) => {
          if (!item?.path || !item.url) return;
          attachmentUrlCache.set(item.path, { url: item.url, downloadUrl: item.downloadUrl || item.url, expiresAt: finished + ATTACHMENT_URL_LIFETIME_MS, retryAt: 0 });
        });
        const current = conversations[id];
        if (!current) return;
        (current.messages || []).forEach((message) => {
          if (!Array.isArray(message.attachments) || !message.attachments.length) return;
          message.attachments = message.attachments.map(applyCachedAttachmentUrls);
          message.attachment = message.attachments[0] || null;
          message.src = message.attachment?.url || message.src || "";
        });
        if (activeId === id) renderThread(id, { scrollTo: "preserve" });
      }).catch((error) => console.warn("[DokeMessages:attachmentUrls]", error));
    };

    // A conversa recebe o histórico de versões pelo pedido. Somente a versão
    // conferida pelo servidor permite operações financeiras.
    const proposalOrders = new Map();
    const renderedProposalHistory = new WeakMap();
    const PROPOSAL_CARD_STATUSES = new Set(["accepted", "quoted", "in_progress", "completed", "disputed", "cancelled"]);
    const syncProposalHistory = (conversation, known, status) => {
      if (renderedProposalHistory.get(conversation) === known) return;
      const mine = isProfessionalConversationView(conversation);
      const byId = new Map(conversation.messages.filter((message) => message.proposalHistory).map((message) => [message.id, message]));
      const messages = conversation.messages.filter((message) => !message.proposalHistory);
      const replaced = new Set();
      for (const revision of known.history) {
        if (!revision.id) continue;
        const sentAt = Date.parse(revision.createdAt);
        const legacy = messages.find((message) => !replaced.has(message.id) && !message.rejectedBudgetId
          && message.mine === mine && message.text === String(revision.description || "").split("\n")[0] && /^Proposta enviada: /.test(revision.description)
          && Date.parse(message.createdAt) >= sentAt && Date.parse(message.createdAt) - sentAt < 60000);
        if (legacy) replaced.add(legacy.id);
        for (const message of messages) {
          if (message.rejectedBudgetId === revision.id) replaced.add(message.id);
        }
        const id = `proposal:${revision.id}`;
        const amount = Number(revision.amountCents) || 0;
        const time = Number.isFinite(sentAt)
          ? new Date(sentAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
        const card = {
          ...byId.get(id), id, mine, time, senderId: revision.professionalId, createdAt: revision.createdAt,
          type: "proposal", financialKind: "proposal", serverProposal: true, proposalHistory: revision,
          amount: amount > 0 ? (amount / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "",
          // A primeira linha é o resumo; as outras são os itens conferidos pelo banco.
          installments: String(revision.description || "").split("\n")[0].match(/\(([^)]+)\)\.$/)?.[1] || "À vista",
          proposalItems: String(revision.description || "").split("\n").slice(1)
        };
        const current = revision.id === known.budgetId;
        const confirmed = current && known.paid && revision.status === "accepted";
        const pending = current && status === "quoted" && revision.status === "sent";
        if (confirmed || pending) {
          card[VERIFIED_QUOTE] = {
            ...card[VERIFIED_QUOTE],
            cents: amount, budgetId: revision.id, paid: confirmed, paymentState: known.paymentState,
            decision: pending ? known.decision : null, approved: Boolean(pending && known.decision)
          };
        } else {
          delete card[VERIFIED_QUOTE];
        }
        messages.push(card);
      }
      renderedProposalHistory.set(conversation, known);
      conversation.proposalDuplicateIds = replaced;
      conversation.messages = messages.sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0));
    };
    const showServerProposalCard = (id, conversation) => {
      const order = conversation?.order;
      const status = getOrderStatus(conversation);
      if (!order || !PROPOSAL_CARD_STATUSES.has(status) || !Array.isArray(conversation.messages)) return;
      const orderId = order.id || conversation.orderId;
      const scope = getConversationScopeKey();
      const key = `${orderId}:${status}`;
      const stored = proposalOrders.get(key);
      const orderProjection = status === "quoted" ? order.budgetId || order.budget?.id || "" : order.updatedAt || "";
      const known = stored?.scope === scope && stored.orderProjection === orderProjection ? stored : null;
      if (Array.isArray(known?.history)) {
        syncProposalHistory(conversation, known, status);
        return;
      }
      const fromProfessional = isProfessionalConversationView(conversation);
      const notice = [...conversation.messages].reverse().find((message) => (
        !message.proposalHistory && (message.serverProposal || /^Proposta enviada: /.test(String(message.text || "")))
        && Boolean(message.mine) === fromProfessional
      ));
      if (!notice && status === "accepted" && !conversation.messages.some((message) => message.rejectedBudgetId)) return;
      const cents = Number(known?.cents) || 0;
      const paid = Boolean(known?.paid);
      // Compatibilidade com runtimes anteriores e mensagens históricas.
      if (notice && (!usesVersionedProposalApproval() || known?.resolved)
        && (status === "quoted" || paid || known?.decision || !known?.resolved)) {
        if (!notice.serverProposal) {
          const installments = String(notice.text).match(/\(([^)]+)\)\.?$/);
          Object.assign(notice, {
            type: "proposal",
            financialKind: "proposal",
            serverProposal: true,
            installments: installments ? installments[1] : "À vista",
            text: ""
          });
        }
        // Enquanto o valor não chega, o cartão já aparece; assim a mensagem não pisca como texto.
        notice[VERIFIED_QUOTE] = { cents, paid, paymentState: known?.paymentState, budgetId: known?.budgetId, decision: known?.decision, approved: Boolean(known?.decision) };
        notice.proposalLoading = !(cents > 0);
        notice.amount = cents > 0
          ? (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
          : "Carregando...";
      }
      const ordersService = window.Doke?.services?.orders;
      if (known || !orderId || typeof ordersService?.getById !== "function") return;
      const pending = { scope, orderProjection };
      proposalOrders.set(key, pending);
      // O pagamento vem da tabela de pagamentos: os dados do pedido podem ser escritos pelo cliente.
      Promise.all([
        ordersService.getById(orderId, { includeProposalHistory: usesVersionedProposalApproval() }),
        window.Doke?.financeRepository?.loadPayments?.({ fresh: true })
      ]).then(([fresh, payments]) => {
        if (proposalOrders.get(key) !== pending) return;
        const payment = (payments || []).find((payment) => (
          String(payment.orderId) === String(orderId) && payment.syncStatus === "synced"
          && ["held", "released", "refunded"].includes(normalizeStatusToken(payment.status))
        ));
        const decision = fresh?.proposalDecision || null;
        proposalOrders.set(key, {
          ...pending, history: fresh?.proposalHistory,
          cents: Number(decision?.amountCents ?? fresh?.amountCents ?? fresh?.budgetRecord?.amount_cents) || 0,
          paid: Boolean(payment), paymentState: normalizeStatusToken(payment?.status), resolved: true,
          budgetId: decision?.budgetId || fresh?.budget?.id || fresh?.budgetId || fresh?.budgetRecord?.id, decision
        });
        if (activeId === id) renderThread(id, { scrollTo: "preserve" });
      }).catch((error) => {
        if (proposalOrders.get(key) === pending) proposalOrders.delete(key);
        console.warn("[DokeMessages:proposalBudget]", error);
      });
    };

    const chargeRows = new Map();
    const chargeReads = new Set();
    const showServerChargeCards = (id, conversation) => {
      const finance = window.Doke?.financeRepository;
      if (!finance?.loadCharges || !Array.isArray(conversation?.messages)) return;
      const fromProfessional = isProfessionalConversationView(conversation);
      const unknown = [];
      conversation.messages.forEach((message) => {
        if (message.type !== "extra_charge" && !message[VERIFIED_QUOTE]?.charge && !/^Cobrança enviada: R\$/.test(String(message.text || ""))) return;
        if (Boolean(message.mine) !== fromProfessional) return;
        const chargeId = String(message.remoteId || message.id || "");
        const row = chargeRows.get(chargeId);
        if (row === null) return; // Texto sem cobrança correspondente continua sendo só texto.
        if (!row || (row.status === "sent" && Date.now() - row.readAt > 15000)) unknown.push(chargeId);
        const cents = Number(row?.amount_cents) || 0;
        Object.assign(message, {
          type: "proposal",
          financialKind: "proposal",
          chargeId,
          chargeDescription: row?.description || "",
          installments: row?.installments > 1 ? `${row.installments}x sem juros` : "À vista",
          proposalLoading: !row,
          amount: row ? (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "Carregando...",
          text: ""
        });
        message[VERIFIED_QUOTE] = { charge: true, cents, paid: row?.status === "paid" };
      });
      const pending = unknown.filter((chargeId) => !chargeReads.has(chargeId));
      if (!pending.length) return;
      pending.forEach((chargeId) => chargeReads.add(chargeId));
      finance.loadCharges(pending).then((rows) => {
        pending.forEach((chargeId) => {
          const row = rows.find((item) => item.id === chargeId);
          chargeRows.set(chargeId, row ? { ...row, readAt: Date.now() } : null);
          chargeReads.delete(chargeId);
        });
        // Recarrega a conversa para devolver o texto a quem não era cobrança de verdade.
        if (rows.length < pending.length) refreshAuthorizedConversationSurface({ preferRequested: true });
        if (activeId === id) renderThread(id, { scrollTo: "preserve" });
      }).catch((error) => {
        pending.forEach((chargeId) => chargeReads.delete(chargeId));
        console.warn("[DokeMessages:charges]", error);
      });
    };

    // Conclusão: o aviso só vira cartão se o registro do servidor apontar para essa mensagem.
    const completionRows = new Map();
    const completionReads = new Set();
    const administrativeReviewRatings = new Map();
    const conversationDisputes = new Map();
    const syncThreadDispute = (id, conversation, refresh = false) => {
      const orderId = conversation?.order?.id || conversation?.orderId;
      const status = getOrderStatus(conversation);
      const wallet = window.Doke?.services?.wallet;
      if (!orderId || !["disputed", "completed", "cancelled"].includes(status) || !wallet?.listDisputes) return;
      const scope = getConversationScopeKey();
      const key = `${scope}:${orderId}:${status}`;
      const cached = conversationDisputes.get(key);
      if (cached?.dispute) conversation.canonicalDispute = cached.dispute;
      if (cached?.task || (cached && (!refresh || status !== "disputed"))) return;
      const entry = { dispute: cached?.dispute || null, task: null };
      conversationDisputes.set(key, entry);
      entry.task = Promise.resolve().then(() => wallet.listDisputes({ orderId })).then((disputes) => {
        if (!accountAuthorized || !root.isConnected || scope !== getConversationScopeKey()) return;
        const match = (disputes || []).find((dispute) => String(dispute.orderId) === String(orderId)) || null;
        const changed = JSON.stringify(entry.dispute) !== JSON.stringify(match);
        entry.dispute = match;
        if (changed && activeId === id && getOrderStatus(conversations[id]) === status) {
          conversations[id].canonicalDispute = match;
          renderThread(id, { scrollTo: "preserve" });
        }
      }).catch(() => {
        if (!cached && conversationDisputes.get(key) === entry) conversationDisputes.delete(key);
      }).finally(() => { entry.task = null; });
    };
    const showCompletionCards = (id, conversation) => {
      const finance = window.Doke?.financeRepository;
      if (!finance?.loadCompletions || !Array.isArray(conversation?.messages)) return;
      const fromProfessional = isProfessionalConversationView(conversation);
      const unknown = [];
      conversation.messages.forEach((message) => {
        if (message.type !== "completion_request" && !message[VERIFIED_QUOTE]?.completion && !/^Serviço concluído\. Confira/.test(String(message.text || ""))) return;
        if (Boolean(message.mine) !== fromProfessional) return;
        const messageId = String(message.remoteId || message.id || "");
        const row = completionRows.get(messageId);
        if (row === null) {
          // O servidor não reconhece o aviso: ele volta a ser uma mensagem comum.
          if (message[VERIFIED_QUOTE]?.loading) {
            Object.assign(message, { type: message.plain.type, financialKind: message.plain.financialKind, text: message.plain.text, proposalLoading: false });
            delete message[VERIFIED_QUOTE];
          }
          return;
        }
        if (!row || (row.status !== "approved" && Date.now() - row.readAt > 15000)) unknown.push(messageId);
        // Enquanto o registro não chega, o cartão já aparece; assim a mensagem não pisca como texto.
        message.plain ||= { type: message.type, financialKind: message.financialKind, text: message.text };
        Object.assign(message, {
          type: "proposal",
          financialKind: "proposal",
          proposalLoading: !row,
          amount: row ? (row.cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "Carregando...",
          text: ""
        });
        message[VERIFIED_QUOTE] = row
          ? { completion: true, cents: row.cents, approved: row.status === "approved", paymentReleased: row.paymentReleased, contested: row.status === "contested", photoUrl: row.photoUrl, responsePhotoUrl: row.responsePhotoUrl, dispute: row.dispute, rating: row.rating }
          : { completion: true, loading: true, cents: 0 };
      });
      const pending = unknown.filter((messageId) => !completionReads.has(messageId));
      if (!pending.length) return;
      pending.forEach((messageId) => completionReads.add(messageId));
      Promise.all([finance.loadCompletions(pending), finance.loadPayments({ fresh: true })]).then(([rows, payments]) => {
        pending.forEach((messageId) => {
          const row = rows.find((item) => item.message_id === messageId);
          const cents = (payments || []).filter((payment) => (
            row && String(payment.orderId) === String(row.order_id) && payment.syncStatus === "synced"
            && ["held", "released", "refunded"].includes(normalizeStatusToken(payment.status))
          )).reduce((total, payment) => total + Math.round(Number(payment.chargedAmount || payment.amount || 0) * 100), 0);
          const orderPayments = (payments || []).filter((payment) => String(payment.orderId) === String(row?.order_id) && payment.syncStatus === "synced");
          const paymentReleased = Boolean(orderPayments.length) && orderPayments.every((payment) => normalizeStatusToken(payment.status) === "released");
          completionRows.set(messageId, row ? { ...completionRows.get(messageId), ...row, cents, paymentReleased, readAt: Date.now() } : null);
          completionReads.delete(messageId);
        });
        // A foto é privada: o link é assinado por tempo limitado antes de aparecer no cartão.
        return Promise.all(pending.map(async (messageId) => {
          const row = completionRows.get(messageId);
          if (!row || row.status === "requested") return;
          if (row.status === "approved" && window.DokeReview) {
            row.rating = (await window.DokeReview.load([row.order_id])).get(row.order_id) || 0;
          }
          if (row.status === "contested") row.dispute = await finance.loadDispute(row.order_id);
          row.photoUrl = await finance.getOrderEvidenceUrl(row.status === "contested" ? row.dispute?.metadata?.evidencePath : row.evidence_path);
          row.responsePhotoUrl = await finance.getOrderEvidenceUrl(row.dispute?.metadata?.responsePhotoPath);
        })).finally(() => {
          if (activeId === id) renderThread(id, { scrollTo: "preserve" });
        });
      }).catch((error) => {
        pending.forEach((messageId) => completionReads.delete(messageId));
        console.warn("[DokeMessages:completion]", error);
      });
    };

    const requestCompletion = async (button) => {
      const conversationId = activeId;
      const conversation = conversations[conversationId];
      const orderId = conversation?.order?.id || conversation?.orderId;
      const finance = window.Doke?.financeRepository;
      if (!orderId || !finance?.requestOrderCompletion) return;
      const confirmed = await window.DokeChatDialog.confirm({
        title: "Marcar como concluído",
        text: "O cliente vai conferir o serviço e aprovar para liberar o pagamento.",
        confirmText: "Marcar como concluído"
      });
      if (!confirmed) return;
      button.disabled = true;
      try {
        const result = await finance.requestOrderCompletion(orderId);
        if (result.body) {
          conversations[conversationId]?.messages.push({ id: result.completion.message_id, text: result.body, type: "completion_request", mine: true, createdAt: result.completion.requested_at });
        }
        if (activeId === conversationId) renderThread(conversationId, { scrollTo: "end" });
        showCopyToast("Conclusão enviada ao cliente.");
      } catch (error) {
        console.warn("[DokeMessages:requestCompletion]", error);
        button.disabled = false;
        showCopyToast("Não foi possível marcar como concluído. Recarregue e confira se há cobrança em aberto.");
      }
    };

    const evidenceField = (label) => `<label class="doke-upload-card doke-chat-dialog__upload" data-upload-idle="Toque para escolher uma foto"><input type="file" accept="image/jpeg,image/png,image/webp" data-evidence-file><span>${label} (opcional)</span><small data-upload-status aria-live="polite">Toque para escolher uma foto</small></label>`;

    const pendingCompletionCommands = new Set();
    // Envia a foto, se houver, e só então grava a decisão do cliente.
    const settleCompletion = async (button, orderId, file, decide, successText) => {
      const conversationId = activeId;
      const finance = window.Doke.financeRepository;
      if (pendingCompletionCommands.has(orderId)) return false;
      pendingCompletionCommands.add(orderId);
      // Indicador de carregamento padrão dos botões; o outro botão do cartão também fica travado.
      button.closest(".message-bubble__charge-actions")?.querySelectorAll("button").forEach((item) => { item.disabled = true; });
      button.setAttribute("aria-busy", "true");
      try {
        const photoPath = file ? await finance.uploadOrderEvidence(orderId, file) : "";
        const status = await decide(finance, photoPath);
        // O cartão muda direto para o novo estado; a contestação é relida para trazer o texto.
        completionRows.forEach((row, messageId) => {
          if (row && String(row.order_id) === String(orderId)) {
            completionRows.set(messageId, {
              ...row,
              status: status === "completed" ? "approved" : "contested",
              rating: status === "completed" ? row.rating || 0 : row.rating,
              readAt: status === "completed" ? Date.now() : 0
            });
          }
        });
        syncConversationOrderStatus(conversations[conversationId], { ...conversations[conversationId].order, status });
        if (activeId === conversationId) renderThread(conversationId, { scrollTo: "preserve" });
        showCopyToast(successText);
        if (photoPath && status === "completed") {
          void finance.getOrderEvidenceUrl(photoPath).then((photoUrl) => {
            completionRows.forEach((row) => {
              if (row && String(row.order_id) === String(orderId)) row.photoUrl = photoUrl;
            });
            if (activeId === conversationId) renderThread(conversationId, { scrollTo: "preserve" });
          }).catch(() => {});
        }
        return true;
      } catch (error) {
        console.warn("[DokeMessages:settleCompletion]", error);
        completionRows.clear();
        renderThread(activeId, { scrollTo: "preserve" });
        showCopyToast(/foto/i.test(error?.message || "") ? error.message : "Não foi possível concluir. Recarregue a conversa e tente novamente.");
        return false;
      } finally {
        pendingCompletionCommands.delete(orderId);
      }
    };

    const reviewOrder = async (orderId) => {
      const conversationId = activeId;
      if (!orderId || !window.DokeReview) return;
      try {
        const administrative = Boolean(getAdministrativeOutcome(conversations[conversationId])
          || conversations[conversationId]?.messages.some(isInstitutionalDecision));
        const sent = await window.DokeReview.ask(orderId, { administrative });
        if (sent && administrative) administrativeReviewRatings.set(String(orderId), sent.rating);
        completionRows.forEach((row) => {
          if (row && sent && String(row.order_id) === sent.orderId) row.rating = sent.rating;
        });
        if (activeId === conversationId) renderThread(conversationId, { scrollTo: "preserve" });
      } catch (error) {
        console.warn("[DokeMessages:review]", error);
        showCopyToast("Não foi possível enviar a avaliação. Tente novamente.");
      }
    };

    const approveCompletion = async (button, message) => {
      const conversation = conversations[activeId];
      const orderId = conversation?.order?.id || conversation?.orderId;
      const cents = Number(message?.[VERIFIED_QUOTE]?.cents) || 0;
      if (!orderId || !cents || !window.Doke?.financeRepository?.approveOrderCompletion) return;
      const form = await window.DokeChatDialog.open({
        title: "Aprovar e liberar",
        confirmText: "Aprovar",
        bodyHtml: `<p class="doke-chat-dialog__empty">${escapeHtml(message.amount)} vai para o profissional. Essa ação não pode ser desfeita.</p>${evidenceField("Foto do resultado")}`,
        collect: (dialog) => ({ file: dialog.querySelector("[data-evidence-file]").files[0] || null })
      });
      if (!form) return;
      const confirmed = await settleCompletion(button, orderId, form.file, async (finance, photoPath) => {
        await finance.approveOrderCompletion(orderId, cents, photoPath);
        return "completed";
      }, "Serviço aprovado. Pagamento liberado.");
      // Logo depois de aprovar é quando a pessoa mais avalia.
      if (confirmed) await reviewOrder(orderId);
    };

    const CONTEST_REASONS = [
      ["O serviço não foi realizado", "Serviço não realizado"],
      ["O serviço ficou incompleto", "Serviço incompleto"],
      ["A qualidade não corresponde ao combinado", "Resultado diferente do combinado"],
      ["O serviço causou danos", "Outro motivo"],
      ["Houve cobrança não combinada", "Outro motivo"],
      ["Outro problema", "Outro motivo"]
    ];
    const contestCompletion = async (button) => {
      const conversation = conversations[activeId];
      const orderId = conversation?.order?.id || conversation?.orderId;
      if (!orderId || !window.Doke?.financeRepository?.contestOrderCompletion) return;
      const picked = await window.DokeChatDialog.chooseOne({ title: "O que aconteceu com o serviço?", options: CONTEST_REASONS.map(([label]) => ({ id: label, label })) });
      const reason = CONTEST_REASONS.find(([label]) => label === picked)?.[1];
      if (!reason) return;
      let description = "";
      let file = null;
      // Repete a janela enquanto a descrição for curta, sem perder o que foi escrito.
      for (let warning = ""; description.length < 10; warning = "Descreva com pelo menos 10 caracteres.") {
        const form = await window.DokeChatDialog.open({
          title: picked,
          confirmText: "Enviar",
          bodyHtml: `<p class="doke-chat-dialog__empty">${escapeHtml(warning || "Conte o que aconteceu. O valor continua protegido.")}</p><textarea class="doke-chat-dialog__text" rows="4" maxlength="2000" aria-label="O que aconteceu">${escapeHtml(description)}</textarea>${evidenceField("Foto do problema")}${file ? `<p class="doke-chat-dialog__empty">Foto já escolhida: ${escapeHtml(file.name)}</p>` : ""}`,
          collect: (dialog) => ({
            description: dialog.querySelector("textarea").value.trim(),
            file: dialog.querySelector("[data-evidence-file]").files[0] || null
          })
        });
        if (!form) return;
        ({ description } = form);
        file = form.file || file;
      }
      if (reason === "Outro motivo" && picked !== "Outro problema") description = `${picked}. ${description}`.slice(0, 2000);
      await settleCompletion(button, orderId, file, async (finance, photoPath) => {
        await finance.contestOrderCompletion(orderId, reason, description, photoPath);
        return "disputed";
      }, "Problema enviado. O valor continua protegido.");
    };

    const acceptContest = async (button) => {
      const conversation = conversations[activeId];
      const orderId = conversation?.order?.id || conversation?.orderId;
      if (!orderId || !window.Doke?.financeRepository?.acceptContest) return;
      if (!await window.DokeChatDialog.confirm({ title: "Aceitar?", text: "O valor volta para o cliente. Não dá para desfazer.", confirmText: "Aceitar" })) return;
      const done = await settleCompletion(button, orderId, null, async (finance) => {
        await finance.acceptContest(orderId);
        return "cancelled";
      }, "O valor voltou para o cliente.");
      // Relê o registro: a contestação mudou de estado no servidor.
      if (done) { completionRows.clear(); renderThread(activeId, { scrollTo: "preserve" }); }
    };

    const respondContest = async (button) => {
      const conversation = conversations[activeId];
      const orderId = conversation?.order?.id || conversation?.orderId;
      if (!orderId || !window.Doke?.financeRepository?.respondContest) return;
      let response = "";
      let file = null;
      for (let warning = ""; response.length < 10; warning = "Escreva pelo menos 10 caracteres.") {
        const form = await window.DokeChatDialog.open({
          title: "Por que não aceita?",
          confirmText: "Enviar",
          bodyHtml: `<p class="doke-chat-dialog__empty">${escapeHtml(warning || "Conte o seu lado. A resposta só pode ser enviada uma vez.")}</p><textarea class="doke-chat-dialog__text" rows="4" maxlength="2000" aria-label="Sua resposta">${escapeHtml(response)}</textarea>${evidenceField("Foto do serviço")}${file ? `<p class="doke-chat-dialog__empty">Foto já escolhida: ${escapeHtml(file.name)}</p>` : ""}`,
          collect: (dialog) => ({
            response: dialog.querySelector("textarea").value.trim(),
            file: dialog.querySelector("[data-evidence-file]").files[0] || null
          })
        });
        if (!form) return;
        ({ response } = form);
        file = form.file || file;
      }
      await settleCompletion(button, orderId, file, async (finance, photoPath) => {
        await finance.respondContest(orderId, response, photoPath);
        return "disputed";
      }, "Resposta enviada ao cliente.");
    };

    // Na abertura, a conversa só aparece quando valores e item chegaram: nada de um pedaço de cada vez.
    const revealedThreads = new Set();
    const revealTimers = new Map();
    const isThreadSettling = (id, conversation) => {
      const orderId = String(conversation.order?.id || conversation.orderId || "");
      return chargeReads.size > 0 || completionReads.size > 0 || productOrderSearches.has(id)
        || Boolean(orderId) && [...proposalOrders].some(([key, known]) => key.startsWith(orderId + ":") && !known.resolved);
    };

    const renderThread = (id, options = {}) => {
      const conversation = conversations[id];
      syncThreadDispute(id, conversation);
      showServerProposalCard(id, conversation);
      showServerChargeCards(id, conversation);
      showCompletionCards(id, conversation);
      if (!conversation || !threadBody) {
        renderEmptyThread();
        return;
      }
      root.dataset.messagesThreadState = "selected";
      const isSameThread = activeId === id;
      reconcileMessageDeliveries(id, conversation);
      ensureAttachmentUrls(id);
      const previousScrollTop = threadBody.scrollTop;
      const { openOnMobile = false } = options;
      let scrollTo = resolveThreadScroll(options.scrollTo, isSameThread, isThreadAtEnd());
      if (contactPanel && contactPanel.dataset.contactConversation !== String(id)) closeContactPanel();
      activeId = id;
      // No celular, a conversa só conta como lida quando a tela dela está aberta; só aparecer na lista não basta.
      const threadIsVisible = !isCompactThreadViewport() || openOnMobile || root.dataset.messagesMode === "thread";
      if (threadIsVisible && getConversationPrefs(id).unread) conversationPreferencesApi()?.update(id, { unread: false });
      // Ler a conversa também lê os avisos dela.
      if (threadIsVisible && (!isSameThread || conversation.unread)) {
        window.Doke?.repositories?.notifications?.markAllAsRead?.({ conversationId: id });
      }
      if (conversation.unread && threadIsVisible) {
        conversation.unread = 0;
        window.Doke?.services?.messages?.markAsRead?.(id)?.catch?.((error) => console.warn("[DokeMessages:markAsRead]", error));
      }
      syncThreadActionAvailability(conversation);
      if (!isSameThread) clearSelection();
      if (!isSameThread) clearReplyPreview();
      refreshConversationItems().forEach((item) => {
        const current = item.dataset.messageId === id;
        item.classList.toggle("is-active", current);
        if (current) item.setAttribute("aria-current", "true");
        else item.removeAttribute("aria-current");
      });
      if (threadAvatar) {
        threadAvatar.hidden = false;
        if (conversation.avatarUrl) {
          const photo = document.createElement("img");
          photo.src = conversation.avatarUrl;
          photo.alt = "";
          photo.decoding = "async";
          threadAvatar.replaceChildren(photo);
        } else {
          threadAvatar.textContent = getConversationInitials(conversation.name);
        }
      }
      if (threadName) threadName.textContent = conversation.name;
      // Foto e nome abrem o perfil; o resto do cabeçalho continua abrindo os dados da conversa.
      const peerProfileUrl = getPeerProfileUrl(conversation);
      [threadAvatar, threadName].forEach((node) => {
        if (!node) return;
        if (peerProfileUrl) node.dataset.profileUrl = peerProfileUrl;
        else delete node.dataset.profileUrl;
      });
      // O serviço diz de qual pedido é a conversa antes de pagar ou aprovar.
      const hasOrderContext = conversation.group === "orders" || Boolean(conversation.orderId || conversation.order?.id);
      const productOrder = hasOrderContext ? null : getProductOrder(id);
      if (threadLastSeen) threadLastSeen.textContent = getConversationServiceLabel(conversation) || productOrder?.name || conversation.lastSeen;
      syncChargeActionVisibility(conversation);
      syncComposerLock(conversation);
      const reviewOrderId = String(conversation.order?.id || conversation.orderId || "");
      if (reviewOrderId && !isProfessionalConversationView(conversation) && window.DokeReview &&
          conversation.messages.some((message) => isInstitutionalDecision(message) || isLegacyDisputeDecision(message))
          && !administrativeReviewRatings.has(reviewOrderId)) {
        administrativeReviewRatings.set(reviewOrderId, null);
        window.DokeReview.load([reviewOrderId]).then((ratings) => {
          administrativeReviewRatings.set(reviewOrderId, ratings.get(reviewOrderId) || 0);
          if (activeId === id) renderThread(id, { scrollTo: "preserve" });
        }).catch((error) => console.warn("[DokeMessages:administrativeReview]", error));
      }
      if (threadEmpty) {
        threadEmpty.hidden = hasOrderContext || Boolean(productOrder) || productOrderSearches.has(id) || conversation.messages.length !== 0;
        if (!threadEmpty.hidden) setThreadEmptyCopy("Nenhuma mensagem", "Envie a primeira mensagem.");
      }
      if (threadBody) threadBody.hidden = !hasOrderContext && !productOrder && conversation.messages.length === 0;
      const activeInitials = getConversationInitials(conversation.name);
      conversation.messages.forEach(ensureMessageAdvancedState);
      const renderedMessages = conversation.messages.map((message, index, messages) => ({
        ...message,
        originalIndex: index,
        groupStart: !window.DokeMessageAuthor || window.DokeMessageAuthor.startsGroup(messages, index, 300000),
        resolvedAuthor: resolveThreadMessageAuthor(message, conversation)
      })).filter((message) => !conversation.proposalDuplicateIds?.has(message.id) && messageMatchesAdvancedFilter(message));
      const renderDisputeNotice = (title, text, decision = false) => `
        <section class="message-row--institutional message-bubble__charge doke-card" aria-label="${decision ? "Decisão da Kontrat" : title}">
          <div class="message-bubble__charge-content">
            <strong>Kontrat · ${title}</strong>
            <p class="message-bubble__charge-text">${escapeHtml(text)}</p>
          </div>
          <div class="message-bubble__charge-actions">
            <button class="message-bubble__charge-pay doke-btn doke-btn--ghost" type="button" data-messages-open-order-detail>Ver detalhes</button>
            ${decision && administrativeReviewRatings.get(reviewOrderId) === 0 && !isProfessionalConversationView(conversation) ? '<button class="message-bubble__charge-pay doke-btn doke-btn--primary" type="button" data-message-review>Avaliar</button>' : ''}
          </div>
        </section>`;
      const activeDispute = getConversationDisputePresentation(conversation);
      const hasDecision = conversation.messages.some(isInstitutionalDecision);
      const isLine = (message) => isDisputeEvent(message) || isFinancialMessage(conversation, message);
      const currentMessage = getCurrentOrderMessage(conversation);
      const currentIndex = conversation.messages.indexOf(currentMessage);
      const currentPresentation = currentMessage ? getFinancialCardPresentation(conversation, currentMessage) : null;
      const reviewPending = administrativeReviewRatings.get(reviewOrderId) === 0 && !isProfessionalConversationView(conversation);
      if (currentPresentation) {
        const progress = getProgressAction(conversation);
        const closed = Boolean(getAdministrativeOutcome(conversation));
        // Com mais de um pagamento, o valor de um só cartão não é o total devolvido ou protegido.
        currentPresentation.amount = !currentMessage[VERIFIED_QUOTE]?.completion && (closed || activeDispute)
          && conversation.messages.filter((message) => message[VERIFIED_QUOTE]?.paid).length > 1 ? "" : currentMessage.amount;
        if (progress.note) currentPresentation.note = progress.note;
        currentPresentation.actionHtml = progress.html + currentPresentation.actionHtml;
        if (closed && reviewPending) currentPresentation.actionHtml += '<button class="message-bubble__charge-pay doke-btn doke-btn--primary" type="button" data-message-review>Avaliar</button>';
      }
      // Quando falta uma decisão desta pessoa, o cartão fica no fim da conversa, à vista.
      const needsViewer = Boolean(currentPresentation && !currentPresentation.passive && !currentPresentation.actionHtml.includes("data-message-review"));
      const lastEventIndex = conversation.messages.reduce((last, message, index) => isLine(message) ? index : last, -1);
      const cardAfter = needsViewer ? conversation.messages.length - 1 : lastEventIndex;
      const cardMoved = currentIndex >= 0 && cardAfter > currentIndex;
      // Sem cartão de pagamento, a contestação ocupa o lugar dele, também uma vez só.
      const disputeOnly = !currentMessage && (activeDispute || conversation.messages.some(isDisputeEvent));
      const disputeCard = !disputeOnly ? "" : getAdministrativeOutcome(conversation)
        ? renderDisputeNotice("Análise encerrada", getAdministrativeOutcome(conversation).text, true)
        : renderDisputeNotice("Problema em análise", getDisputeResponseText(activeDispute?.dispute)
          ? `O profissional respondeu: ${getDisputeResponseText(activeDispute.dispute)}` : "O pagamento fica protegido até a decisão.");
      const loadingProposal = usesVersionedProposalApproval() && getOrderStatus(conversation) === "quoted"
        && !conversation.messages.some((message) => message.serverProposal && message[VERIFIED_QUOTE])
        && !proposalOrders.get(`${reviewOrderId}:quoted`)?.resolved;
      const proposalStatus = loadingProposal ? '<section class="message-row--institutional message-bubble__charge doke-card" role="status">Carregando proposta…</section>' : "";
      const lockMessage = getConversationLockMessage(conversation);
      const lockTitle = isOrderDeclined(conversation) ? getClosedOrderNotice(conversation).title : "Aguardando aceite do profissional";
      const threadItems = renderedMessages.flatMap((message) => message.originalIndex === currentIndex && !cardMoved
        ? [{ ...message, isCurrentCard: true }] : [message]);
      if (cardMoved && renderedMessages.some((message) => message.originalIndex === currentIndex)) {
        const next = threadItems.findIndex((message) => message.originalIndex > cardAfter);
        const card = { ...renderedMessages.find((message) => message.originalIndex === currentIndex), groupStart: true, isCurrentCard: true, isMoved: true };
        threadItems.splice(next < 0 ? threadItems.length : next, 0, card);
      }
      const tocandoAudio = window.DokeChatAudio.captureState(threadBody);
      // Lido pelos avisos da tela: não se avisa sobre a conversa que já está aberta.
      threadBody.dataset.openConversation = String(id || '');
      const attachProductActions = () => productOrder?.actions(threadBody.querySelector('[data-messages-product-actions]'), () => {
        productOrders.delete(id);
        syncProductConversations();
        if (activeId === id) renderThread(id, { scrollTo: "preserve" });
      });
      threadBody.dataset.openOrder = String(conversation.order?.id || conversation.orderId || '');
      if (!revealedThreads.has(id)) {
        if (isThreadSettling(id, conversation) && threadSkeleton()) {
          threadBody.hidden = false;
          if (threadEmpty) threadEmpty.hidden = true;
          threadBody.innerHTML = threadSkeleton();
          // Se uma leitura falhar, a conversa aparece do jeito que der.
          if (!revealTimers.has(id)) revealTimers.set(id, window.setTimeout(() => {
            revealedThreads.add(id);
            if (activeId === id && root.isConnected) renderThread(id, { scrollTo: "end" });
          }, 6000));
          if (isCompactThreadViewport()) setCompactThreadOpen(openOnMobile || root.dataset.messagesMode === "thread");
          return;
        }
        revealedThreads.add(id);
        window.clearTimeout(revealTimers.get(id));
        scrollTo = "end";
      }
      threadBody.innerHTML = (hasOrderContext ? renderLinkedOrderContext(conversation, Boolean(currentMessage)) : productOrder ? renderProductOrderContext(productOrder) : "") + (lockMessage && !currentMessage ? `
        <section class="messages-thread-lock${isOrderDeclined(conversation) ? " messages-thread-lock--declined" : ""}" data-messages-thread-lock aria-live="polite">
          <strong>${escapeHtml(lockTitle)}</strong>
          <p>${escapeHtml(lockMessage)}</p>
        </section>
      ` : "") + proposalStatus + threadItems.map((message) => {
        if (!message.isCurrentCard && isLine(message)) {
          if (isLegacyDisputeDecision(message) && hasDecision) return "";
          return `<p class="message-event" data-message-index="${message.originalIndex}">${escapeHtml(getOrderEventLine(conversation, message))}</p>`;
        }
        return `
        <article class="message-row${message.mine ? " message-row--me" : ""}${isFinancialMessage(conversation, message) ? " message-row--charge" : ""}${message.groupStart ? " is-message-group-start" : " is-message-group-continuation"}" data-message-index="${message.originalIndex}">
          <div class="message-bubble doke-selectable-card${message.mine ? " message-bubble--me" : ""}${message.type === "image" ? " message-bubble--image-only" : ""}${isFinancialMessage(conversation, message) ? " message-bubble--charge" : ""}${message.pinned ? " is-message-pinned" : ""}${selectedMessageIndexes.has(message.originalIndex) ? " is-selected" : ""}" data-message-bubble data-message-index="${message.originalIndex}" role="${message.deliveryState ? 'group' : 'option'}" tabindex="0" ${message.deliveryState ? 'aria-label="Mensagem enviada por você"' : `aria-selected="${selectedMessageIndexes.has(message.originalIndex) ? "true" : "false"}"`}>
            ${window.DokeChatMenu.triggerMarkup()}
            <div class="message-bubble__meta">
              <span class="sr-only">${escapeHtml(message.mine ? "Você" : message.resolvedAuthor.name)}</span>
              ${message.isMoved ? "" : `<span>${message.time}</span>${renderMessageReceipt(message)}`}
            </div>
            ${message.replyTo ? `
            <div class="message-bubble__reply${message.mine ? " message-bubble__reply--me" : ""}">
              <strong>${escapeHtml(message.replyTo.author)}</strong>
              <span>${escapeHtml(String(message.replyTo.text || "").slice(0, 72))}</span>
            </div>` : ""}
            ${message.forwardedFrom ? `<div class="message-bubble__forwarded">Encaminhada de ${escapeHtml(message.forwardedFrom)}</div>` : ""}
            ${message.type === "audio" ? `<div class="message-bubble__voice">${renderMessageAuthorAvatar(message.resolvedAuthor, message.mine ? "" : getPeerProfileUrl(conversation))}${window.DokeChatAudio.markup({ key: message.originalIndex, hasSource: Boolean(message.attachment?.path), ready: Boolean(message.attachment?.url), url: message.attachment?.url || "", seconds: Number(message.attachment?.duration) || 0, durationLabel: message.duration || "00:00", speed: message.speed || "1x" })}</div>` : message.type === "image" ? renderMessageImageAttachment(message) : message.type === "attachment" ? renderMessageFileAttachment(message) : `<p>${escapeHtml(message.text)}</p>`}
            ${renderMessageDelivery(message)}
            ${(message.pinned || message.editedAt) ? `<div class="message-bubble__flags">${message.pinned ? `<span class="message-bubble__flag"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/></svg>Fixada</span>` : ""}${message.editedAt ? `<span class="message-bubble__flag">Editada</span>` : ""}</div>` : ""}
            ${renderMessageThreadLink(message, message.originalIndex)}
          </div>
          ${renderMessageReactions(message, message.originalIndex)}
        </article>
      `;
      }).join("") + disputeCard;
      window.DokeChatAudio.restoreState(threadBody, tocandoAudio, audioPlayerOptions);
      attachProductActions();
      renderPinnedBanner(conversation);
      const bubble = currentMessage && threadBody.querySelector(`.message-bubble[data-message-index="${currentIndex}"]`);
      if (bubble) {
        const paragraph = bubble.querySelector("p");
        if (paragraph) paragraph.remove();
        const chargeCard = document.createElement("div");
        chargeCard.className = "message-bubble__charge doke-card doke-message-card";
        chargeCard.dataset.domainCard = "message";
        const chargeActionClass = currentPresentation.passive
          ? 'message-bubble__charge-actions message-bubble__charge-actions--passive'
          : 'message-bubble__charge-actions';
        chargeCard.innerHTML = `
          <div class="message-bubble__charge-topline">
            <span class="message-bubble__charge-label">${escapeHtml(currentPresentation.label || currentPresentation.kicker || 'Pagamento')}</span>
            <span class="message-bubble__charge-status message-bubble__charge-status--${currentPresentation.state} doke-badge">${currentPresentation.status}</span>
          </div>
          <div class="message-bubble__charge-main">
            ${currentPresentation.completionIcon ? '<span class="message-bubble__charge-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"></path></svg></span>' : ''}
            <div class="message-bubble__charge-content">
              ${currentPresentation.heading || currentPresentation.amount ? `<strong class="message-bubble__charge-value">${escapeHtml(currentPresentation.heading || currentPresentation.amount)}</strong>` : ""}
              ${currentPresentation.text ? `<p class="message-bubble__charge-text">${escapeHtml(currentPresentation.text)}</p>` : ""}
            </div>
          </div>
          ${currentPresentation.details.length ? `<p class="message-bubble__charge-details">${currentPresentation.details.map(escapeHtml).join('<br>')}</p>` : ''}
          ${currentPresentation.note || currentPresentation.actionHtml ? `<div class="${chargeActionClass}">
            ${currentPresentation.note ? `<span class="message-bubble__charge-note">${escapeHtml(currentPresentation.note)}</span>` : ""}
            ${currentPresentation.actionHtml}
          </div>` : ""}
        `;
        bubble.appendChild(chargeCard);
      }
      syncSelectionBar();
      refreshConversationCards();
      if (isCompactThreadViewport()) {
        setCompactThreadOpen(openOnMobile || root.dataset.messagesMode === "thread");
      }

      window.requestAnimationFrame(() => {
        // Veio de "Pedir um ajuste" em Pedidos: a mensagem já começa escrita.
        if (requestedOrderId && window.sessionStorage.getItem("kontrat:pedir-ajuste") === requestedOrderId && !composerInput?.disabled) {
          window.sessionStorage.removeItem("kontrat:pedir-ajuste");
          startAdjustMessage();
        }
        if (!threadBody) return;
        if (scrollTo === "end") {
          threadPinnedToEnd = true;
          scrollThreadToBottom(false);
          return;
        }
        threadBody.scrollTop = previousScrollTop;
      });
    };

    const formatAudioTime = (totalSeconds) => {
      const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
      const seconds = String(totalSeconds % 60).padStart(2, "0");
      return `${minutes}:${seconds}`;
    };

    const stopAudioDraft = () => {
      if (!audioDraftTimer) return;
      window.clearInterval(audioDraftTimer);
      audioDraftTimer = null;
    };

    let audioRecorder = null;
    let audioStream = null;
    let audioChunks = [];
    let audioStarting = false;
    const AUDIO_MAX_SECONDS = 300;
    const AUDIO_RECORDING_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

    const releaseAudioStream = () => {
      audioStream?.getTracks().forEach((track) => track.stop());
      audioStream = null;
    };

    const discardAudioRecording = () => {
      const recorder = audioRecorder;
      audioRecorder = null;
      audioChunks = [];
      if (recorder && recorder.state !== "inactive") {
        try { recorder.stop(); } catch (error) { /* gravador já encerrado */ }
      }
      releaseAudioStream();
    };

    const finishAudioRecording = () => new Promise((resolve) => {
      const recorder = audioRecorder;
      if (!recorder) { resolve(null); return; }
      const done = () => {
        const type = String(recorder.mimeType || "audio/webm").split(";")[0];
        const blob = new Blob(audioChunks, { type });
        audioRecorder = null;
        audioChunks = [];
        releaseAudioStream();
        resolve(blob.size ? { blob, type } : null);
      };
      if (recorder.state === "inactive") { done(); return; }
      recorder.addEventListener("stop", done, { once: true });
      recorder.stop();
    });

    const resetAudioDraft = () => {
      discardAudioRecording();
      stopAudioDraft();
      audioDraftSeconds = 0;
      if (audioTime) audioTime.textContent = "00:00";
      audioDraft?.setAttribute("hidden", "");
      updateComposerDraftState();
      audioButton?.classList.remove("is-recording");
      audioButton?.setAttribute("aria-pressed", "false");
    };

    const startAudioDraft = async () => {
      if (!audioDraft) return;
      if (usesServerMessages()) {
        if (audioStarting) return;
        if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
          showCopyToast("Este navegador não permite gravar áudio.");
          return;
        }
        audioStarting = true;
        try {
          audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const mimeType = AUDIO_RECORDING_TYPES.find((type) => window.MediaRecorder.isTypeSupported?.(type)) || "";
          audioChunks = [];
          audioRecorder = new MediaRecorder(audioStream, mimeType ? { mimeType } : undefined);
          audioRecorder.addEventListener("dataavailable", (event) => { if (event.data?.size) audioChunks.push(event.data); });
          audioRecorder.start();
        } catch (error) {
          discardAudioRecording();
          showCopyToast("Não foi possível usar o microfone. Permita o acesso e tente de novo.");
          return;
        } finally {
          audioStarting = false;
        }
      }
      audioDraft.removeAttribute("hidden");
      updateComposerDraftState();
      audioButton?.classList.add("is-recording");
      audioButton?.setAttribute("aria-pressed", "true");
      if (audioTime) audioTime.textContent = formatAudioTime(audioDraftSeconds);
      stopAudioDraft();
      audioDraftTimer = window.setInterval(() => {
        audioDraftSeconds += 1;
        if (audioTime) audioTime.textContent = formatAudioTime(audioDraftSeconds);
        if (audioRecorder && audioDraftSeconds >= AUDIO_MAX_SECONDS) {
          stopAudioDraft();
          if (audioRecorder.state !== "inactive") audioRecorder.stop();
          showCopyToast("Limite de 5 minutos atingido. Envie ou cancele o áudio.");
        }
      }, 1000);
    };

    const resetImageDraft = () => {
      imageDraftSrc = "";
      imageDraftFile = null;
      if (imageDraftObjectUrl) URL.revokeObjectURL(imageDraftObjectUrl);
      imageDraftObjectUrl = "";
      if (imagePreview) {
        imagePreview.src = "";
        imagePreview.hidden = true;
      }
      filePreview?.setAttribute("hidden", "");
      if (attachmentDraftTitle) attachmentDraftTitle.textContent = "Anexo pronto para envio";
      if (attachmentDraftMeta) attachmentDraftMeta.textContent = "Preview do anexo";
      imageDraft?.setAttribute("hidden", "");
      updateComposerDraftState();
      if (imageInput) imageInput.value = "";
    };

    // A mensagem respondida fica marcada na conversa enquanto a resposta está pendente.
    const markReplyTarget = () => {
      threadBody?.querySelectorAll(".message-row.is-reply-target").forEach((row) => row.classList.remove("is-reply-target"));
      const index = replyToMessage ? conversations[activeId]?.messages?.indexOf(replyToMessage) : -1;
      if (index >= 0) threadBody?.querySelector(`.message-row[data-message-index="${index}"]`)?.classList.add("is-reply-target");
    };

    const clearReplyPreview = () => {
      replyToMessage = null;
      markReplyTarget();
      replyPreview?.setAttribute("hidden", "");
      updateComposerDraftState();
      if (replyAuthor) replyAuthor.textContent = "Respondendo";
      if (replyText) replyText.textContent = "";
    };

    const setReplyPreview = (message) => {
      replyToMessage = message;
      markReplyTarget();
      if (replyAuthor) replyAuthor.textContent = `Respondendo a ${message.author}`;
      if (replyText) replyText.textContent = String(message.text || "").slice(0, 72);
      replyPreview?.removeAttribute("hidden");
      updateComposerDraftState();
      composerInput?.focus();
    };

    let contactPanel = null;

    // Os dados abrem no lugar da conversa; o que fica por baixo sai do foco até voltar.
    const closeContactPanel = () => {
      if (!contactPanel) return;
      contactPanel.parentElement?.querySelectorAll(":scope > [inert]").forEach((node) => node.removeAttribute("inert"));
      contactPanel.remove();
      contactPanel = null;
    };

    const renderContactFile = (file, index) => {
      const url = String(file.downloadUrl || file.url || "");
      const safe = /^(https:|blob:|data:image\/)/i.test(url);
      const preview = file.image && safe
        ? `<img src="${escapeHtml(file.url || url)}" alt="">`
        : `<span class="orders-detail-attachment__icon" aria-hidden="true">${escapeHtml((file.name.split(".").pop() || "ARQ").slice(0, 4).toUpperCase())}</span>`;
      const content = `<span class="orders-detail-attachment__preview">${preview}</span><span class="orders-detail-attachment__copy"><strong>${escapeHtml(file.name)}</strong></span>`;
      if (!safe) return `<article class="orders-detail-attachment">${content}<span class="orders-detail-attachment__action">Sem prévia</span></article>`;
      return file.image
        ? `<button class="orders-detail-attachment" type="button" data-contact-image="${index}">${content}<span class="orders-detail-attachment__action">Ver</span></button>`
        : `<a class="orders-detail-attachment" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" download="${escapeHtml(file.name)}">${content}<span class="orders-detail-attachment__action">Baixar</span></a>`;
    };

    const openContactPanel = () => {
      const conversation = conversations[activeId];
      if (!conversation) return;
      closeContactPanel();
      const profileUrl = getPeerProfileUrl(conversation);
      const hasOrder = Boolean(conversation.orderId || conversation.order?.id);
      const service = getConversationServiceLabel(conversation) || "Pedido de serviço";
      const status = getConversationDisputePresentation(conversation)?.label || conversation.order?.statusLabel || "";
      const files = collectConversationFiles(conversation.messages).map((file) => ({ ...file, ...applyCachedAttachmentUrls(file) }));
      const photo = conversation.avatarUrl
        ? `<img src="${escapeHtml(conversation.avatarUrl)}" alt="">`
        : escapeHtml(getConversationInitials(conversation.name));
      const thread = root.querySelector("[data-messages-thread]");
      if (!thread) return;
      const panel = document.createElement("div");
      panel.className = "messages-contact-panel";
      panel.dataset.contactConversation = activeId;
      panel.setAttribute("role", "region");
      panel.setAttribute("aria-labelledby", "messages-contact-title");
      panel.innerHTML = `
          <header class="messages-contact-panel__bar">
            <button class="doke-icon-btn doke-icon-btn--flat" type="button" data-contact-close aria-label="Voltar para a conversa"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6.5-5 5 5 5"></path></svg></button>
            <strong>Dados da conversa</strong>
          </header>
          <section class="orders-detail-content" tabindex="-1">
            <header class="orders-detail-drawer__header messages-contact-panel__identity">
              <span class="message-author-avatar doke-avatar messages-contact-panel__photo"${profileLinkAttributes(profileUrl, conversation.name)}>${photo}</span>
              <h2 class="orders-detail-drawer__title" id="messages-contact-title"${profileUrl ? ` data-profile-url="${escapeHtml(profileUrl)}"` : ""}>${escapeHtml(conversation.name)}</h2>
              <p class="orders-detail-drawer__subtitle">${conversation.peerRole === "client" ? "Cliente" : "Profissional"}</p>
              ${profileUrl ? `<button class="doke-btn doke-btn--tonal doke-btn--sm" type="button" data-contact-profile>Ver perfil</button>` : ""}
            </header>
            <div class="orders-detail-page__body">
              ${hasOrder ? `<section class="orders-detail-section messages-contact-panel__order">
                <div><strong>${escapeHtml(service)}</strong>${status ? `<span>${escapeHtml(status)}</span>` : ""}</div>
                <button class="doke-btn doke-btn--tonal doke-btn--sm" type="button" data-contact-order>Ver pedido</button>
              </section>` : ""}
              <section class="orders-detail-section">
                <span class="orders-detail-section__eyebrow">Fotos e arquivos${files.length ? ` (${files.length})` : ""}</span>
                <div class="orders-detail-attachments">${files.length ? files.map(renderContactFile).join("") : `<p class="orders-detail-attachment__status">Nenhuma foto ou arquivo ainda.</p>`}</div>
              </section>
              <section class="orders-detail-section">
                <button class="doke-btn doke-btn--tonal" type="button" data-contact-search>Buscar na conversa</button>
              </section>
            </div>
          </section>`;
      panel.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        closeContactPanel();
        threadContact?.focus();
      });
      panel.addEventListener("click", (event) => {
        if (event.target.closest("[data-contact-close]")) return closeContactPanel();
        const image = event.target.closest("[data-contact-image]");
        if (image) {
          const file = files[Number(image.dataset.contactImage)];
          return openLightbox(file.url || file.downloadUrl, file.name);
        }
        if (event.target.closest("[data-contact-profile]")) {
          closeContactPanel();
          return typeof window.DokeNavigate === "function" ? window.DokeNavigate(profileUrl) : window.location.assign(profileUrl);
        }
        if (event.target.closest("[data-contact-order]")) {
          closeContactPanel();
          return openMessagesOrderDetail(threadContact);
        }
        if (event.target.closest("[data-contact-search]")) {
          closeContactPanel();
          const search = root.querySelector("[data-messages-advanced-search]");
          if (search) {
            search.hidden = false;
            window.setTimeout(() => search.querySelector("[data-messages-advanced-query]")?.focus(), 20);
          }
        }
      });
      Array.from(thread.children).forEach((node) => node.setAttribute("inert", ""));
      thread.appendChild(panel);
      contactPanel = panel;
      panel.querySelector("[data-contact-close]").focus({ preventScroll: true });
    };

    const threadContact = root.querySelector("[data-thread-contact]");
    threadContact?.addEventListener("click", openContactPanel);
    threadContact?.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      openContactPanel();
    });
    addRouteCleanup(closeContactPanel);

    const openLightbox = (src, alt) => {
      if (!lightbox || !lightboxImage || !src) return;
      lightboxImage.src = src;
      lightboxImage.alt = alt || "Imagem ampliada";
      if (typeof lightbox.showModal === "function") {
        if (!lightbox.open) lightbox.showModal();
      } else {
        lightbox.setAttribute("open", "");
      }
    };

    const closeLightbox = () => {
      if (!lightbox) return;
      if (typeof lightbox.close === "function" && lightbox.open) {
        lightbox.close();
      } else {
        lightbox.removeAttribute("open");
      }
      if (lightboxImage) {
        lightboxImage.src = "";
        lightboxImage.alt = "Imagem ampliada";
      }
    };

    const openChargeModal = () => {
      if (!chargeModal) return;
      const conversation = conversations[activeId];
      const actionKind = getFinancialActionKind(conversation);
      if (!actionKind) return;
      const isCharge = actionKind === "charge";
      chargeModal.dataset.financialAction = actionKind;
      const eyebrow = chargeModal.querySelector(".charge-modal__eyebrow");
      const eyebrowTextNode = eyebrow ? Array.from(eyebrow.childNodes).find((node) => node.nodeType === 3) : null;
      if (eyebrowTextNode) eyebrowTextNode.nodeValue = isCharge ? "Cobrança" : "Proposta";
      const title = chargeModal.querySelector(".doke-financial-modal__title");
      const description = chargeModal.querySelector(".surface-modal__intro p");
      const amountLabel = chargeModal.querySelector(".charge-modal__field > span");
      const submit = chargeForm?.querySelector('[type="submit"]');
      const close = chargeModal.querySelector("[data-charge-cancel][aria-label]");
      if (title) title.textContent = isCharge ? "Nova cobrança" : "Nova proposta";
      if (description) description.textContent = isCharge
        ? "Cobre um valor adicional deste pedido."
        : "Formalize o valor para aprovação do cliente.";
      if (amountLabel) amountLabel.textContent = isCharge ? "Valor da cobrança" : "Valor da proposta";
      if (submit) {
        submit.textContent = isCharge ? "Enviar cobrança" : "Enviar proposta";
        submit.dataset.actionLoadingLabel = isCharge ? "Enviando cobrança" : "Enviando proposta";
      }
      if (close) close.setAttribute("aria-label", isCharge ? "Fechar cobrança" : "Fechar proposta");
      // Só a cobrança extra tem descrição; só a proposta tem os itens do orçamento.
      chargeModal.querySelector("[data-charge-description-field]").hidden = !isCharge;
      chargeModal.querySelectorAll("[data-proposal-field]").forEach((field) => { field.hidden = isCharge; });
      chargeModal.querySelectorAll("[data-charge-description], [data-proposal-included], [data-proposal-days], [data-proposal-excluded]").forEach((input) => { input.value = ""; });
      if (chargeAmountInput) chargeAmountInput.value = "";
      // Na navegação interna o seletor entra depois da varredura inicial; sem isto fica o nativo do navegador.
      window.DokeLiteSelect?.enhance(chargeInstallments);
      if (typeof chargeModal.showModal === "function") {
        if (!chargeModal.open) chargeModal.showModal();
      } else {
        chargeModal.setAttribute("open", "");
      }
      chargeAmountInput?.focus();
      chargeAmountInput?.select();
    };

    const closeChargeModal = () => {
      if (!chargeModal) return;
      if (typeof chargeModal.close === "function" && chargeModal.open) {
        chargeModal.close();
      } else {
        chargeModal.removeAttribute("open");
      }
    };


    const setCompletionPanel = (panelName) => {
      completionPanels.forEach((panel) => {
        panel.hidden = panel.dataset.messageCompletionPanel !== panelName;
      });
      const success = panelName === 'success';
      const title = completionModal.querySelector('#messages-completion-title');
      title.textContent = success ? 'Pedido finalizado' : 'Confirmar conclusão';
      completionModal.setAttribute('aria-describedby', success
        ? 'messages-completion-success-description' : 'messages-completion-description');
      if (success && completionModal.open) title.focus({ preventScroll: true });
    };

    const setCompletionText = (selector, value) => {
      document.querySelectorAll(selector).forEach((node) => {
        node.textContent = value || '';
      });
    };

    const getCompletionOrderCode = (order = {}) => {
      const code = order.code || order.orderCode || order.number;
      if (code) return String(code).startsWith('#') ? String(code) : `#${code}`;
      const id = String(order.id || order.orderId || '').trim();
      return id ? `#${id}` : '#DK';
    };

    const populateCompletionModal = (conversation, message) => {
      const order = conversation?.order || {};
      const serviceTitle = order.serviceTitle || order.title || 'Pedido de serviço';
      const providerName = order.professionalName || order.providerName || conversation?.name || "Profissional";
      const amount = message?.amount || order.amount || order.budget || 'R$ 0,00';
      const orderCode = getCompletionOrderCode(order);

      setCompletionText('[data-completion-service-title]', serviceTitle);
      setCompletionText('[data-completion-provider-name]', providerName);
      setCompletionText('[data-completion-amount]', amount);
      setCompletionText('[data-completion-order-code]', orderCode);
      if (completionNote) completionNote.value = '';
      if (completionConfirm) completionConfirm.checked = true;
      if (completionError) {
        completionError.textContent = 'Confirme que o serviço foi concluído para continuar.';
        completionError.hidden = true;
      }
    };

    const showCompletionSurface = (focusTarget) => {
      completionModal.showModal();
      document.body.classList.add('messages-completion-modal-open');
      completionOverlay = window.Doke?.overlayExperience?.open({
        id: 'messages-order-completion',
        root: completionModal,
        surface: completionModal.querySelector('.doke-system-dialog__surface'),
        trigger: pendingCompletion?.trigger,
        initialFocus: () => focusTarget,
        onRequestClose: () => closeCompletionModal()
      });
      focusTarget?.focus({ preventScroll: true });
    };

    const hideCompletionSurface = () => {
      if (completionModal?.open) completionModal.close();
      completionOverlay?.close({ restoreFocus: false });
      completionOverlay = null;
      document.body.classList.remove('messages-completion-modal-open');
    };

    const restoreCompletionFocus = (context) => {
      if (!context || drawerController.signal.aborted || context.conversationId !== activeId || !root.isConnected) return;
      if (context.trigger?.isConnected && !context.trigger.disabled && context.trigger.getClientRects().length) {
        context.trigger.focus({ preventScroll: true });
        return;
      }
      const messages = conversations[activeId]?.messages || [];
      const index = messages.findIndex((message) => (message.id || message.messageId) === context.messageId);
      const bubble = index < 0 ? null : threadBody?.querySelector(`[data-message-bubble][data-message-index="${index}"]`);
      const target = bubble?.querySelector('[data-message-complete], [data-message-review]') || bubble || threadContact;
      target?.focus({ preventScroll: true });
    };

    const openCompletionModal = (index, message, trigger) => {
      const conversation = conversations[activeId];
      if (!completionModal || !conversation || !message) return false;
      if (pendingCompletion) return true;
      pendingCompletion = { conversationId: activeId, messageIndex: index, messageId: message.id || message.messageId, trigger };
      populateCompletionModal(conversation, message);
      setCompletionPanel('confirm');
      showCompletionSurface(completionConfirm);
      return true;
    };

    const closeCompletionModal = () => {
      if (!pendingCompletion || completionSubmit?.disabled) return;
      const context = pendingCompletion;
      pendingCompletion = null;
      hideCompletionSurface();
      restoreCompletionFocus(context);
    };
    addRouteCleanup(() => {
      pendingCompletion = null;
      hideCompletionSurface();
    });

    const requestChargeCompletion = (conversationId, messageIndex) => {
      const conversation = conversations[conversationId];
      const currentMessage = conversation?.messages?.[messageIndex];
      const orderId = conversation?.order?.id || conversation?.orderId || "";
      const paymentService = window.Doke?.services?.payments;
      if (!conversation || !currentMessage || !isChargeMessage(conversation, currentMessage)) {
        return Promise.reject(new Error('Cobrança não encontrada.'));
      }
      if (!orderId || typeof paymentService?.requestCompletion !== 'function') {
        return Promise.reject(new Error('Não foi possível concluir agora. Recarregue a página e tente de novo.'));
      }

      return paymentService.requestCompletion(orderId, {
        conversationId,
        messageId: currentMessage.id || currentMessage.messageId || '',
        chargeMessageId: currentMessage.id || currentMessage.messageId || ''
      }).then((result) => {
        if (result?.conversation) conversations[conversationId] = result.conversation;
        else if (result?.order) syncConversationOrderStatus(conversation, result.order);
        renderThread(conversationId, { scrollTo: 'preserve' });
        return result?.charge || getActualChargeMessage(conversations[conversationId] || conversation) || currentMessage;
      });
    };

    const completeChargeMessage = (conversationId, messageIndex) => {
      const conversation = conversations[conversationId];
      const currentMessage = conversation?.messages?.[messageIndex];
      const orderId = conversation?.order?.id || conversation?.orderId || "";
      const paymentService = window.Doke?.services?.payments;
      if (!conversation || !currentMessage || !isChargeMessage(conversation, currentMessage)) {
        return Promise.reject(new Error('Cobrança não encontrada.'));
      }
      if (!orderId || typeof paymentService?.confirmCompletion !== 'function') {
        return Promise.reject(new Error('Não foi possível concluir agora. Recarregue a página e tente de novo.'));
      }

      return paymentService.confirmCompletion(orderId, {
        conversationId,
        messageId: currentMessage.id || currentMessage.messageId || '',
        chargeMessageId: currentMessage.id || currentMessage.messageId || '',
        completionNote: completionNote?.value?.trim() || ''
      }).then((result) => {
        if (result?.conversation) conversations[conversationId] = result.conversation;
        else if (result?.order) syncConversationOrderStatus(conversation, result.order);
        renderThread(conversationId, { scrollTo: 'end' });
        return result?.charge || getActualChargeMessage(conversations[conversationId] || conversation) || currentMessage;
      });
    };

    const closeThreadCallMenu = () => {
      threadCallMenu?.setAttribute("hidden", "");
      threadCallToggle?.setAttribute("aria-expanded", "false");
    };

    const closeThreadMoreMenu = () => {
      threadMoreMenu?.setAttribute("hidden", "");
      threadMoreToggle?.setAttribute("aria-expanded", "false");
    };

    const toggleThreadCallMenu = () => {
      if (!threadCallMenu || !threadCallToggle) return;
      const willOpen = threadCallMenu.hidden;
      closeThreadMoreMenu();
      threadCallMenu.hidden = !willOpen;
      threadCallToggle.setAttribute("aria-expanded", willOpen ? "true" : "false");
    };

    const toggleThreadMoreMenu = () => {
      if (!threadMoreMenu || !threadMoreToggle) return;
      const willOpen = threadMoreMenu.hidden;
      closeThreadCallMenu();
      threadMoreMenu.hidden = !willOpen;
      threadMoreToggle.setAttribute("aria-expanded", willOpen ? "true" : "false");
    };

    const startThreadCall = (type = "audio") => {
      const label = type === "video" ? "Videochamada iniciada" : "Ligação iniciada";
      showCopyToast(label);
      closeThreadCallMenu();
    };

    const setChatFocusMode = (isFocused) => {
      const mode = isFocused ? "focus" : "split";
      root.dataset.chatMode = mode;
      document.body.classList.toggle("messages-chat-is-focused", isFocused);
      chatFocusToggle?.setAttribute("aria-pressed", isFocused ? "true" : "false");
      chatFocusToggle?.setAttribute("aria-label", isFocused ? "Recolher conversa" : "Expandir conversa");
      chatFocusToggle?.setAttribute("title", isFocused ? "Recolher conversa" : "Expandir conversa");
      if (chatFocusLabel) chatFocusLabel.textContent = isFocused ? "Mostrar conversas" : "Expandir conversa";
    };

    const toggleChatFocusMode = () => {
      setChatFocusMode(root.dataset.chatMode !== "focus");
      closeThreadCallMenu();
      closeThreadMoreMenu();
    };

    // Lista: fixadas no topo, ícones de fixada/silenciada e retorno automático de arquivadas e excluídas.
    const FLAG_ICONS = {
      pinned: window.DokeChatMenu?.icons?.pin || "",
      muted: window.DokeChatMenu?.icons?.mute || ""
    };
    const syncConversationListPresentation = () => {
      const items = refreshConversationItems().filter((item) => item.isConnected);
      items.forEach((item) => {
        const id = item.dataset.messageId;
        const prefs = getConversationPrefs(id);
        if (item.dataset.listOrder === undefined) {
          const siblings = Array.from(item.parentElement?.children || []).filter((node) => node.matches?.(".message-item"));
          const position = siblings.indexOf(item);
          const previous = siblings[position - 1];
          const next = siblings[position + 1];
          const order = previous && previous.dataset.listOrder !== undefined ? Number(previous.dataset.listOrder) + 0.001
            : next && next.dataset.listOrder !== undefined ? Number(next.dataset.listOrder) - 0.001 : position;
          item.dataset.listOrder = String(order);
        }
        const pinned = prefs.pinned === true;
        const muted = isConversationMuted(id);
        item.classList.toggle("is-pinned", pinned);
        item.classList.toggle("is-muted", muted);
        const signature = `${pinned ? "p" : ""}${muted ? "m" : ""}`;
        if (item.dataset.flagSignature !== signature) {
          item.dataset.flagSignature = signature;
          let flags = item.querySelector(".message-item__flags");
          if (!flags && signature) {
            flags = document.createElement("span");
            flags.className = "message-item__flags";
            flags.setAttribute("aria-hidden", "true");
            item.querySelector(".message-item__line")?.appendChild(flags);
          }
          if (flags) flags.innerHTML = `${pinned ? FLAG_ICONS.pinned : ""}${muted ? FLAG_ICONS.muted : ""}`;
        }
      });
      const groups = new Map();
      items.forEach((item) => {
        if (!item.parentElement) return;
        if (!groups.has(item.parentElement)) groups.set(item.parentElement, []);
        groups.get(item.parentElement).push(item);
      });
      groups.forEach((current, parent) => {
        const sorted = current.slice().sort((a, b) =>
          (Number(b.classList.contains("is-pinned")) - Number(a.classList.contains("is-pinned"))) ||
          (getConversationActivity(conversations[b.dataset.messageId]) - getConversationActivity(conversations[a.dataset.messageId])) ||
          a.dataset.messageId.localeCompare(b.dataset.messageId));
        if (sorted.every((item, index) => item === current[index])) return;
        const tail = current[current.length - 1].nextSibling;
        sorted.forEach((item) => parent.insertBefore(item, tail));
      });
    };

    const syncVisibility = () => {
      const query = getSearchQuery();
      let visibleCount = 0;
      const items = refreshConversationItems();
      // Conversa sem pedido de serviço que apareceu agora pode ser de um produto ou aluguel.
      const unknown = items.map((item) => item.dataset.messageId)
        .filter((id) => !checkedConversations.has(id) && conversations[id] && conversations[id].group !== "orders");
      if (unknown.length && window.DokeSupabase?.getClient() && window.KontratProductOrders) {
        unknown.forEach((id) => checkedConversations.add(id));
        syncProductConversations();
      }
      items.forEach((item) => {
        labelItemConversation(item);
        const conversation = conversations[item.dataset.messageId];
        // Arquivada volta para a lista quando chega mensagem nova, salvo se estiver silenciada.
        const itemPrefs = conversation ? getConversationPrefs(item.dataset.messageId) : {};
        if (itemPrefs.archived && (conversation.messages?.length || 0) > Number(itemPrefs.archivedCount || 0) && !isConversationMuted(item.dataset.messageId)) {
          conversationPreferencesApi()?.update(item.dataset.messageId, { archived: false, archivedCount: 0 });
        }
        const notDeleted = item.dataset.deleted !== "true";
        const matchesFilter = matchesConversationFilter(conversation, item.dataset.messageId);
        const visible = notDeleted && matchesFilter && (!query || normalize(item.textContent).includes(query));
        item.hidden = !visible;
        if (!visible && selectedConversationIds.has(item.dataset.messageId)) {
          selectedConversationIds.delete(item.dataset.messageId);
        }
        if (visible) visibleCount += 1;
      });
      const hasVisibleConversation = visibleCount !== 0;
      root.classList.toggle("messages-app--empty-results", !hasVisibleConversation);
      if (emptyState) {
        if (!hasVisibleConversation && (!hydration || hydration.canShowEmpty())) {
          const isSearching = query.length > 0;
          const isFiltered = selectedFilterKeys.size > 0;
          const title = isSearching ? "Nenhuma conversa encontrada" : isFiltered ? "Nenhuma conversa neste filtro" : "Você ainda não tem conversas";
          const description = isSearching ? "Tente outro termo ou limpe a busca para ver suas conversas." : isFiltered ? "Altere ou limpe os filtros para ver suas conversas." : "Elas aparecem aqui quando você pede ou recebe um orçamento.";
          const titleNode = emptyState.querySelector(".messages-empty__title");
          const descriptionNode = emptyState.querySelector(".messages-empty__text");
          if (titleNode && titleNode.textContent !== title) titleNode.textContent = title;
          if (descriptionNode && descriptionNode.textContent !== description) descriptionNode.textContent = description;
          if (emptyState.getAttribute("aria-label") !== title) emptyState.setAttribute("aria-label", title);
        }
        if (hydration && !hydration.canShowEmpty()) {
          root.classList.remove("messages-app--empty-results");
          hydration.syncEmpty({ hasItems: true });
        } else if (hydration) {
          hydration.syncEmpty({ hasItems: hasVisibleConversation });
        } else {
          emptyState.hidden = hasVisibleConversation;
          emptyState.setAttribute('aria-hidden', hasVisibleConversation ? 'true' : 'false');
        }
      }
      syncConversationListPresentation();
      syncCounts();
      updateConversationSelectionUI();
      syncHeaderControls();
    };

    searchForms.forEach((form) => form.addEventListener("submit", (event) => {
      event.preventDefault();
      syncVisibility();
    }));

    // O "X" só existe quando há texto para limpar.
    const searchClearButtons = Array.from(root.querySelectorAll("[data-messages-search-clear]"));
    const syncSearchClear = () => {
      const empty = !searchInputs.some((input) => input.value);
      searchClearButtons.forEach((button) => { button.hidden = empty; });
    };

    searchInputs.forEach((input) => input.addEventListener("input", () => {
      const value = input.value;
      searchInputs.forEach((node) => {
        if (node !== input) node.value = value;
      });
      syncSearchClear();
      syncVisibility();
    }));

    searchClearButtons.forEach((button) => button.addEventListener("click", () => {
      searchInputs.forEach((node) => { node.value = ""; });
      syncSearchClear();
      syncVisibility();
      button.closest("form")?.querySelector("[data-messages-search-input]")?.focus();
    }));

    searchCloseButtons.forEach((button) => button.addEventListener("click", () => {
      setSearchExpanded(false);
    }));

    searchToggleButtons.forEach((button) => button.addEventListener("click", () => {
      const willOpen = !root.classList.contains("is-search-open");
      setSearchExpanded(willOpen);
      if (willOpen) {
        window.setTimeout(() => getVisibleSearchInput()?.focus(), 20);
      }
      closeFiltersPanel();
      closeSelectPanel();
      syncHeaderControls();
    }));

    filterToggles.forEach((toggle) => toggle.addEventListener("click", () => {
      const panelOpen = filterPanels.some((panel) => !panel.hidden);
      if (panelOpen) {
        closeFiltersPanel();
        syncHeaderControls();
        return;
      }
      openFiltersPanel();
    }));

    desktopFilterToggle?.addEventListener("click", () => {
      const panelOpen = Boolean(desktopFiltersPanel && !desktopFiltersPanel.hidden);
      if (panelOpen) {
        closeFiltersPanel();
        syncHeaderControls();
        return;
      }
      openFiltersPanel();
    });

    archiveToggles.forEach((toggle) => toggle.addEventListener("click", () => {
      closeSelectPanel();
      setSearchExpanded(false);
      toggleFilterKey("archived");
    }));

    filterButtons.forEach((button) => button.addEventListener("click", () => {
      toggleFilterKey(button.dataset.messagesFilter || "all");
    }));

    clearFilterButtons.forEach((clearFilterButton) => clearFilterButton.addEventListener("click", () => {
      selectedFilterKeys.clear();
      syncFilterButtons();
      syncVisibility();
      closeFiltersPanel();
      syncHeaderControls();
    }));

    selectToggles.forEach((toggle) => toggle.addEventListener("click", () => {
      const panelOpen = isMobileViewport() ? Boolean(mobileSelectPanel && !mobileSelectPanel.hidden) : Boolean(desktopSelectPanel && !desktopSelectPanel.hidden);
      if (panelOpen) {
        closeSelectPanel();
        syncHeaderControls();
        return;
      }
      openSelectPanel();
    }));

    document.addEventListener("doke:mobile-shell-action", (event) => {
      if (!isMobileViewport()) return;
      const action = event?.detail?.action;
      if (action === "search") {
        const willOpen = !root.classList.contains("is-search-open");
        setSearchExpanded(willOpen);
        closeFiltersPanel();
        closeSelectPanel({ preserveSelectionMode: true });
        syncHeaderControls();
        if (willOpen) window.setTimeout(() => getVisibleSearchInput()?.focus(), 20);
        return;
      }
      if (action === "filters") {
        const panelOpen = Boolean((mobileFiltersPanel || desktopFiltersPanel) && !(mobileFiltersPanel || desktopFiltersPanel).hidden);
        if (panelOpen) {
          closeFiltersPanel();
        } else {
          openFiltersPanel();
        }
        syncHeaderControls();
        return;
      }
      if (action === "select") {
        if (selectionMode) {
          closeSelectPanel();
        } else {
          openSelectPanel();
        }
        syncHeaderControls();
      }
    });

    desktopSelectToggle?.addEventListener("click", () => {
      const panelOpen = Boolean(desktopSelectPanel && !desktopSelectPanel.hidden);
      if (panelOpen) {
        closeSelectPanel();
        syncHeaderControls();
        return;
      }
      openSelectPanel();
    });

    selectModeButtons.forEach((button) => button.addEventListener("click", () => {
      const mode = button.dataset.messagesSelectMode;
      openSelectPanel();
      if (mode === "all") {
        selectedConversationIds = new Set(items.filter((item) => !item.hidden && item.dataset.deleted !== "true").map((item) => item.dataset.messageId));
      } else {
        selectedConversationIds.clear();
      }
      updateConversationSelectionUI();
      syncHeaderControls();
    }));

    archiveConversationButtons.forEach((button) => button.addEventListener("click", () => {
      if (!selectedConversationIds.size) return;
      selectedConversationIds.forEach((id) => {
        if (conversations[id]) conversationPreferencesApi()?.update(id, { archived: true, archivedCount: conversations[id].messages?.length || 0 });
      });
      selectedConversationIds.clear();
      updateConversationSelectionUI();
      syncVisibility();
      syncHeaderControls();
    }));

    clearSelectedButtons.forEach((button) => button.addEventListener("click", () => {
      selectedConversationIds.clear();
      updateConversationSelectionUI();
      syncHeaderControls();
    }));

    resetSearchButton?.addEventListener("click", () => {
      searchInputs.forEach((node) => { node.value = ""; });
      syncSearchClear();
      selectedFilterKeys.clear();
      syncFilterButtons();
      syncVisibility();
      syncHeaderControls();
    });

    const handleOrderActionClick = (event) => {
      const confirmButton = event.target.closest('[data-messages-confirm-completion]');
      if (confirmButton && root.contains(confirmButton)) {
        const completion = getCompletionNotice(conversations[activeId]);
        if (completion) approveCompletion(confirmButton, completion);
        return;
      }
      const disputeButton = event.target.closest("[data-messages-open-dispute]");
      if (disputeButton && root.contains(disputeButton)) {
        event.preventDefault();
        const conversation = conversations[activeId];
        if (!getPaidOrderActions(conversation).canReport) return;
        if (getCompletionNotice(conversation)) {
          contestCompletion(disputeButton);
          return;
        }
        requestIssueReport(conversation, null, disputeButton, drawerController.signal).then((report) => {
          if (report) return refreshAuthorizedConversationSurface({ preferRequested: true });
        }).catch((error) => showCopyToast(error?.message || "Não foi possível abrir a contestação."));
        return;
      }
      const acceptOrderButton = event.target.closest("[data-messages-accept-order]");
      const declineOrderButton = event.target.closest("[data-messages-decline-order]");
      const cancelOrderButton = event.target.closest("[data-messages-cancel-order]");
      const approveProposalButton = event.target.closest("[data-messages-approve-proposal]");
      const proposalButton = event.target.closest("[data-messages-proposal-action]");
      const chargeActionButton = event.target.closest("[data-messages-charge-action]");
      const financialActionButton = proposalButton || chargeActionButton;
      const completeButton = event.target.closest("[data-messages-complete-order]");
      if (completeButton && root.contains(completeButton)) {
        event.preventDefault();
        event.stopPropagation();
        requestCompletion(completeButton);
        return;
      }
      if (financialActionButton && root.contains(financialActionButton)) {
        event.preventDefault();
        event.stopPropagation();
        const conversation = conversations[activeId];
        const actionKind = getFinancialActionKind(conversation);
        if (!actionKind) {
          renderThread(activeId, { scrollTo: "preserve" });
          showCopyToast("Esta ação financeira não está disponível no estado atual do pedido.");
          return;
        }
        openChargeModal();
        return;
      }

      if (cancelOrderButton && root.contains(cancelOrderButton)) {
        event.preventDefault();
        event.stopPropagation();
        cancelActiveOrderBeforePayment(cancelOrderButton);
        return;
      }

      if (approveProposalButton && root.contains(approveProposalButton)) {
        event.preventDefault();
        event.stopPropagation();
        payActiveProposal();
        return;
      }

      if ((acceptOrderButton || declineOrderButton) && root.contains(acceptOrderButton || declineOrderButton)) {
        event.preventDefault();
        event.stopPropagation();
        const conversation = conversations[activeId];
        const orderId = conversation?.order?.id || conversation?.orderId;
        const ordersService = window.Doke?.services?.orders;
        const nextStatus = acceptOrderButton ? "accepted" : "cancelled";
        if (!orderId || !ordersService) return;
        if (!canTransitionConversationOrder(conversation, nextStatus)) {
          renderThread(activeId, { scrollTo: "preserve" });
          showCopyToast("Esta ação não é permitida no estado atual do pedido.");
          return;
        }

        if (acceptOrderButton) {
          acceptOrderButton.disabled = true;
          acceptOrderButton.textContent = "Aceitando...";
          ordersService.accept(orderId).then((order) => {
            if (conversation) {
              syncConversationOrderStatus(conversation, order);
              conversation.lastSeen = order?.statusLabel || "Conversa liberada";
              conversation.lastMessage = order?.statusLabel || "Conversa liberada";
            }
            renderThread(activeId, { scrollTo: "end" });
          }).catch((error) => {
            acceptOrderButton.disabled = false;
            acceptOrderButton.textContent = "Aceitar pedido";
            showCopyToast(error?.message || "Não foi possível aceitar o pedido.");
          });
          return;
        }

        const proposalRejection = !isProfessionalConversationView(conversation) && getOrderStatus(conversation) === 'quoted';
        if (proposalRejection) {
          rejectActiveProposal(declineOrderButton);
          return;
        }
        requestDeclineReason("decline").then((reason) => {
          if (!reason || !reason.trim()) return;
          if (!canTransitionConversationOrder(conversation, "cancelled")) {
            renderThread(activeId, { scrollTo: "preserve" });
            showCopyToast("Este pedido já não pode ser recusado.");
            return;
          }

          declineOrderButton.disabled = true;
          declineOrderButton.textContent = "Recusando...";
          const declineTask = ordersService.decline(orderId, reason.trim());
          declineTask.then((order) => {
            if (conversation) {
              syncConversationOrderStatus(conversation, order);
              conversation.order = Object.assign({}, conversation.order || {}, { refusalReason: reason.trim() });
              conversation.lastSeen = order?.statusLabel || "Pedido recusado";
              conversation.lastMessage = order?.statusLabel || "Pedido recusado";
            }
            renderThread(activeId, { scrollTo: "end" });
          }).catch((error) => {
            declineOrderButton.disabled = false;
            declineOrderButton.textContent = "Recusar";
            showCopyToast(error?.message || "Não foi possível recusar o pedido.");
          });
        });
        return;
      }

      const detailButton = event.target.closest("[data-messages-open-order-detail]");
      if (!detailButton || !root.contains(detailButton)) return;
      event.preventDefault();
      event.stopPropagation();
      openMessagesOrderDetail(detailButton);
    };
    root.addEventListener("click", handleOrderActionClick);
    addRouteCleanup(() => root.removeEventListener("click", handleOrderActionClick));

    addRouteCleanup(() => {
      closeMessagesOrderDetail({ restoreFocus: false });
      document.querySelector("[data-messages-order-detail-layer]")?.remove();
    });

    const toggleConversationSelectedByItem = (item) => {
      const id = item?.dataset.messageId;
      if (!id || item.dataset.deleted === "true") return;
      if (selectedConversationIds.has(id)) {
        selectedConversationIds.delete(id);
      } else {
        selectedConversationIds.add(id);
      }
      updateConversationSelectionUI();
      syncHeaderControls();
    };

    messagesList?.addEventListener("click", (event) => {
      const item = event.target.closest(".message-item[data-message-id]");
      if (!item || !messagesList.contains(item)) return;
      const id = item.dataset.messageId;
      if (!id || item.dataset.deleted === "true") return;
      if (selectionMode) {
        toggleConversationSelectedByItem(item);
        return;
      }
      setCompactThreadOpen(true);
      renderThread(id, { scrollTo: "end", openOnMobile: true });
    });

    messagesList?.addEventListener("keydown", (event) => {
      const item = event.target.closest(".message-item[data-message-id]");
      if (!item || !messagesList.contains(item)) return;
      if (!selectionMode || (event.key !== " " && event.key !== "Enter")) return;
      event.preventDefault();
      toggleConversationSelectedByItem(item);
    });

    const refreshLocalConversationSurface = ({ preferRequested = false, sourceConversations } = {}) => {
      const previousActiveId = activeId;
      const hydrationResult = hydrateLocalConversations(root, sourceConversations);
      const activeConversationRemoved = Boolean(previousActiveId && !conversations[previousActiveId]);

      if (hydrationResult.scopeChanged) {
        selectedConversationIds.clear();
        selectedMessageIndexes.clear();
        activeId = "";
        renderEmptyThread();
      } else if (activeConversationRemoved) {
        activeId = "";
        renderEmptyThread();
      }

      prepareConversationItems();
      refreshConversationCards();
      syncVisibility();

      const hasActiveConversation = Boolean(activeId && conversations[activeId]);
      // A primeira leitura que termina abre a conversa pedida, mesmo que um aviso tenha trocado a leitura inicial.
      const shouldSelectConversation = !hasActiveConversation && (preferRequested || root.dataset.messagesReady !== "true");

      if (shouldSelectConversation) {
        const nextId = hasDirectThreadRequest ? resolveRequestedConversationId()
          : refreshConversationItems().find((item) => item.dataset.messageId && conversations[item.dataset.messageId])?.dataset.messageId || "";
        if (nextId) {
          ensureLocalConversationCard(root, nextId, conversations[nextId]);
          prepareConversationItems();
          refreshConversationCards();
          syncVisibility();
          renderThread(nextId, { scrollTo: "end", openOnMobile: Boolean(requestedOrderId || requestedConversationId) });
        } else if (hasDirectThreadRequest) {
          renderEmptyThread({ requested: true });
        }
        settleHydration();
        return;
      }

      if (hasActiveConversation) {
        renderThread(activeId, { scrollTo: "preserve", openOnMobile: false });
      }
      settleHydration();
    };

    // Quem chega direto numa conversa vê o esqueleto até ela existir na tela.
    const settleHydration = () => {
      if (!hasDirectThreadRequest || activeId) hydration?.mark('local-conversations');
    };

    hydration?.mark('dom');
    let accountAuthorized = false;
    const bindDocumentLifecycle = (eventName, handler) => {
      document.addEventListener(eventName, handler);
      addRouteCleanup(() => document.removeEventListener(eventName, handler));
    };
    let conversationRefreshVersion = 0;
    // Orders accepted before their conversation existed get it when opened. The
    // server checks participation and status, and returns an existing one as is.
    let requestedConversationAttempted = false;
    const withRequestedOrderConversation = async (service, sourceConversations) => {
      const orders = window.Doke?.services?.orders;
      if (requestedConversationAttempted || !requestedOrderId || !orders?.getById
        || service.getMessagesProviderStatus?.().messagesApiActive !== true
        || sourceConversations.some(matchesRequestedOrder)) return sourceConversations;
      requestedConversationAttempted = true;
      try {
        const order = await orders.getById(requestedOrderId);
        if (!order) return sourceConversations;
        await service.createConversationForOrder(order, {});
        return await service.listConversations({ currentUser: true });
      } catch (error) {
        console.warn('[DokeMessages:openOrderConversation]', error);
        return sourceConversations;
      }
    };
    const refreshAuthorizedConversationSurface = async (options = {}, openingRead = null) => {
      if (!accountAuthorized) return;
      const version = ++conversationRefreshVersion;
      const scope = getConversationScopeKey();
      if (scope !== hydratedConversationScope) {
        itemConversations.clear();
        checkedConversations.clear();
        clearHydratedConversationScope(root);
        activeId = '';
        renderEmptyThread();
      }
      try {
        const service = window.Doke?.services?.messages;
        const read = openingRead || readAuthorizedConversations(service, root.dataset.messagesReady !== 'true');
        // Nomes de produto e aluguel não dependem da resposta de conversas.
        const items = syncProductConversations();
        let sourceConversations = await read;
        if (accountAuthorized && version === conversationRefreshVersion && scope === getConversationScopeKey() && root.isConnected) {
          sourceConversations = await withRequestedOrderConversation(service, sourceConversations);
        }
        if (root.dataset.messagesReady !== 'true') {
          await Promise.race([items, new Promise((done) => window.setTimeout(done, 4000))]);
        }
        if (!accountAuthorized || version !== conversationRefreshVersion || scope !== getConversationScopeKey() || !root.isConnected) return;
        refreshLocalConversationSurface({ ...options, sourceConversations });
        conversationPollSignature = conversationSignature(sourceConversations);
        root.dataset.messagesReady = 'true';
        // Terminou de ler: mesmo sem a conversa pedida, o aviso precisa aparecer.
        hydration?.mark('local-conversations');
      } catch (error) {
        if (version === conversationRefreshVersion && scope === getConversationScopeKey() && root.isConnected) {
          root.dataset.messagesReady = 'false';
          showMessagesInitializationError(root, error, hydration);
        }
      }
    };
    // A leitura periódica também detecta mudanças no pedido sem uma nova mensagem.
    const CONVERSATION_POLL_MS = 8000;
    let conversationPollBusy = false;
    let conversationPollSignature = null;
    let conversationPollPending = false;
    const refreshActiveProposalDecision = async () => {
      const id = activeId;
      const conversation = conversations[id];
      const orderId = conversation?.order?.id || conversation?.orderId;
      if (document.hidden || !orderId || getOrderStatus(conversation) !== "quoted" || !usesVersionedProposalApproval()) return;

      const key = `${orderId}:quoted`;
      const known = proposalOrders.get(key);
      if (!known?.resolved || !known.budgetId || known.decision) return;

      // Approval leaves the order and the conversation unchanged until payment.
      // Only the active unresolved quote needs a fresh decision on each poll.
      const orders = window.Doke?.services?.orders;
      if (typeof orders?.getById !== "function") return;
      const scope = getConversationScopeKey();
      const fresh = await orders.getById(orderId);
      const current = proposalOrders.get(key);
      const decision = fresh?.proposalDecision;
      if (!accountAuthorized || !root.isConnected || activeId !== id || scope !== getConversationScopeKey()
        || current !== known) return;

      if (getOrderStatus({ order: fresh }) === "quoted" && fresh.budgetId !== current.budgetId) {
        proposalOrders.delete(key);
        syncConversationOrderStatus(conversation, fresh);
      } else if (decision?.approvedAt && String(decision.budgetId) === String(current.budgetId)) {
        proposalOrders.set(key, { ...current, decision });
      } else {
        return;
      }
      renderThread(id, { scrollTo: "preserve" });
    };
    const conversationSignature = (list) => (Array.isArray(list) ? list : []).map((item) => {
      const messages = Array.isArray(item?.messages) ? item.messages : [];
      const last = messages[messages.length - 1] || {};
      return [item?.id, messages.length, last.id || "", last.status || "", item?.unread || item?.unreadCount || 0, item?.status || "", item?.order?.status || "", item?.order?.budgetId || item?.order?.budget?.id || ""].join(":");
    }).join("|");
    // announced: o aviso ao vivo já disse que há mensagem nova, então redesenha mesmo sem leitura anterior.
    const pollConversations = async (announced) => {
      if (announced === true && conversationPollBusy) conversationPollPending = true;
      if (conversationPollBusy || !accountAuthorized || !root.isConnected) return;
      if (activeId && !document.hidden) {
        ensureAttachmentUrls(activeId);
        syncThreadDispute(activeId, conversations[activeId], true);
      }
      const service = window.Doke?.services?.messages;
      if (service?.getMessagesProviderStatus?.().messagesApiActive !== true || !service.listConversations) return;
      conversationPollBusy = true;
      const scope = getConversationScopeKey();
      const version = conversationRefreshVersion;
      try {
        const [list] = await Promise.all([
          service.listConversations({ currentUser: true }),
          refreshActiveProposalDecision().catch(() => {})
        ]);
        if (!accountAuthorized || !root.isConnected || scope !== getConversationScopeKey() || version !== conversationRefreshVersion) return;
        const signature = conversationSignature(list);
        if (signature === conversationPollSignature) return;
        const neverLoaded = conversationPollSignature === null && announced !== true;
        conversationPollSignature = signature;
        if (!neverLoaded) {
          refreshLocalConversationSurface({ sourceConversations: list });
          syncProductConversations();
        }
      } catch (error) {
        // Sem conexão agora; a próxima leitura tenta de novo.
      } finally {
        conversationPollBusy = false;
        if (conversationPollPending) {
          conversationPollPending = false;
          pollConversations(true);
        }
      }
    };
    // O aviso de "Nova mensagem" chega ao vivo: lê a conversa na hora. A leitura periódica fica de reserva.
    const readAnnouncedMessage = (event) => {
      if (event.detail?.notification?.type === "message_received") pollConversations(true);
    };
    bindDocumentLifecycle("doke:notification-created", readAnnouncedMessage);
    bindDocumentLifecycle("doke:notification-updated", readAnnouncedMessage);
    const conversationPollTimer = window.setInterval(pollConversations, CONVERSATION_POLL_MS);
    addRouteCleanup(() => window.clearInterval(conversationPollTimer));
    bindDocumentLifecycle("visibilitychange", () => { if (!document.hidden) pollConversations(); });
    const hydrateAuthorizedMessages = async (earlyRead) => {
      const opening = window.DokeMessagesOpening;
      if (!opening?.guard) {
        const error = new Error('Não foi possível confirmar seu acesso. Recarregue a página e tente de novo.');
        showMessagesInitializationError(root, error, hydration);
        return null;
      }

      accountAuthorized = false;
      try {
        let prepared = earlyRead ? await withMessagesAccessTimeout(earlyRead) : null;
        if (!prepared || (prepared.result?.allowed && prepared.scope !== getConversationScopeKey())) {
          prepared = { result: await withMessagesAccessTimeout(opening.guard()) };
        }
        const { result, read } = prepared;
        if (!result?.allowed || !root.isConnected || drawerController.signal.aborted) return result;
        if (result.user?.id !== getCurrentUserId()) return null;
        accountAuthorized = true;
        hydration?.mark('auth');
        await refreshAuthorizedConversationSurface({ preferRequested: true }, read);
        return result;
      } catch (error) {
        accountAuthorized = false;
        if (root.isConnected && !drawerController.signal.aborted) showMessagesInitializationError(root, error, hydration);
        return null;
      }
    };

    let openingAccess = opening;
    let accessTask = null;
    const ensureAuthorizedMessages = () => {
      if (!accessTask) {
        accessTask = hydrateAuthorizedMessages(openingAccess).finally(() => { accessTask = null; });
        openingAccess = null;
      }
      return accessTask;
    };
    ensureAuthorizedMessages();
    bindDocumentLifecycle("doke:auth-session-change", () => {
      if (!accountAuthorized || getConversationScopeKey() !== hydratedConversationScope) ensureAuthorizedMessages();
    });
    bindDocumentLifecycle('doke:message-delivery', (event) => {
      const { conversationId, commandId, state } = event.detail;
      const conversation = conversations[conversationId];
      if (!conversation) return;
      reconcileMessageDeliveries(conversationId, conversation);
      if (state === 'confirmed') {
        const message = conversation.messages.find((item) => item.deliveryCommandId === commandId);
        if (message) publishConversationNotification(conversationId, message, /(^|\s)@[\w.-]+/.test(message.text || '') ? 'mention' : 'message');
      }
      if (activeId === conversationId) {
        const live = root.querySelector('[data-messages-delivery-live]');
        if (live) live.textContent = deliveryLabels[state] || '';
        renderThread(conversationId, { scrollTo: 'preserve' });
      }
    });
    ["doke:order-created", "doke:order-status-changed", "doke:order-reviewed", "doke:message-sent", "doke:message-removed"].forEach((eventName) => {
      bindDocumentLifecycle(eventName, () => refreshAuthorizedConversationSurface({ preferRequested: true }));
    });
    bindDocumentLifecycle('doke:page-hydration-ready', (event) => {
      if (event.detail?.page !== 'mensagens') return;
      syncVisibility();
    });

    // Menu de ações da mensagem: componente compartilhado (chat-message-menu.js).
    // Aqui só dizemos quais ações existem para esta tela e o que cada uma faz.
    const toggleMessageReaction = (message, emoji) => {
      ensureMessageAdvancedState(message);
      const userId = getCurrentUserId() || 'me';
      const users = Array.isArray(message.reactions[emoji]) ? message.reactions[emoji] : [];
      message.reactions[emoji] = users.includes(userId) ? users.filter(id => id !== userId) : users.concat(userId);
      persistAdvancedConversation();
      renderThread(activeId);
    };
    const chatMenu = window.DokeChatMenu.create({
      id: 'mensagens',
      actions: [
        { id: 'reply', label: 'Responder' },
        { id: 'forward', label: 'Encaminhar' },
        { id: 'pin', label: 'Fixar mensagem' },
        { id: 'edit', label: 'Editar' },
        { id: 'history', label: 'Histórico de edição' }
      ],
      reactions: ['👍', '❤️', '😂', '😮', '🙏'],
      describe: ({ index }) => {
        const message = conversations[activeId]?.messages?.[index];
        if (!message) return {};
        const hidden = [];
        if (!message.mine || message.type !== 'text') hidden.push('edit');
        if (!Array.isArray(message.editHistory) || !message.editHistory.length) hidden.push('history');
        return { hidden, labels: { pin: message.pinned ? 'Desfixar mensagem' : 'Fixar mensagem' } };
      },
      onReaction: (emoji, { index }) => {
        const message = conversations[activeId]?.messages?.[index];
        if (message) toggleMessageReaction(message, emoji);
      },
      onAction: async (action, { index }) => {
        const message = conversations[activeId]?.messages?.[index];
        if (!message) return;
        if (action === 'reply') setReplyPreview(message);
        if (action === 'edit' && message.mine && message.type === 'text') {
          const nextText = await window.DokeChatDialog.editMessage({ value: getMessageText(message), time: message.time || '' });
          if (nextText && nextText.trim() && nextText.trim() !== getMessageText(message)) {
            ensureMessageAdvancedState(message);
            message.editHistory.push({ text: getMessageText(message), editedAt: new Date().toLocaleString('pt-BR') });
            message.text = nextText.trim();
            message.editedAt = new Date().toISOString();
            persistAdvancedConversation();
            renderThread(activeId);
          }
        }
        if (action === 'pin') {
          ensureMessageAdvancedState(message);
          message.pinned = !message.pinned;
          message.pinnedAt = message.pinned ? new Date().toISOString() : '';
          persistAdvancedConversation();
          renderThread(activeId);
          showCopyToast(message.pinned ? 'Mensagem fixada' : 'Mensagem desafixada');
        }
        if (action === 'history') {
          const history = Array.isArray(message.editHistory) ? message.editHistory : [];
          window.DokeChatDialog.showEntries({
            title: 'Histórico de edição',
            entries: history.slice().reverse().map((item) => ({ text: item.text || '', meta: item.editedAt || '' })),
            emptyText: 'Nenhuma versão anterior.'
          });
        }
        if (action === 'forward') {
          const targets = Object.entries(conversations).filter(([id]) => id !== activeId);
          const targetId = await window.DokeChatDialog.chooseOne({
            title: 'Encaminhar para',
            options: targets.map(([id, conversation]) => ({ id, label: conversation.name })),
            emptyText: 'Você ainda não tem outra conversa para receber esta mensagem.'
          });
          const target = targets.find(([id]) => id === targetId);
          if (target) {
            const copy = {
              ...message, id: "", senderId: getCurrentUserId(), createdAt: new Date().toISOString(),
              mine: true, author: 'Você', time: 'agora', forwardedFrom: message.mine ? 'Você' : message.author,
              reactions: {}, threadReplies: [], editHistory: []
            };
            target[1].messages.push(copy);
            try {
              await persistConversationMessage(target[0], copy);
              showCopyToast('Mensagem encaminhada');
            } catch (error) {
              showCopyToast(error?.message || 'Não foi possível encaminhar esta mensagem.');
            }
          }
        }
      }
    });
    const closeMessageContextMenu = () => chatMenu.close();
    chatMenu.attach({
      root: threadBody,
      bubbleSelector: '[data-message-bubble]',
      triggerSelector: '[data-chat-menu-trigger]',
      getContext: (bubble) => {
        const index = Number(bubble.dataset.messageIndex ?? -1);
        return conversations[activeId]?.messages?.[index] ? { key: String(index), index } : null;
      },
      isMine: ({ index }) => Boolean(conversations[activeId]?.messages?.[index]?.mine)
    });
    // Menu da conversa: componente compartilhado (chat-message-menu.js), aberto pelo cabeçalho e pela lista.
    const MUTE_OPTIONS = [
      { id: "1h", label: "1 hora", ms: 3600000 },
      { id: "8h", label: "8 horas", ms: 28800000 },
      { id: "1w", label: "1 semana", ms: 604800000 },
      { id: "always", label: "Sempre", ms: -1 }
    ];
    const conversationMenu = window.DokeChatMenu.create({
      id: "mensagens-conversa",
      actions: [
        { id: "profile", label: "Ver perfil" },
        { id: "search", label: "Buscar na conversa" },
        { id: "pin", label: "Fixar conversa" },
        { id: "mute", label: "Silenciar" },
        { id: "unread", label: "Marcar não lida" },
        { id: "archive", label: "Arquivar" },
        { id: "hide", label: "Excluir conversa" }
      ],
      describe: ({ id }) => {
        const conversation = conversations[id];
        const prefs = getConversationPrefs(id);
        const hidden = [];
        if (!getPeerProfileUrl(conversation)) hidden.push("profile");
        if (id !== activeId) hidden.push("search");
        return {
          hidden,
          labels: {
            pin: prefs.pinned ? "Desafixar conversa" : "Fixar conversa",
            mute: isConversationMuted(id) ? "Reativar som" : "Silenciar",
            unread: prefs.unread ? "Marcar lida" : "Marcar não lida",
            archive: prefs.archived ? "Desarquivar" : "Arquivar"
          }
        };
      },
      onAction: async (action, { id }) => {
        const conversation = conversations[id];
        if (!conversation) return;
        const prefs = getConversationPrefs(id);
        const count = conversation.messages?.length || 0;
        if (action === "profile") {
          const url = getPeerProfileUrl(conversation);
          if (url) (typeof window.DokeNavigate === "function" ? window.DokeNavigate(url) : window.location.assign(url));
        }
        if (action === "search") {
          const panel = root.querySelector("[data-messages-advanced-search]");
          if (panel) {
            panel.hidden = !panel.hidden;
            window.setTimeout(() => panel.querySelector("[data-messages-advanced-query]")?.focus(), 20);
          }
        }
        if (action === "pin") {
          updateConversationPrefs(id, { pinned: !prefs.pinned });
          showCopyToast(prefs.pinned ? "Conversa desafixada" : "Conversa fixada no topo");
        }
        if (action === "mute") {
          if (isConversationMuted(id)) {
            updateConversationPrefs(id, { mutedUntil: 0 });
            showCopyToast("Som da conversa reativado");
          } else {
            const choice = await window.DokeChatDialog.chooseOne({ title: "Silenciar por quanto tempo?", options: MUTE_OPTIONS.map(({ id: optionId, label }) => ({ id: optionId, label })) });
            const option = MUTE_OPTIONS.find((item) => item.id === choice);
            if (option) {
              updateConversationPrefs(id, { mutedUntil: option.ms === -1 ? -1 : Date.now() + option.ms });
              showCopyToast("Conversa silenciada");
            }
          }
        }
        if (action === "unread") {
          updateConversationPrefs(id, { unread: !prefs.unread });
        }
        if (action === "archive") {
          updateConversationPrefs(id, { archived: !prefs.archived, archivedCount: prefs.archived ? 0 : count });
          showCopyToast(prefs.archived ? "Conversa desarquivada" : "Conversa arquivada");
        }
        if (action === "hide") {
          const confirmed = await window.DokeChatDialog.confirm({
            title: "Excluir conversa",
            text: "A conversa some só da sua lista e volta se chegar uma mensagem nova. O histórico do outro participante não muda.",
            confirmText: "Excluir"
          });
          if (confirmed) {
            updateConversationPrefs(id, { hiddenCount: Math.max(1, count) });
            showCopyToast("Conversa excluída da sua lista");
          }
        }
      }
    });
    conversationMenu.attach({
      root: messagesList,
      bubbleSelector: ".message-item[data-message-id]",
      triggerSelector: "[data-chat-menu-trigger]",
      getContext: (item) => {
        const id = item.dataset.messageId;
        return id && conversations[id] ? { key: id, id } : null;
      }
    });
    const openConversationMenuFromHeader = () => {
      if (!activeId || !conversations[activeId]) return;
      if (conversationMenu.isOpen()) { conversationMenu.close(); return; }
      conversationMenu.open({ ctx: { key: activeId, id: activeId }, anchor: threadMoreToggle, alignEnd: true });
    };

    // Foto de perfil: abre o perfil da outra pessoa em qualquer lugar da tela de mensagens.
    const openProfileFromAvatar = (event) => {
      const avatar = event.target.closest?.("[data-profile-url]");
      if (!avatar || !root.contains(avatar)) return false;
      event.preventDefault();
      event.stopPropagation();
      const url = avatar.dataset.profileUrl;
      if (url) (typeof window.DokeNavigate === "function" ? window.DokeNavigate(url) : window.location.assign(url));
      return true;
    };
    root.addEventListener("click", openProfileFromAvatar, true);
    root.addEventListener("keydown", (event) => {
      if ((event.key === "Enter" || event.key === " ") && event.target.matches?.("[data-profile-url]")) openProfileFromAvatar(event);
    }, true);

    const openMessageThread = (index) => {
      const panel = document.querySelector('[data-message-thread-panel]');
      const message = conversations[activeId]?.messages?.[index];
      if (!panel || !message) return;
      ensureMessageAdvancedState(message);
      activeThreadMessageIndex = index;
      const list = panel.querySelector('[data-message-thread-list]');
      const summary = panel.querySelector('[data-message-thread-summary]');
      if (summary) summary.textContent = getMessageText(message).slice(0, 72);
      if (list) list.innerHTML = message.threadReplies.length ? message.threadReplies.map(reply => `<article><strong>${escapeHtml(reply.author || 'Você')}</strong><p>${escapeHtml(reply.text || '')}</p><time>${escapeHtml(reply.time || '')}</time></article>`).join('') : '<p class="messages-thread-replies__empty">Nenhuma resposta ainda.</p>';
      panel.hidden = false;
      panel.querySelector('[data-message-thread-input]')?.focus();
    };

    root.querySelector('[data-message-pinned-jump]')?.addEventListener('click', () => {
      const banner = root.querySelector('[data-message-pinned-banner]');
      const index = Number(banner?.dataset.messageIndex || -1);
      if (index >= 0) highlightMessage(index);
    });
    root.querySelector('[data-message-pinned-prev]')?.addEventListener('click', () => movePinnedBanner(-1));
    root.querySelector('[data-message-pinned-next]')?.addEventListener('click', () => movePinnedBanner(1));

    threadBody?.addEventListener('click', (event) => {
      const reaction = event.target.closest('[data-message-reaction]');
      if (reaction) {
        const index = Number(reaction.dataset.messageIndex || -1);
        const message = conversations[activeId]?.messages?.[index];
        if (!message) return;
        ensureMessageAdvancedState(message);
        const emoji = reaction.dataset.messageReaction;
        const userId = getCurrentUserId() || 'me';
        const users = Array.isArray(message.reactions[emoji]) ? message.reactions[emoji] : [];
        message.reactions[emoji] = users.includes(userId) ? users.filter(id => id !== userId) : users.concat(userId);
        persistAdvancedConversation();
        renderThread(activeId);
        return;
      }
      const threadLink = event.target.closest('[data-message-thread-open]');
      if (threadLink) {
        openMessageThread(Number(threadLink.dataset.messageIndex || -1));
      }
    });

    document.querySelector('[data-message-thread-close]')?.addEventListener('click', () => {
      const panel = document.querySelector('[data-message-thread-panel]');
      if (panel) panel.hidden = true;
      activeThreadMessageIndex = -1;
    });
    document.querySelector('[data-message-thread-form]')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const input = event.currentTarget.querySelector('[data-message-thread-input]');
      const value = String(input?.value || '').trim();
      const message = conversations[activeId]?.messages?.[activeThreadMessageIndex];
      if (!value || !message) return;
      ensureMessageAdvancedState(message);
      message.threadReplies.push({ author: 'Você', text: value, time: new Date().toLocaleString('pt-BR') });
      if (input) input.value = '';
      persistAdvancedConversation();
      openMessageThread(activeThreadMessageIndex);
      renderThread(activeId);
    });
    threadBody?.addEventListener("click", (event) => {
      const deliveryAction = event.target.closest('[data-message-delivery-retry], [data-message-delivery-cancel]');
      if (deliveryAction) {
        event.preventDefault();
        const delivery = window.Doke?.services?.messageDelivery;
        if (deliveryAction.hasAttribute('data-message-delivery-cancel')) delivery?.cancel(deliveryAction.dataset.messageDeliveryCancel);
        else delivery?.retry(deliveryAction.dataset.messageDeliveryRetry).catch(() => {});
        composerInput?.focus({ preventScroll: true });
        return;
      }
      const bubble = event.target.closest("[data-message-bubble]");
      if (event.target.closest("[data-audio-track]")) return;
      const playButton = event.target.closest("[data-audio-play]");
      if (playButton) {
        event.preventDefault();
        window.DokeChatAudio.toggle(playButton, audioPlayerOptions);
        return;
      }
      const speedButton = event.target.closest("[data-audio-speed]");
      if (speedButton) {
        event.preventDefault();
        const index = Number(bubble?.dataset.messageIndex || -1);
        const currentMessage = conversations[activeId]?.messages?.[index];
        if (!currentMessage || currentMessage.type !== "audio") return;
        currentMessage.speed = window.DokeChatAudio.cycleSpeed(speedButton);
        return;
      }

      const approveProposalButton = event.target.closest("[data-message-approve-proposal]");
      if (approveProposalButton) {
        event.preventDefault();
        payActiveProposal();
        return;
      }

      const rejectProposalButton = event.target.closest("[data-message-reject-proposal]");
      if (rejectProposalButton) {
        event.preventDefault();
        rejectActiveProposal(rejectProposalButton);
        return;
      }

      const approveCompletionButton = event.target.closest("[data-message-approve-completion]");
      if (approveCompletionButton) {
        event.preventDefault();
        approveCompletion(approveCompletionButton, conversations[activeId]?.messages?.[Number(bubble?.dataset.messageIndex ?? -1)]);
        return;
      }

      const contestCompletionButton = event.target.closest("[data-message-contest-completion]");
      if (contestCompletionButton) {
        event.preventDefault();
        contestCompletion(contestCompletionButton);
        return;
      }

      const respondContestButton = event.target.closest("[data-message-respond-contest]");
      if (respondContestButton) {
        event.preventDefault();
        respondContest(respondContestButton);
        return;
      }
      const acceptContestButton = event.target.closest("[data-message-accept-contest]");
      if (acceptContestButton) {
        event.preventDefault();
        acceptContest(acceptContestButton);
        return;
      }
      if (event.target.closest("[data-message-review]")) {
        event.preventDefault();
        reviewOrder(conversations[activeId]?.order?.id || conversations[activeId]?.orderId);
        return;
      }

      const payApprovedQuoteButton = event.target.closest("[data-message-pay-approved-quote]");
      if (payApprovedQuoteButton) {
        event.preventDefault();
        const message = conversations[activeId]?.messages?.[Number(bubble?.dataset.messageIndex ?? -1)];
        const quote = message?.[VERIFIED_QUOTE];
        if (quote?.approved && !quote.paid && quote.budgetId) openPaymentDialog(message, "quote");
        return;
      }

      const payQuoteButton = event.target.closest("[data-message-pay-quote]");
      if (payQuoteButton) {
        event.preventDefault();
        const quoteMessage = conversations[activeId]?.messages?.[Number(bubble?.dataset.messageIndex ?? -1)];
        if (quoteMessage?.[VERIFIED_QUOTE]?.charge) openPaymentDialog(quoteMessage, "charge");
        else if (quoteMessage?.[VERIFIED_QUOTE]) decideOrPayQuote(quoteMessage);
        return;
      }

      const payButton = event.target.closest("[data-message-pay]");
      if (payButton) {
        event.preventDefault();
        const index = Number(bubble?.dataset.messageIndex || -1);
        const conversation = conversations[activeId];
        const currentMessage = conversation?.messages?.[index];
        if (!currentMessage || !isChargeMessage(conversation, currentMessage)) return;
        confirmChargePayment(currentMessage);
        return;
      }

      const receiptButton = event.target.closest("[data-message-receipt]");
      if (receiptButton) {
        event.preventDefault();
        const conversation = conversations[activeId];
        const currentMessage = conversation?.messages?.[Number(bubble?.dataset.messageIndex ?? -1)];
        if (!currentMessage || !(currentMessage[VERIFIED_QUOTE] || isChargeMessage(conversation, currentMessage))) return;
        openReceiptModal(conversation, currentMessage, receiptButton);
        return;
      }

      const requestCompletionButton = event.target.closest("[data-message-request-completion]");
      if (requestCompletionButton) {
        event.preventDefault();
        const index = Number(bubble?.dataset.messageIndex || -1);
        const conversation = conversations[activeId];
        const currentMessage = conversation?.messages?.[index];
        if (!currentMessage || !isChargeMessage(conversation, currentMessage)) return;
        requestCompletionButton.disabled = true;
        requestCompletionButton.setAttribute('aria-busy', 'true');
        requestChargeCompletion(activeId, index)
          .then(() => showCopyToast('Conclusão solicitada ao cliente.'))
          .catch((error) => {
            showCopyToast(error?.message || 'Não foi possível solicitar a conclusão.');
            renderThread(activeId, { scrollTo: 'preserve' });
          });
        return;
      }

      const completeButton = event.target.closest("[data-message-complete]");
      if (completeButton) {
        event.preventDefault();
        const index = Number(bubble?.dataset.messageIndex || -1);
        const conversation = conversations[activeId];
        const currentMessage = conversation?.messages?.[index];
        if (!currentMessage || !isChargeMessage(conversation, currentMessage)) return;

        if (!openCompletionModal(index, currentMessage, completeButton)) {
          completeButton.disabled = true;
          completeButton.setAttribute('aria-busy', 'true');
          completeButton.textContent = 'Finalizando...';
          completeChargeMessage(activeId, index)
            .then(() => showCopyToast('Pedido concluído. Avaliação liberada.'))
            .catch((error) => showCopyToast(error?.message || 'Não foi possível concluir o pedido.'));
        }
        return;
      }

      if (selectedMessageIndexes.size && bubble) {
        const index = Number(bubble.dataset.messageIndex || -1);
        if (selectedMessageIndexes.has(index)) {
          selectedMessageIndexes.delete(index);
        } else {
          selectedMessageIndexes.add(index);
        }
        renderThread(activeId);
      }
    });

    // A imagem da conversa abre só no visualizador compartilhado (media-lightbox).


    threadBody?.addEventListener("keydown", (event) => {
      if (event.target.closest('button, a')) return;
      const bubble = event.target.closest("[data-message-bubble]");
      if (!bubble || (event.key !== " " && event.key !== "Enter")) return;
      if (!selectedMessageIndexes.size) return;
      event.preventDefault();
      const index = Number(bubble.dataset.messageIndex || -1);
      if (index < 0) return;
      if (selectedMessageIndexes.has(index)) {
        selectedMessageIndexes.delete(index);
      } else {
        selectedMessageIndexes.add(index);
      }
      renderThread(activeId);
    });

    bindDocumentLifecycle("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (filterToggleButtons.some((button) => button.contains(target)) || filterPanels.some((panel) => panel.contains(target))) return;
      closeFiltersPanel();
      if (
        target.closest('.messages-mobile-header') ||
        target.closest('.messages-header-controls') ||
        target.closest('.messages-desktop-toolbar') ||
        target.closest('.message-item') ||
        target.closest('.messages-thread')
      ) return;
      closeThreadCallMenu();
      closeThreadMoreMenu();
      setSearchExpanded(false);
      if (!selectionMode) {
        closeSelectPanel();
      }
      syncHeaderControls();
    });

    bindDocumentLifecycle("keydown", (event) => {
      if (event.key !== "Escape") return;
      setSearchExpanded(false);
      resetActionSurfaces({ restoreFilterFocus: true });
      closeThreadCallMenu();
      closeThreadMoreMenu();
      closeReceiptModal();
      closeMessageContextMenu();
    });

    document.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest("[data-message-receipt-close]")) return;
      if (!target.closest("[data-message-receipt-modal]")) return;
      event.preventDefault();
      closeReceiptModal();
    });


    composer?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const activeConversation = conversations[activeId];
      if (!activeConversation) {
        showCopyToast("Selecione uma conversa para enviar mensagem.");
        renderEmptyThread();
        return;
      }
      const lockMessage = getConversationLockMessage(activeConversation);
      if (lockMessage) {
        showCopyToast(lockMessage);
        syncComposerLock(activeConversation);
        return;
      }
      const value = String(composerInput?.value || "").trim();
      if (audioDraft && !audioDraft.hidden && usesServerMessages()) {
        const conversationId = activeId;
        const seconds = audioDraftSeconds;
        const attachmentRepository = window.Doke?.repositories?.attachments;
        if (!attachmentRepository?.uploadConversationFiles) {
          showCopyToast("O serviço de anexos está indisponível. Recarregue a página e tente novamente.");
          return;
        }
        if (sendButton) {
          sendButton.disabled = true;
          sendButton.setAttribute("aria-busy", "true");
          sendButton.dataset.actionState = "loading";
        }
        try {
          const recording = await finishAudioRecording();
          if (!recording || seconds < 1) {
            resetAudioDraft();
            showCopyToast("A gravação ficou muito curta. Segure um pouco mais e tente de novo.");
            return;
          }
          const extension = { "audio/webm": "webm", "audio/mp4": "m4a", "audio/ogg": "ogg", "audio/mpeg": "mp3" }[recording.type] || "webm";
          const file = new File([recording.blob], `audio.${extension}`, { type: recording.type });
          const uploaded = (await attachmentRepository.uploadConversationFiles(conversationId, [file], { maxFiles: 1 }))
            .map((item) => ({ ...item, duration: seconds }));
          const attachment = uploaded[0];
          if (!attachment) throw new Error("Não foi possível preparar o áudio.");
          uploaded.forEach((item) => {
            if (item?.path && item.url) attachmentUrlCache.set(item.path, { url: item.url, downloadUrl: item.downloadUrl || item.url, expiresAt: Date.now() + ATTACHMENT_URL_LIFETIME_MS, retryAt: 0 });
          });
          persistConversationMessage(conversationId, {
            author: "Você",
            time: "agora",
            mine: true,
            type: "audio",
            text: "",
            duration: formatAudioTime(Math.max(seconds, 1)),
            attachments: uploaded,
            attachment,
            senderId: getCurrentUserId(),
            replyTo: replyToMessage ? { author: replyToMessage.author, text: replyToMessage.text } : null
          }).catch(() => {});
          if (activeId !== conversationId) { resetAudioDraft(); return; }
          renderThread(conversationId, { scrollTo: "end" });
          composer.reset();
          clearReplyPreview();
          resetAudioDraft();
          composerInput?.focus();
        } catch (error) {
          showCopyToast(error?.message || "Não foi possível enviar o áudio.");
        } finally {
          if (sendButton) {
            sendButton.disabled = false;
            sendButton.setAttribute("aria-busy", "false");
            sendButton.dataset.actionState = "idle";
          }
        }
        return;
      }
      if (audioDraft && !audioDraft.hidden) {
        const audioMessage = { author: "Você", time: "agora", mine: true, type: "audio", duration: formatAudioTime(Math.max(audioDraftSeconds, 1)), speed: "1x", replyTo: replyToMessage ? { author: replyToMessage.author, text: replyToMessage.text } : null };
        try { persistConversationMessage(activeId, audioMessage).catch(() => {}); }
        catch (error) { showCopyToast(error.message); return; }
        renderThread(activeId, { scrollTo: "end" });
        composer.reset();
        clearReplyPreview();
        resetAudioDraft();
        composerInput?.focus();
        return;
      }
      if (imageDraftFile) {
        const conversationId = activeId;
        const attachmentRepository = window.Doke?.repositories?.attachments;
        const messagesService = window.Doke?.services?.messages;
        if (!attachmentRepository?.uploadConversationFiles || !messagesService?.sendMessage) {
          showCopyToast("O serviço de anexos está indisponível. Recarregue a página e tente novamente.");
          return;
        }
        if (sendButton) {
          sendButton.disabled = true;
          sendButton.setAttribute("aria-busy", "true");
          sendButton.dataset.actionState = "loading";
        }
        try {
          const uploadedAttachments = await attachmentRepository.uploadConversationFiles(conversationId, [imageDraftFile], { maxFiles: 1 });
          const attachment = uploadedAttachments[0];
          if (!attachment) throw new Error("Não foi possível preparar o anexo.");
          uploadedAttachments.forEach((item) => {
            if (item?.path && item.url) attachmentUrlCache.set(item.path, { url: item.url, downloadUrl: item.downloadUrl || item.url, expiresAt: Date.now() + ATTACHMENT_URL_LIFETIME_MS, retryAt: 0 });
          });
          const messageType = /^image\//i.test(attachment.type || "") ? "image" : "attachment";
          const messagePayload = {
            author: "Você",
            time: "agora",
            mine: true,
            type: messageType,
            text: messageType === "attachment" ? attachment.name : "",
            body: messageType === "attachment" ? attachment.name : "",
            src: attachment.url || "",
            attachments: uploadedAttachments,
            attachment,
            senderId: getCurrentUserId(),
            deferSideEffects: true,
            replyTo: replyToMessage ? { author: replyToMessage.author, text: replyToMessage.text } : null
          };
          persistConversationMessage(conversationId, messagePayload).catch(() => {});
          if (activeId !== conversationId) return;
          renderThread(conversationId, { scrollTo: "end" });
          composer.reset();
          clearReplyPreview();
          resetImageDraft();
          composerInput?.focus();
        } catch (error) {
          showCopyToast(error?.message || "Não foi possível enviar o anexo.");
        } finally {
          if (sendButton) {
            sendButton.disabled = false;
            sendButton.setAttribute("aria-busy", "false");
            sendButton.dataset.actionState = "idle";
          }
        }
        return;
      }
      if (!value) return;
      const textMessage = { author: "Você", time: "agora", text: value, mine: true, replyTo: replyToMessage ? { author: replyToMessage.author, text: replyToMessage.text } : null };
      try { persistConversationMessage(activeId, textMessage).catch(() => {}); }
      catch (error) { showCopyToast(error.message); return; }
      renderThread(activeId, { scrollTo: "end" });
      composer.reset();
      clearReplyPreview();
      composerInput?.focus();
    });



    const pendingNotificationActions = new Set();
    document.addEventListener('doke:notification-action', (event) => {
      const action = event.detail || {};
      const actionId = String(action.id || action.actionKey || '');
      if (actionId && pendingNotificationActions.has(actionId)) return;
      if (actionId) pendingNotificationActions.add(actionId);
      const releaseNotificationAction = () => { if (actionId) pendingNotificationActions.delete(actionId); };

      if (action.kind === 'quick-reply') {
        const conversationId = String(action.conversationId || '');
        const text = String(action.text || '').trim();
        if (!conversationId || !text || !conversations[conversationId]) {
          document.dispatchEvent(new CustomEvent('doke:notification-action-error', {
            detail: { notificationId: action.notificationId, message: 'Não foi possível localizar a conversa.', retryPayload: action }
          }));
          releaseNotificationAction();
          return;
        }
        const message = { id: `quick-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, author: 'Você', time: 'agora', text, mine: true, quickReply: true };
        Promise.resolve().then(() => persistConversationMessage(conversationId, message)).then(() => {
          if (activeId === conversationId) renderThread(conversationId, { scrollTo: 'end' });
          window.DokeInAppNotifications?.recordActionResult(action.notificationId, 'completed', 'Resposta enviada.', { kind: 'delete-last-message', conversationId, messageId: message.id });
          showCopyToast('Resposta enviada pela notificação.');
        }).catch((error) => {
          document.dispatchEvent(new CustomEvent('doke:notification-action-error', {
            detail: { notificationId: action.notificationId, message: 'Confirmação pendente. Abra a conversa para recuperar a mesma mensagem.' }
          }));
        }).finally(releaseNotificationAction);
        return;
      }

      if (action.kind === 'delete-last-message') {
        const conversationId = String(action.conversationId || '');
        const conversation = conversations[conversationId];
        if (!conversation) { releaseNotificationAction(); return; }
        const messages = conversation.messages || [];
        const index = action.messageId
          ? messages.findIndex((message) => String(message.id || '') === String(action.messageId))
          : messages.map((message) => Boolean(message.quickReply)).lastIndexOf(true);
        if (index < 0) {
          document.dispatchEvent(new CustomEvent('doke:notification-action-error', {
            detail: { notificationId: action.notificationId, message: 'A resposta já não pode ser desfeita.' }
          }));
          releaseNotificationAction();
          return;
        }
        messages.splice(index, 1);
        if (activeId === conversationId) renderThread(conversationId, { scrollTo: 'preserve' });
        window.DokeInAppNotifications?.recordActionResult(action.notificationId, 'completed', 'Resposta desfeita.');
        releaseNotificationAction();
        return;
      }

      releaseNotificationAction();
    });

    chargeButton?.addEventListener("click", () => {
      const activeConversation = conversations[activeId];
      if (!activeConversation) {
        showCopyToast("Selecione uma conversa para continuar.");
        renderEmptyThread();
        return;
      }
      const actionKind = getFinancialActionKind(activeConversation);
      if (!actionKind) {
        syncChargeActionVisibility(activeConversation);
        showCopyToast("Esta ação financeira não está disponível no estado atual do pedido.");
        return;
      }
      const lockMessage = getConversationLockMessage(activeConversation);
      if (lockMessage) {
        showCopyToast(lockMessage);
        return;
      }
      openChargeModal();
    });

    threadCallToggle?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!activeId || !conversations[activeId]) return;
      toggleThreadCallMenu();
    });

    threadVideoCallButton?.addEventListener("click", (event) => {
      event.preventDefault();
      startThreadCall("video");
    });

    threadMoreToggle?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openConversationMenuFromHeader();
    });


    chatFocusToggle?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggleChatFocusMode();
    });

    threadCallMenu?.addEventListener("click", (event) => {
      event.stopPropagation();
      const action = event.target.closest("[data-thread-call-action]")?.dataset.threadCallAction;
      if (!action) return;
      startThreadCall(action === "video" ? "video" : "audio");
    });

    const syncAdvancedMessageSearch = () => {
      const panel = root.querySelector('[data-messages-advanced-search]');
      if (!panel) return;
      advancedMessageFilter.query = String(panel.querySelector('[data-messages-advanced-query]')?.value || '').trim();
      advancedMessageFilter.author = String(panel.querySelector('[data-messages-advanced-author]')?.value || 'all');
      advancedMessageFilter.period = String(panel.querySelector('[data-messages-advanced-period]')?.value || 'all');
      advancedMessageFilter.attachment = String(panel.querySelector('[data-messages-advanced-attachment]')?.value || 'all');
      renderThread(activeId, { scrollTo: 'preserve' });
    };
    root.querySelector('[data-messages-advanced-search]')?.addEventListener('input', syncAdvancedMessageSearch);
    root.querySelector('[data-messages-advanced-search]')?.addEventListener('change', syncAdvancedMessageSearch);
    root.querySelector('[data-messages-advanced-search-close]')?.addEventListener('click', () => {
      const panel = root.querySelector('[data-messages-advanced-search]');
      if (!panel) return;
      panel.hidden = true;
      const input = panel.querySelector('[data-messages-advanced-query]');
      if (input && input.value) { input.value = ''; syncAdvancedMessageSearch(); }
    });

    chargeForm?.addEventListener("submit", (event) => {
      event.preventDefault();
      const conversationId = activeId;
      const conversation = conversations[conversationId];
      const ordersService = window.Doke?.services?.orders;
      const orderId = conversation?.order?.id || conversation?.orderId;
      const normalized = String(chargeAmountInput?.value || "").trim();
      const submitButton = chargeForm.querySelector('[type="submit"]');
      const actionKind = chargeModal?.dataset.financialAction || getFinancialActionKind(conversation);
      const isChargeAction = actionKind === "charge";
      const finance = window.Doke?.financeRepository;
      const command = isChargeAction ? finance?.createChargeSandbox : ordersService?.submitProposal;

      if (!conversation || !orderId || typeof command !== "function") {
        showCopyToast(isChargeAction
          ? "O comando de cobrança está indisponível."
          : "O comando de proposta está indisponível.");
        return;
      }
      if (!normalized) {
        showCopyToast(isChargeAction ? "Informe o valor da cobrança." : "Informe o valor da proposta.");
        chargeAmountInput?.focus();
        return;
      }
      const proposalText = (name) => String(chargeModal.querySelector(`[data-proposal-${name}]`)?.value || "").trim();
      const details = isChargeAction ? null : {
        included: proposalText("included"), material: proposalText("material"),
        days: Number(proposalText("days")), excluded: proposalText("excluded")
      };
      if (details && details.included.length < 3) {
        showCopyToast("Escreva o que está incluído.");
        chargeModal.querySelector("[data-proposal-included]")?.focus();
        return;
      }
      if (details && !(Number.isInteger(details.days) && details.days >= 1 && details.days <= 365)) {
        showCopyToast("Informe o prazo em dias, de 1 a 365.");
        chargeModal.querySelector("[data-proposal-days]")?.focus();
        return;
      }
      if (!canUseChargeAction(conversation) || getFinancialActionKind(conversation) !== actionKind) {
        closeChargeModal();
        renderThread(conversationId, { scrollTo: "preserve" });
        showCopyToast("O pedido mudou de estado e esta ação não está mais disponível.");
        return;
      }

      const amount = normalized.startsWith("R$") ? normalized : `R$ ${normalized}`;
      const installments = chargeInstallments?.selectedOptions?.[0]?.textContent || "À vista";
      const idleLabel = submitButton?.textContent;
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = `${submitButton.dataset.actionLoadingLabel || "Enviando"}...`;
        submitButton.dataset.actionState = "loading";
        submitButton.setAttribute("aria-busy", "true");
      }

      const description = String(chargeModal.querySelector("[data-charge-description]")?.value || "").trim();
      const request = isChargeAction
        ? finance.createChargeSandbox(orderId, parseAmountCents(normalized), description, parseInt(chargeInstallments?.value, 10) || 1).then((result) => ({
            message: { id: result.charge.id, text: result.body, mine: true, createdAt: result.charge.created_at }
          }))
        : ordersService.submitProposal(orderId, {
        amount,
        budget: amount,
        installments,
        details,
        messageText: "Proposta pronta para aprovação. Revise os valores e confirme para liberar o atendimento."
      });
      request.then((result) => {
        const currentConversation = conversations[conversationId];
        if (currentConversation && result?.order) syncConversationOrderStatus(currentConversation, result.order);
        if (currentConversation && result?.message) {
          const messageId = getMessageIdentifier(result.message);
          const alreadyHydrated = messageId && currentConversation.messages.some((message) => getMessageIdentifier(message) === messageId);
          if (!alreadyHydrated) currentConversation.messages.push(result.message);
          currentConversation.lastMessage = getMessagePreview(result.message, currentConversation) || currentConversation.lastMessage;
          currentConversation.lastSeen = result.order?.statusLabel || currentConversation.lastSeen;
        }
        closeChargeModal();
        if (activeId === conversationId) renderThread(conversationId, { scrollTo: "end" });
        showCopyToast(isChargeAction ? "Cobrança enviada ao cliente." : "Proposta enviada ao cliente.");
      }).catch((error) => {
        if (error?.rollbackMessageFailed) {
          console.warn("[DokeMessages:financialMessageRollback]", error.rollbackError || error);
        }
        showCopyToast((!isChargeAction && error?.message) || (isChargeAction
          ? "Não foi possível enviar a cobrança. Confira o valor (mínimo R$ 1,00) e se já há uma em aberto."
          : "Não foi possível enviar a proposta."));
      }).finally(() => {
        if (!submitButton) return;
        submitButton.disabled = false;
        submitButton.textContent = idleLabel;
        submitButton.dataset.actionState = "idle";
        submitButton.setAttribute("aria-busy", "false");
      });
    });

    chargeCancelButtons.forEach((button) => {
      button.addEventListener("click", () => {
        closeChargeModal();
      });
    });


    completionCloseButtons.forEach((button) => {
      button.addEventListener('click', closeCompletionModal, { signal: drawerController.signal });
    });

    completionConfirm?.addEventListener('change', () => {
      if (completionError) completionError.hidden = true;
    }, { signal: drawerController.signal });

    completionIssueButton?.addEventListener('click', async () => {
      const context = pendingCompletion;
      if (!context || completionSubmit?.disabled) return;
      const contextId = context.conversationId;
      const conversation = conversations[contextId];
      const message = pendingCompletion?.message || conversation?.messages?.[pendingCompletion?.messageIndex ?? -1] || getLatestChargeMessage(contextId);
      if (!conversation) {
        showCopyToast('Selecione uma conversa para relatar o problema.');
        return;
      }

      hideCompletionSurface();
      try {
        const report = await requestIssueReport(conversation, message, context.trigger, drawerController.signal);
        if (!report || pendingCompletion !== context) return;
        pendingCompletion = null;
        await refreshAuthorizedConversationSurface({ preferRequested: true });
        if (!drawerController.signal.aborted && activeId === contextId && conversations[contextId]) {
          renderThread(contextId, { scrollTo: 'start', openOnMobile: true });
        }
        restoreCompletionFocus(context);
        showCopyToast('Relato enviado. O pedido entrou em contestação.');
      } catch (error) {
        if (pendingCompletion === context) showCopyToast(error?.message || 'Não foi possível enviar o relato.');
      } finally {
        if (!drawerController.signal.aborted && pendingCompletion === context) {
          if (activeId === contextId) showCompletionSurface(completionIssueButton);
          else pendingCompletion = null;
        }
      }
    }, { signal: drawerController.signal });

    completionSubmit?.addEventListener('click', () => {
      const context = pendingCompletion;
      if (!context || completionSubmit.disabled) return;
      if (completionConfirm && !completionConfirm.checked) {
        if (completionError) {
          completionError.textContent = 'Confirme que o serviço foi concluído para continuar.';
          completionError.hidden = false;
        }
        completionConfirm.focus();
        return;
      }
      if (completionError) completionError.hidden = true;
      completionSubmit.disabled = true;
      completionSubmit.setAttribute('aria-busy', 'true');
      completionSubmit.textContent = 'Confirmando...';

      completeChargeMessage(context.conversationId, context.messageIndex)
        .then((message) => {
          if (pendingCompletion !== context) return;
          setCompletionPanel('success');
          context.message = message;
        })
        .catch((error) => {
          if (completionError && pendingCompletion === context) {
            completionError.textContent = error?.message || 'Não foi possível finalizar o pedido.';
            completionError.hidden = false;
          }
        })
        .finally(() => {
          completionSubmit.disabled = false;
          completionSubmit.removeAttribute('aria-busy');
          completionSubmit.textContent = 'Confirmar conclusão';
        });
    }, { signal: drawerController.signal });

    completionReview?.addEventListener('click', async () => {
      const context = pendingCompletion;
      const currentMessage = pendingCompletion?.message
        || conversations[pendingCompletion?.conversationId || activeId]?.messages?.[pendingCompletion?.messageIndex ?? -1];
      const conversationId = pendingCompletion?.conversationId || activeId;
      const orderId = conversations[conversationId]?.order?.id || conversations[conversationId]?.orderId;
      if (currentMessage && orderId && window.DokeReview) {
        closeCompletionModal();
        await reviewOrder(orderId);
        restoreCompletionFocus(context);
      }
    }, { signal: drawerController.signal });

    let completionBackdropPressed = false;
    completionModal?.addEventListener('pointerdown', (event) => {
      completionBackdropPressed = event.target === completionModal;
    }, { signal: drawerController.signal });
    completionModal?.addEventListener('click', (event) => {
      if (completionBackdropPressed && event.target === completionModal) closeCompletionModal();
      completionBackdropPressed = false;
    }, { signal: drawerController.signal });
    completionModal?.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeCompletionModal();
    }, { signal: drawerController.signal });

    composer?.addEventListener("click", (event) => {
      const closeButton = event.target.closest("[data-messages-reply-close]");
      const cancelImageButton = event.target.closest("[data-messages-image-cancel]");
      if (closeButton) {
        event.preventDefault();
        event.stopPropagation();
        clearReplyPreview();
        return;
      }
      if (cancelImageButton) {
        event.preventDefault();
        event.stopPropagation();
        resetImageDraft();
      }
    });

    imageInput?.addEventListener("change", () => {
      if (!imageInput.files?.length) return;
      const file = imageInput.files[0];
      const attachmentRepository = window.Doke?.repositories?.attachments;
      try {
        attachmentRepository?.validateFiles?.([file], { maxFiles: 1 });
      } catch (error) {
        showCopyToast(error?.message || "Este arquivo não pode ser enviado.");
        resetImageDraft();
        return;
      }

      imageDraftFile = file;
      if (imageDraftObjectUrl) URL.revokeObjectURL(imageDraftObjectUrl);
      imageDraftObjectUrl = URL.createObjectURL(file);
      imageDraftSrc = /^image\//i.test(file.type || "") ? imageDraftObjectUrl : "";
      const isImage = /^image\//i.test(file.type || "");
      if (imagePreview) {
        imagePreview.hidden = !isImage;
        imagePreview.src = isImage ? imageDraftObjectUrl : "";
        imagePreview.alt = file.name || "Preview do anexo";
      }
      if (filePreview) filePreview.hidden = isImage;
      if (attachmentDraftTitle) attachmentDraftTitle.textContent = file.name || "Anexo pronto para envio";
      if (attachmentDraftMeta) attachmentDraftMeta.textContent = `${file.type === "application/pdf" ? "PDF" : "Imagem"} • ${formatAttachmentSize(file.size)}`;
      imageDraft?.removeAttribute("hidden");
      updateComposerDraftState();
    });

    emojiButton?.addEventListener("click", () => {
      if (!composerInput) return;
      composerInput.value = `${composerInput.value || ""} 🙂`;
      composerInput.dispatchEvent(new Event("input", { bubbles: true }));
      composerInput.focus();
    });

    audioButton?.setAttribute("aria-pressed", "false");

    audioButton?.addEventListener("click", () => {
      if (audioDraft && !audioDraft.hidden) {
        resetAudioDraft();
        return;
      }
      startAudioDraft();
    });

    composerInput?.addEventListener("input", syncSendMode);
    composer?.addEventListener("reset", () => window.setTimeout(syncSendMode, 0));
    window.addEventListener("resize", syncSendMode);
    sendButton?.addEventListener("click", (event) => {
      if (!composer?.hasAttribute("data-mic")) return;
      event.preventDefault();
      startAudioDraft();
    });
    syncSendMode();

    audioCancelButton?.addEventListener("click", () => {
      resetAudioDraft();
    });

    selectionClear?.addEventListener("click", () => {
      clearSelection();
      renderThread(activeId);
    });

    selectionDelete?.addEventListener("click", () => {
      const conversation = conversations[activeId];
      if (!conversation || !selectedMessageIndexes.size) return;
      conversation.messages = conversation.messages.filter((_, index) => !selectedMessageIndexes.has(index));
      clearSelection();
      renderThread(activeId);
    });

    selectionForward?.addEventListener("click", () => {
      if (!selectedMessageIndexes.size) return;
      showCopyToast("Encaminhado");
      clearSelection();
      renderThread(activeId);
    });

    backButton?.addEventListener("click", () => {
      setCompactThreadOpen(false);
      replyPreview?.setAttribute("hidden", "");
      audioDraft?.setAttribute("hidden", "");
      imageDraft?.setAttribute("hidden", "");
    });

    document.querySelectorAll('.sidebar a[href="mensagens.html"], .mobile-header-shortcut[href="mensagens.html"]').forEach((link) => {
      if (link.dataset.messagesNavBound === "true") return;
      link.dataset.messagesNavBound = "true";
      link.addEventListener("click", (event) => {
        event.preventDefault();
        window.DokeNavigate?.("mensagens.html");
      });
    });

    lightboxClose?.addEventListener("click", closeLightbox);

    lightbox?.addEventListener("click", (event) => {
      const surface = event.target.closest(".image-lightbox__surface");
      if (!surface || event.target === surface) closeLightbox();
      if (event.target === lightbox) closeLightbox();
    });

    const handleMessagesResize = () => {
      if (!root.isConnected || document.body?.dataset.page !== "mensagens") {
        window.removeEventListener("resize", handleMessagesResize);
        clearMessagesRouteState();
        return;
      }
      syncComposerPlaceholder();
      setCompactThreadOpen(root.dataset.messagesMode === "thread");
      syncThreadActionAvailability(conversations[activeId]);
      closeFiltersPanel();
      if (selectionMode) {
        openSelectPanel();
      } else {
        closeSelectPanel();
      }
      setSearchExpanded(false);
      syncHeaderControls();
    };
    window.addEventListener("resize", handleMessagesResize);
    addRouteCleanup(() => window.removeEventListener("resize", handleMessagesResize));

    syncFilterButtons();
    setSearchExpanded(false);
    closeFiltersPanel();
    closeSelectPanel();
    syncVisibility();
    syncPaymentFlowFromQuery();
    refreshConversationCards();
    clearReplyPreview();
    clearSelection();
    resetAudioDraft();
    resetImageDraft();
    syncComposerPlaceholder();
    ["doke:wallet-dispute-opened", "doke:wallet-dispute-resolved", "doke:order-dispute-synced", "doke:completion-requested", "doke:payment-released"].forEach((eventName) => {
      bindDocumentLifecycle(eventName, () => {
        if (!accountAuthorized) return;
        refreshAuthorizedConversationSurface({ preferRequested: false });
        syncVisibility();
        if (activeId) renderThread(activeId);
      });
    });

    setCompactThreadOpen(Boolean(requestedOrderId || requestedConversationId));

    window.DokeMessagesInitTask = Promise.resolve(accessTask).catch((error) => {
      showMessagesInitializationError(root, error, hydration);
      console.error("[DokeMessages:init]", error);
      return null;
    });
    return window.DokeMessagesInitTask;
    } catch (error) {
      clearMessagesRouteState();
      showMessagesInitializationError(root, error, hydration);
      console.error("[DokeMessages:init]", error);
      window.DokeMessagesInitTask = Promise.resolve(null);
      return window.DokeMessagesInitTask;
    }
  };

  window.DokeInitMessages = initMessagesPage;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initMessagesPage, { once: true });
  } else {
    initMessagesPage();
  }
})();
(() => {
  const initInternalMobileHeaderMenu = () => {
    const toggle = document.querySelector('[data-internal-mobile-menu-toggle]');
    const menu = document.querySelector('[data-internal-mobile-menu]');
    if (!toggle || !menu || toggle.dataset.bound === 'true') return;
    toggle.dataset.bound = 'true';

    const close = () => {
      menu.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
    };

    toggle.addEventListener('click', (event) => {
      event.stopPropagation();
      const willOpen = menu.hidden;
      menu.hidden = !willOpen;
      toggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });

    menu.addEventListener('click', (event) => event.stopPropagation());

    document.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('[data-internal-mobile-menu]') || target.closest('[data-internal-mobile-menu-toggle]')) return;
      close();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close();
    });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initInternalMobileHeaderMenu, { once: true });
  } else {
    initInternalMobileHeaderMenu();
  }
})();

(() => {
  const initMessagesHeaderParity = () => {
    const pageRoot = document.querySelector('[data-messages-page]');
    const body = document.body;
    if (!pageRoot || !body || body.dataset.messagesHeaderParityReady === 'true') return;
    body.dataset.messagesHeaderParityReady = 'true';

    const filterToggle = document.querySelector('[data-messages-header-filter-toggle]');
    const filterPanel = pageRoot.querySelector('[data-messages-desktop-filters-panel]');
    const internalFilterToggle = pageRoot.querySelector('[data-messages-filter-toggle]');

    const syncFilterState = (expanded) => {
      [filterToggle, internalFilterToggle].filter(Boolean).forEach((toggle) => {
        toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      });
    };

    filterToggle?.addEventListener('click', (event) => {
      if (!filterPanel) return;
      event.preventDefault();
      const willOpen = filterPanel.hidden;
      filterPanel.hidden = !willOpen;
      syncFilterState(willOpen);
    });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMessagesHeaderParity, { once: true });
  } else {
    initMessagesHeaderParity();
  }
})();


/* Mensagens — rota tipo app: evita restauração de scroll entre reloads/zoom. */
(() => {
  if (document.body?.dataset.page !== 'mensagens') return;

  if ('scrollRestoration' in window.history) {
    window.history.scrollRestoration = 'manual';
  }

  const resetMessagesViewport = () => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;

    [
      document.querySelector('.app-shell'),
      document.querySelector('.page'),
      document.querySelector('.page__content'),
      document.querySelector('.messages-shell-content'),
      document.querySelector('.messages-app'),
      document.querySelector('.messages-sidebar')
    ].filter(Boolean).forEach((node) => {
      node.scrollTop = 0;
      node.scrollLeft = 0;
    });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => requestAnimationFrame(resetMessagesViewport), { once: true });
  } else {
    requestAnimationFrame(resetMessagesViewport);
  }
})();

/* Mensagens — sincroniza medidas do workspace em zoom baixo sem aplicar estilo inline. */
(() => {
  if (document.body?.dataset.page !== 'mensagens') return;

  const root = document.documentElement;
  const readSidebarWidth = () => {
    const sidebar = document.querySelector('.app-shell > .sidebar, .app-shell > [data-shell-sidebar]');
    const rect = sidebar?.getBoundingClientRect();
    const fallback = parseFloat(getComputedStyle(root).getPropertyValue('--doke-desktop-sidebar-width')) || 272;
    return Math.max(0, Math.round(rect?.width || fallback));
  };

  const stopMessagesWorkspaceMetrics = () => {
    window.removeEventListener('resize', syncMessagesWorkspaceMetrics);
    window.visualViewport?.removeEventListener('resize', syncMessagesWorkspaceMetrics);
    root.style.removeProperty('--messages-shell-sidebar-width');
    root.style.removeProperty('--messages-app-inline-size');
  };

  const syncMessagesWorkspaceMetrics = () => {
    if (document.body?.dataset.page !== 'mensagens') {
      stopMessagesWorkspaceMetrics();
      return;
    }
    const viewportWidth = Math.round(window.visualViewport?.width || window.innerWidth || document.documentElement.clientWidth || 0);
    const sidebarWidth = readSidebarWidth();
    root.style.setProperty('--messages-shell-sidebar-width', `${sidebarWidth}px`);
    root.style.setProperty('--messages-app-inline-size', `${Math.max(0, viewportWidth - sidebarWidth)}px`);
  };

  syncMessagesWorkspaceMetrics();
  window.addEventListener('resize', syncMessagesWorkspaceMetrics, { passive: true });
  window.visualViewport?.addEventListener('resize', syncMessagesWorkspaceMetrics, { passive: true });
  document.addEventListener('doke:route-leaving', (event) => {
    if (event.detail?.from === '/mensagens.html') stopMessagesWorkspaceMetrics();
  });
})();
