const createBudgetFlow = (pageRoot, query, lifecycle) => {
  if (!pageRoot || pageRoot.dataset.budgetInitialized === "true") return;
  pageRoot.dataset.budgetInitialized = "true";
  const hydration = lifecycle.hydration;
  const form = pageRoot.querySelector("[data-budget-form]");
  const storageKey = "doke.quoteSubmission";
  const ordersStorageKey = "doke.orders";
  const defaultLocationKey = "doke.defaultServiceLocation";

  const serviceId = query.get("serviceId") || query.get("id") || query.get("servico") || "";
  const requestedProfessionalId = query.get("professionalId") || query.get("providerId") || "";
  const successUrl = pageRoot.dataset.budgetSuccessUrl || "pedidos.html";
  const submissionStatus = pageRoot.querySelector("[data-budget-submission-status]");
  const showSubmissionStatus = (message, state) => {
    submissionStatus.dataset.state = state;
    submissionStatus.textContent = message;
    submissionStatus.hidden = !message;
  };
  const successScreen = pageRoot.querySelector("[data-budget-success]");
  const successConversationLink = pageRoot.querySelector("[data-budget-success-conversation-link]");
  const successOrderLink = pageRoot.querySelector("[data-budget-success-order-link]");
  const successProvider = pageRoot.querySelector("[data-budget-success-provider]");
  const successService = pageRoot.querySelector("[data-budget-success-service]");
  if (successScreen && !successScreen.open) successScreen.hidden = true;
  const formatTitleCase = (value) => String(value || "").replace(/\b\w/g, (c) => c.toUpperCase());
  const normalizeBudgetLabel = (value) => String(value || "").replace(/-/g, " ").trim();
  const slugify = (value) => String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  let selectedService = null;
  let provider = pageRoot.dataset.budgetProvider || query.get("pro") || "";
  const explicitServiceLabel = normalizeBudgetLabel(pageRoot.dataset.budgetService || query.get("service") || query.get("servico") || "");
  let service = explicitServiceLabel || "";
  let professionalId = requestedProfessionalId;
  let professionalProfileId = "";

  const createMetricToken = (prefix) => {
    let token = "";
    try {
      token = window.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    } catch {
      token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    }
    return `${prefix}:${token}`;
  };

  const quoteMetricStorageKey = `doke.quote-funnel:${serviceId || "unknown"}`;
  const readQuoteMetricState = () => {
    try {
      const current = JSON.parse(window.sessionStorage.getItem(quoteMetricStorageKey) || "null");
      if (current?.sessionKey && current?.visitorKey && current?.submitted !== true) return current;
    } catch {
      // sessionStorage can be unavailable; an in-memory session still records this visit.
    }
    const created = {
      sessionKey: createMetricToken("quote-session"),
      visitorKey: createMetricToken("quote-visitor"),
      submitted: false
    };
    try { window.sessionStorage.setItem(quoteMetricStorageKey, JSON.stringify(created)); } catch {}
    return created;
  };
  const quoteMetricState = readQuoteMetricState();
  let quoteMetricStarted = false;
  let quoteMetricCompleted = false;
  let quoteMetricProgressTimer = 0;
  let quoteMetricLastProgress = "";

  const getQuoteMetricsService = () => window.Doke?.services?.quoteTemplateMetrics || null;
  const answerHasValue = (answer) => Array.isArray(answer)
    ? answer.length > 0
    : String(answer ?? "").trim().length > 0;
  const getQuoteProgress = () => {
    const answered = collectCustomAnswers().filter((item) => answerHasValue(item.answer));
    const last = answered[answered.length - 1] || null;
    return {
      answeredQuestionCount: answered.length,
      lastQuestionId: last?.questionId || "",
      lastQuestionLabel: last?.questionSnapshot?.label || ""
    };
  };
  const quoteMetricEventKey = (type, suffix = "") => {
    const normalizedSuffix = String(suffix || "").replace(/[^a-z0-9:_-]+/gi, "-").slice(0, 120);
    return `${quoteMetricState.sessionKey}:${type}${normalizedSuffix ? `:${normalizedSuffix}` : ""}`.slice(0, 220);
  };
  const recordQuoteMetric = (eventType, detail = {}) => {
    const metrics = getQuoteMetricsService();
    if (!metrics?.recordFunnelEvent || !selectedService) return Promise.resolve({ recorded: false, reason: "metrics-unavailable" });
    return metrics.recordFunnelEvent({
      eventType,
      serviceId: selectedService.remoteId || selectedService.remote_id || selectedService.id || serviceId,
      serviceExternalId: selectedService.id || serviceId,
      sessionKey: quoteMetricState.sessionKey,
      visitorKey: quoteMetricState.visitorKey,
      eventKey: detail.eventKey || quoteMetricEventKey(eventType),
      stepIndex: detail.stepIndex || 0,
      answeredQuestionCount: detail.answeredQuestionCount || 0,
      lastQuestionId: detail.lastQuestionId || "",
      lastQuestionLabel: detail.lastQuestionLabel || "",
      orderId: detail.orderId || "",
      orderExternalId: detail.orderExternalId || ""
    }).catch((error) => {
      window.console?.warn?.("[Doke quote metrics] Não foi possível registrar o funil do formulário.", error);
      return { recorded: false, reason: "metric-error" };
    });
  };
  const recordQuoteStarted = (stepIndex = 0) => {
    if (quoteMetricStarted) return;
    quoteMetricStarted = true;
    const progress = getQuoteProgress();
    recordQuoteMetric("started", {
      ...progress,
      stepIndex,
      eventKey: quoteMetricEventKey("started")
    });
  };
  const recordQuoteProgress = (stepIndex) => {
    recordQuoteStarted(stepIndex);
    const progress = getQuoteProgress();
    const signature = `${stepIndex}:${progress.answeredQuestionCount}:${progress.lastQuestionId}`;
    if (signature === quoteMetricLastProgress) return;
    quoteMetricLastProgress = signature;
    recordQuoteMetric("progress", {
      ...progress,
      stepIndex,
      eventKey: quoteMetricEventKey("progress", signature)
    });
  };
  const scheduleQuoteProgress = (stepIndex) => {
    window.clearTimeout(quoteMetricProgressTimer);
    quoteMetricProgressTimer = window.setTimeout(() => { if (pageRoot.isConnected) recordQuoteProgress(stepIndex); }, 650);
  };
  const recordQuoteCompleted = (stepIndex) => {
    if (quoteMetricCompleted) return;
    quoteMetricCompleted = true;
    const progress = getQuoteProgress();
    recordQuoteMetric("completed", {
      ...progress,
      stepIndex,
      eventKey: quoteMetricEventKey("completed")
    });
  };
  const recordQuoteSubmitted = (order) => {
    const progress = getQuoteProgress();
    quoteMetricState.submitted = true;
    try { window.sessionStorage.removeItem(quoteMetricStorageKey); } catch {}
    return recordQuoteMetric("submitted", {
      ...progress,
      stepIndex: 2,
      orderId: order?.remoteId || "",
      orderExternalId: order?.id || "",
      eventKey: quoteMetricEventKey("submitted")
    });
  };

  const syncBudgetContext = () => {
    pageRoot.querySelectorAll("[data-budget-provider]").forEach((node) => {
      node.textContent = provider || "o profissional selecionado";
    });

    pageRoot.querySelectorAll("[data-budget-service]").forEach((node) => {
      node.textContent = service ? formatTitleCase(service) : "o serviço selecionado";
    });
  };

  const getServiceImages = (serviceItem) => {
    if (!serviceItem) return [];
    const images = Array.isArray(serviceItem.images) ? serviceItem.images.filter(Boolean) : [];
    if (!images.length && serviceItem.image) images.push(serviceItem.image);
    return images;
  };

  const getSchedule = (serviceItem) => {
    return Array.isArray(serviceItem?.availabilitySchedule)
      ? serviceItem.availabilitySchedule.filter((item) => item && item.day && item.start && item.end)
      : [];
  };

  // agenda:início
  const WEEK_DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const DAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  const toDateValue = (date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  const workingDays = (entries) => [1, 2, 3, 4, 5, 6, 0].filter((day) => entries.some((item) => item.day === WEEK_DAYS[day]));

  const nextWorkingDates = (entries, from, amount = 4) => {
    const days = workingDays(entries);
    const dates = [];
    // Começa em amanhã: hoje já pode ter passado do horário.
    for (let step = 1; days.length && dates.length < amount && step <= 60; step += 1) {
      const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + step);
      if (days.includes(date.getDay())) dates.push(date);
    }
    return dates;
  };

  const dayOffNotice = (entries, value) => {
    const days = workingDays(entries);
    if (!days.length || !/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return "";
    const [year, month, date] = value.split("-").map(Number);
    const weekday = new Date(year, month - 1, date).getDay();
    if (days.includes(weekday)) return "";
    return `Essa pessoa não costuma atender nesse dia (${DAY_NAMES[weekday]}). Você pode pedir mesmo assim.`;
  };
  // Períodos que a pessoa atende no dia escolhido; fora dos dias dela, os de qualquer dia.
  const PERIOD_PHRASES = { "Manhã": "de manhã", "Tarde": "à tarde", "Noite": "à noite" };
  const periodsFor = (entries, value) => {
    const [year, month, date] = value.split("-").map(Number);
    const weekday = WEEK_DAYS[new Date(year, month - 1, date).getDay()];
    const sameDay = entries.filter((item) => item.day === weekday);
    const hours = sameDay.length ? sameDay : entries;
    if (!hours.length) return ["Manhã", "Tarde"];
    return [
      hours.some((item) => item.start < "12:00") && "Manhã",
      hours.some((item) => item.start < "18:00" && item.end > "12:00") && "Tarde",
      hours.some((item) => item.end > "18:00") && "Noite"
    ].filter(Boolean);
  };
  // agenda:fim

  const renderPeriodChoices = (field, input, entries) => {
    field.querySelector("[data-budget-periods]")?.remove();
    const box = document.createElement("div");
    box.className = "doke-action-modal__field doke-modal-field";
    box.dataset.budgetPeriods = "";
    box.innerHTML = '<span>Qual período?</span><input type="hidden" name="turno"><div class="budget-choices" role="group" aria-label="Qual período?"></div>';
    const chosen = box.querySelector("input");
    const group = box.querySelector(".budget-choices");
    const mark = () => group.querySelectorAll("button").forEach((button) => {
      const active = button.dataset.period === chosen.value;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    const sync = () => {
      box.hidden = !input.value;
      const periods = input.value ? periodsFor(entries, input.value) : [];
      if (!periods.includes(chosen.value)) chosen.value = "";
      group.replaceChildren(...(input.value ? [...periods, ""] : []).map((period) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "budget-choice doke-choice-button";
        button.dataset.period = period;
        button.textContent = period || "Tanto faz";
        button.addEventListener("click", () => { chosen.value = period; mark(); });
        return button;
      }));
      mark();
    };
    input.addEventListener("input", sync);
    field.append(box);
    sync();
  };

  const renderScheduleChoices = (entries) => {
    const field = pageRoot.querySelector(".budget-wizard__date");
    const input = field?.querySelector('input[type="date"]');
    if (!input) return;
    input.min = toDateValue(new Date());
    field.querySelector("[data-budget-days]")?.remove();
    field.querySelector("[data-budget-day-notice]")?.remove();
    if (!entries.length) return renderPeriodChoices(field, input, entries);

    const group = document.createElement("div");
    group.className = "budget-choices";
    group.dataset.budgetDays = "";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Próximos dias em que atende");
    const notice = document.createElement("p");
    notice.className = "budget-wizard__day-notice";
    notice.dataset.budgetDayNotice = "";
    notice.setAttribute("role", "status");
    const sync = () => {
      group.querySelectorAll("button").forEach((button) => {
        const active = button.dataset.date === input.value;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", String(active));
      });
      notice.textContent = dayOffNotice(entries, input.value);
      notice.hidden = !notice.textContent;
    };
    nextWorkingDates(entries, new Date()).forEach((date) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "budget-choice doke-choice-button";
      button.dataset.date = toDateValue(date);
      button.textContent = `${DAY_NAMES[date.getDay()].slice(0, 3)}, ${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}`;
      button.addEventListener("click", () => {
        input.value = button.dataset.date;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      group.appendChild(button);
    });
    input.addEventListener("input", sync);
    field.append(group, notice);
    sync();
    renderPeriodChoices(field, input, entries);
  };

  const renderServiceContext = (serviceItem) => {
    const context = pageRoot.querySelector("[data-budget-service-context]");
    if (!context || !serviceItem) return;

    const image = context.querySelector("[data-budget-context-image]");
    const fallback = context.querySelector("[data-budget-context-fallback]");
    const title = context.querySelector("[data-budget-context-title]");
    const providerNode = context.querySelector("[data-budget-context-provider]");
    const price = context.querySelector("[data-budget-context-price]");
    const region = context.querySelector("[data-budget-context-region]");
    const schedule = pageRoot.querySelector("[data-budget-context-schedule]");
    const detailLink = context.querySelector("[data-budget-context-detail]");
    const images = getServiceImages(serviceItem);

    if (image) {
      image.hidden = !images[0];
      if (images[0]) {
        image.src = images[0];
        image.alt = serviceItem.title || "Imagem do serviço";
      } else {
        image.removeAttribute("src");
      }
    }
    if (fallback) {
      fallback.hidden = Boolean(images[0]);
      fallback.textContent = serviceItem.providerInitials || "K";
    }
    if (title) title.textContent = serviceItem.title || serviceItem.category || "Serviço selecionado";
    if (providerNode) providerNode.textContent = `Por ${serviceItem.providerName || "Profissional"}`;
    if (price) price.textContent = serviceItem.priceLabel || "Sob orçamento";
    if (region) region.textContent = serviceItem.location || serviceItem.serviceRegion || "Região a confirmar";
    if (detailLink) detailLink.href = `detalhe-anuncio.html?id=${encodeURIComponent(serviceItem.id || serviceId)}`;

    if (schedule) {
      // Dias com o mesmo horário saem juntos, numa frase só.
      const hours = new Map();
      getSchedule(serviceItem).forEach((item) => {
        const range = `${item.start}–${item.end}`;
        hours.set(range, [...(hours.get(range) || []), String(item.label || item.day).toLowerCase()]);
      });
      const list = new Intl.ListFormat("pt-BR");
      schedule.textContent = hours.size
        ? "Atende " + Array.from(hours, ([range, days]) => `${list.format(days)}, ${range}`).join("; ") + "."
        : "";
      schedule.hidden = !hours.size;
    }
    renderScheduleChoices(getSchedule(serviceItem));

  };

  const normalizeQuoteQuestionType = (value) => {
    const type = String(value || "short_text").trim().toLowerCase().replace(/[\s-]+/g, "_");
    const aliases = {
      text: "short_text",
      short: "short_text",
      textarea: "long_text",
      long: "long_text",
      select: "single_choice",
      radio: "single_choice",
      multiselect: "multiple_choice",
      checkbox: "multiple_choice",
      boolean: "yes_no"
    };
    return aliases[type] || type;
  };

  const getQuoteQuestions = (serviceItem) => {
    const quoteMode = String(serviceItem?.quoteMode || "default").trim().toLowerCase();
    if (quoteMode !== "custom") return [];
    const template = serviceItem?.quoteTemplate || serviceItem?.budgetTemplate || {};
    const candidates = serviceItem?.quoteQuestions
      || serviceItem?.budgetQuestions
      || template.questions
      || [];
    if (!Array.isArray(candidates)) return [];
    return candidates.slice(0, 10).map((question, index) => {
      const item = question && typeof question === "object" ? question : { label: String(question || "") };
      const label = String(item.label || item.question || item.title || "").trim().slice(0, 120);
      const id = slugify(item.id || item.key || label || `pergunta-${index + 1}`) || `pergunta-${index + 1}`;
      const normalizedType = normalizeQuoteQuestionType(item.type);
      const options = Array.isArray(item.options)
        ? item.options.slice(0, 5).map((option) => {
            if (option && typeof option === "object") {
              return {
                value: String(option.value || option.label || "").trim().slice(0, 80),
                label: String(option.label || option.value || "").trim().slice(0, 80)
              };
            }
            const value = String(option || "").trim().slice(0, 80);
            return { value, label: value };
          }).filter((option) => option.value)
        : [];
      const resolvedType = ["single_choice", "multiple_choice"].includes(normalizedType) && options.length === 0
        ? "short_text"
        : normalizedType;
      const requestedMaxLength = Number(item.maxLength || item.max_length || item.validation?.maxLength);
      const defaultMaxLength = resolvedType === "long_text" ? 1000 : 180;
      const maxLength = Number.isFinite(requestedMaxLength)
        ? Math.min(1000, Math.max(1, requestedMaxLength))
        : defaultMaxLength;
      return {
        id,
        type: resolvedType,
        label,
        helpText: String(item.helpText || item.help_text || item.description || "").trim().slice(0, 180),
        required: item.required === true,
        position: Number.isFinite(Number(item.position)) ? Number(item.position) : index,
        options,
        min: item.min ?? item.validation?.min ?? null,
        max: item.max ?? item.validation?.max ?? null,
        maxLength
      };
    }).filter((question) => question.label).sort((a, b) => a.position - b.position);
  };

  const appendQuestionCopy = (container, question) => {
    const label = document.createElement(container.tagName === "FIELDSET" ? "legend" : "span");
    label.className = "budget-custom-question__label";
    label.textContent = question.required ? `${question.label} *` : question.label;
    container.appendChild(label);
    if (question.helpText) {
      const help = document.createElement("small");
      help.className = "budget-custom-question__help";
      help.textContent = question.helpText;
      container.appendChild(help);
    }
  };

  const renderQuoteQuestion = (question, index) => {
    const inputName = `quote_question_${question.id || index + 1}`;
    const choiceType = ["single_choice", "multiple_choice", "yes_no"].includes(question.type);
    const wrapper = document.createElement(choiceType ? "fieldset" : "label");
    wrapper.className = `budget-custom-question budget-custom-question--${question.type}` + " doke-modal-field";
    wrapper.dataset.budgetCustomQuestion = "";
    wrapper.dataset.questionId = question.id;
    wrapper.dataset.questionType = question.type;
    wrapper.dataset.questionLabel = question.label;
    wrapper.dataset.questionRequired = String(question.required);
    wrapper.dataset.questionPosition = String(question.position);
    wrapper.dataset.questionHelpText = question.helpText || "";
    wrapper.dataset.questionOptions = JSON.stringify(question.options || []);
    appendQuestionCopy(wrapper, question);

    if (choiceType) {
      const choices = document.createElement("div");
      choices.className = "budget-custom-question__choices";
      const options = question.type === "yes_no"
        ? [{ value: "Sim", label: "Sim" }, { value: "Não", label: "Não" }]
        : question.options;
      options.forEach((option, optionIndex) => {
        const optionLabel = document.createElement("label");
        optionLabel.className = "budget-custom-question__option";
        const input = document.createElement("input");
        input.className = question.type === "multiple_choice" ? "doke-checkbox" : "doke-radio";
        input.type = question.type === "multiple_choice" ? "checkbox" : "radio";
        input.name = inputName;
        input.value = option.value;
        if (question.required && question.type !== "multiple_choice" && optionIndex === 0) input.required = true;
        const text = document.createElement("span");
        text.textContent = option.label;
        optionLabel.append(input, text);
        choices.appendChild(optionLabel);
      });
      wrapper.appendChild(choices);
      return wrapper;
    }

    const input = document.createElement(question.type === "long_text" ? "textarea" : "input");
    input.name = inputName;
    input.required = question.required;
    input.className = question.type === "long_text" ? "doke-textarea" : "doke-input";
    if (question.type === "number") {
      input.type = "number";
      if (question.min != null) input.min = String(question.min);
      if (question.max != null) input.max = String(question.max);
    } else if (question.type === "date") {
      input.type = "date";
    } else if (question.type !== "long_text") {
      input.type = "text";
      input.maxLength = question.maxLength;
    } else {
      input.maxLength = question.maxLength;
      input.rows = 4;
    }
    wrapper.appendChild(input);
    return wrapper;
  };

  const renderCustomQuestions = (serviceItem) => {
    const region = pageRoot.querySelector("[data-budget-custom-questions]");
    const list = pageRoot.querySelector("[data-budget-custom-question-list]");
    if (!region || !list) return [];
    const questions = getQuoteQuestions(serviceItem);
    list.replaceChildren(...questions.map(renderQuoteQuestion));
    region.hidden = questions.length === 0;
    region.dataset.questionCount = String(questions.length);
    return questions;
  };

  const collectCustomAnswers = () => [...form.querySelectorAll("[data-budget-custom-question]")].map((wrapper) => {
    const controls = [...wrapper.querySelectorAll("input, textarea, select")];
    const questionType = wrapper.dataset.questionType || "short_text";
    let answer = "";
    if (questionType === "multiple_choice") {
      answer = controls.filter((control) => control.checked).map((control) => control.value);
    } else if (["single_choice", "yes_no"].includes(questionType)) {
      answer = controls.find((control) => control.checked)?.value || "";
    } else {
      answer = controls[0]?.value?.trim?.() || controls[0]?.value || "";
    }
    return {
      questionId: wrapper.dataset.questionId || "",
      questionSnapshot: {
        id: wrapper.dataset.questionId || "",
        type: questionType,
        label: wrapper.dataset.questionLabel || "",
        required: wrapper.dataset.questionRequired === "true",
        position: Number(wrapper.dataset.questionPosition || 0),
        helpText: wrapper.dataset.questionHelpText || "",
        options: (() => {
          try {
            return JSON.parse(wrapper.dataset.questionOptions || "[]");
          } catch {
            return [];
          }
        })()
      },
      answer
    };
  });

  const renderCustomAnswersReview = () => {
    const region = pageRoot.querySelector("[data-budget-review-custom-answers]");
    const list = pageRoot.querySelector("[data-budget-review-custom-answer-list]");
    if (!region || !list || !form) return;
    const answered = collectCustomAnswers().filter((item) => Array.isArray(item.answer) ? item.answer.length : String(item.answer || "").trim());
    list.replaceChildren(...answered.map((item) => {
      const row = document.createElement("article");
      row.className = "budget-review-answers__item";
      const label = document.createElement("span");
      label.textContent = item.questionSnapshot.label;
      const value = document.createElement("strong");
      value.textContent = Array.isArray(item.answer) ? item.answer.join(", ") : String(item.answer);
      row.append(label, value);
      return row;
    }));
    region.hidden = answered.length === 0;
  };

  const syncQuoteFormPresentation = (serviceItem) => {
    const quoteMode = String(serviceItem?.quoteMode || "default").trim().toLowerCase();
    pageRoot.dataset.quoteMode = quoteMode;
    const title = pageRoot.querySelector("[data-budget-details-title]");
    const description = pageRoot.querySelector("[data-budget-details-description]");
    if (quoteMode === "custom") {
      if (title) title.textContent = "Sobre o servi\u00e7o";
      if (description) description.textContent = "Responda ao profissional e conte o que precisa.";
    } else {
      if (title) title.textContent = "Conte o que voc\u00ea precisa";
      if (description) description.textContent = "Descreva o que precisa.";
    }
  };

  const prefillServiceFields = (serviceItem) => {
    if (!form || !serviceItem) return;
    const categoryValue = serviceItem.category || serviceItem.catégory || serviceItem.title || "";
    const categoryInput = form.querySelector('[data-budget-service-category]');
    if (categoryInput) categoryInput.value = categoryValue;
    syncQuoteFormPresentation(serviceItem);
  };

  const hydrateServiceContext = () => {
    if (!serviceId) return Promise.reject(new Error("Serviço não informado. Abra o anúncio e solicite o orçamento novamente."));
    if (!window.Doke?.services?.services?.getById) return Promise.reject(new Error("Serviço de anúncios indisponível."));

    return window.Doke.services.services.getById(serviceId).then((serviceItem) => {
      if (!pageRoot.isConnected) return null;
      if (lifecycle.isOwner(serviceItem)) throw new Error("Este an\u00fancio pertence a voc\u00ea.");
      if (!serviceItem) throw new Error("Este anúncio não foi encontrado.");
      if (String(serviceItem.status || "draft").toLowerCase() !== "active") {
        throw new Error("Este anúncio não está aceitando novos pedidos.");
      }
      const moderationStatus = String(serviceItem.moderationStatus || "published").toLowerCase();
      const hasApprovedVersion = Boolean(serviceItem.approvedVersionId || serviceItem.approved_version_id);
      const approvedContentRemainsPublic = moderationStatus === "changes_required" && hasApprovedVersion;
      if (!["published", "changes_pending_review"].includes(moderationStatus) && !approvedContentRemainsPublic) {
        throw new Error("Este anúncio ainda não foi aprovado para receber pedidos.");
      }
      if (String(serviceItem.quoteMode || "default").toLowerCase() === "disabled") {
        throw new Error("Este profissional recebe somente conversas neste anúncio. Volte ao anúncio e use o botão Conversar.");
      }

      selectedService = serviceItem;
      provider = serviceItem.providerName || serviceItem.professionalName || "Profissional Kontrat";
      service = normalizeBudgetLabel(serviceItem.title || serviceItem.detailTitle || serviceItem.category || "Serviço selecionado");
      professionalId = serviceItem.professionalId || serviceItem.providerId || serviceItem.ownerId || professionalId;
      professionalProfileId = serviceItem.professionalProfileId || serviceItem.profileId || "";
      syncBudgetContext();
      renderServiceContext(serviceItem);
      prefillServiceFields(serviceItem);
      renderCustomQuestions(serviceItem);
      pageRoot.dispatchEvent(new CustomEvent("doke:budget-service-context", {
        detail: {
          service: serviceItem,
          provider,
          professionalId,
          professionalProfileId
        }
      }));
      return serviceItem;
    });
  };

  const showSuccessScreen = (order) => {
      window.DokeFormAutosave?.clear(form);
    if (!successScreen || !order) {
      if (typeof window.DokeNavigate === 'function') {
        window.DokeNavigate(`${successUrl}?order=${encodeURIComponent(order?.id || "")}`, { source: 'budget-success' });
      }
      return;
    }

    const orderId = order.id || "";
    const orderUrl = `${successUrl}?order=${encodeURIComponent(orderId)}`;
    if (successOrderLink) successOrderLink.href = orderUrl;
    if (successConversationLink) {
      successConversationLink.href = `mensagens.html?order=${encodeURIComponent(orderId)}`;
      successConversationLink.hidden = !orderId;
    }
    if (successProvider) successProvider.textContent = order.providerName || order.provider || provider || "o profissional";
    if (successService) successService.textContent = order.serviceTitle || order.service || order.title || service || "Serviço solicitado";

    if (!pageRoot.isConnected) return;
    successScreen.hidden = false;
    if (typeof successScreen.showModal === "function" && !successScreen.open) {
      successScreen.showModal();
    } else {
      successScreen.setAttribute("open", "");
    }

    lifecycle.onSuccess(order);
    window.dispatchEvent(new CustomEvent("doke:quote-success", { detail: { order } }));

    const focusTarget = successOrderLink || successScreen.querySelector("[data-budget-success-close]") || successScreen;
    window.setTimeout(() => focusTarget?.focus?.({ preventScroll: true }), 120);
  };

  const closeSuccessScreen = () => {
    if (!successScreen) return;
    if (typeof successScreen.close === "function" && successScreen.open) {
      successScreen.close();
    } else {
      successScreen.removeAttribute("open");
      successScreen.hidden = true;
    }
  };

  successScreen?.querySelectorAll("[data-budget-success-close]").forEach((button) => {
    button.addEventListener("click", closeSuccessScreen);
  });

  successScreen?.addEventListener("click", (event) => {
    if (event.target === successScreen) closeSuccessScreen();
  });

  successScreen?.addEventListener("close", () => {
    successScreen.hidden = true;
  });

  syncBudgetContext();
  window.DokeUiSelect?.enhanceAll(pageRoot);

  const getStoredOrders = () => {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(ordersStorageKey) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const compactOrderForStorage = (order) => {
    if (!order || typeof order !== "object") return order;
    return Object.assign({}, order, {
      attachments: Array.isArray(order.attachments)
        ? order.attachments.map((attachment) => Object.assign({}, attachment, {
          url: "",
          previewable: false,
          tooLarge: attachment.tooLarge || Boolean(attachment.url)
        }))
        : []
    });
  };

  const safeSetStorage = (storage, key, value) => {
    try {
      storage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      try {
        storage.setItem(key, JSON.stringify(compactOrderForStorage(value)));
        return true;
      } catch {
        return false;
      }
    }
  };

  const formatCreatédAt = (value) => {
    if (!value) return "Agora";
    const daté = new Date(value);
    if (Number.isNaN(daté.getTime())) return "Agora";
    return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(daté);
  };

  if (form) {
    const detailsInput = form.querySelector("[data-details-input]");
    const filesInput = form.querySelector('input[type="file"]');
    const filesList = form.querySelector("[data-files-list]");
    const choiceGroups = [...form.querySelectorAll("[data-choice-group]")];
    const addressRequiredInput = form.querySelector("[data-address-required]");
    const locationBox = form.querySelector("[data-budget-location]");
    const locationInputs = [...form.querySelectorAll("[data-budget-location-input]")];
    const stateField = form.querySelector("[data-budget-state]");


    const panels = [...form.querySelectorAll("[data-step-panel]")];
    const prevButton = form.querySelector("[data-step-prev]");
    const nextButton = form.querySelector("[data-step-next]");
    const submitButton = form.querySelector("[data-step-submit]");
    let currentStep = 0;
    let savedLocation = null;

    const catégoryInput = form.querySelector('[data-budget-service-category]');
    const applyServiceCategory = () => {
      if (!service || !(selectedService || serviceId || explicitServiceLabel)) return;
      const normalized = formatTitleCase(selectedService?.category || selectedService?.catégory || service);
      if (catégoryInput) catégoryInput.value = normalized;
    };
    applyServiceCategory();
    pageRoot.addEventListener("doke:budget-service-context", applyServiceCategory);

    const readDefaultLocation = () => {
      const node = pageRoot.querySelector("[data-budget-default-location]");
      if (!node) return null;
      try {
        const parsed = JSON.parse(node.textContent || "null");
        return parsed && typeof parsed === "object" ? parsed : null;
      } catch {
        return null;
      }
    };

    const readStoredLocation = () => {
      try {
        const parsed = JSON.parse(window.localStorage.getItem(defaultLocationKey) || "null");
        return parsed && typeof parsed === "object" ? parsed : readDefaultLocation();
      } catch {
        return readDefaultLocation();
      }
    };

    const isRemoteService = () => String(selectedService?.serviceMode || "").trim().toLowerCase() === "online";

    const approximateLocation = (address) => isRemoteService() ? {} : ({
      bairro: String(address?.bairro || "").trim(),
      cidade: String(address?.cidade || "").trim(),
      uf: String(address?.uf || "").trim().toUpperCase()
    });

    const summarizeAddress = (address) => {
      if (!address) return "";
      return [address.bairro, address.cidade, address.uf].filter(Boolean).join(" · ");
    };

    const shortAddress = (address) => [address?.bairro, address?.cidade].filter(Boolean).join(", ");

    // A UF o banco exige: vem do endereço salvo ou da região do anúncio ("Cidade, UF"). Só é perguntada se faltar.
    const serviceState = () => /[,\/-]\s*([A-Z]{2})\s*$/.exec(String(selectedService?.location || selectedService?.serviceRegion || ""))?.[1] || "";

    const applySavedLocation = (address) => {
      savedLocation = { ...address, uf: String(address?.uf || serviceState()).toUpperCase() };
      locationInputs.forEach((input) => { input.value = savedLocation[input.dataset.budgetLocationInput] || ""; });
      if (stateField) stateField.hidden = Boolean(savedLocation.uf);
      if (addressRequiredInput) addressRequiredInput.value = summarizeAddress(savedLocation);
    };

    // Endereço salvo e completo aparece pronto; os campos só abrem a pedido ou quando falta algo.
    const savedCard = form.querySelector("[data-budget-saved-address]");
    const otherAddressButton = form.querySelector("[data-budget-other-address]");
    let fromSaved = false;
    let editingAddress = false;
    const syncAddressView = () => {
      const remote = isRemoteService();
      const ready = !remote && fromSaved && !editingAddress && Boolean(savedLocation?.bairro && savedLocation?.cidade && savedLocation?.uf);
      if (savedCard) {
        savedCard.hidden = !ready;
        savedCard.querySelector("strong").textContent = ready ? shortAddress(savedLocation) : "";
      }
      if (otherAddressButton) otherAddressButton.hidden = !ready;
      if (locationBox) locationBox.hidden = remote || ready;
    };
    const editAddress = () => { editingAddress = true; syncAddressView(); };
    otherAddressButton?.addEventListener("click", () => {
      editAddress();
      locationInputs[0]?.focus({ preventScroll: true });
    });
    const syncAddressRequirement = () => {
      applySavedLocation(savedLocation);
      syncAddressView();
    };
    pageRoot.addEventListener("doke:budget-service-context", syncAddressRequirement);
    syncAddressRequirement();

    locationInputs.forEach((input) => input.addEventListener("input", () => {
      input.setCustomValidity("");
      editingAddress = true;
      savedLocation = { ...savedLocation, [input.dataset.budgetLocationInput]: input.value };
      if (addressRequiredInput) addressRequiredInput.value = summarizeAddress(savedLocation);
    }));

    // O endereço salvo preenche os campos, sem apagar o que a pessoa já escreveu.
    let prefilled = null;
    void window.KontratBudgetAddress.prefillLocation({
      read: () => prefilled,
      save: (address) => {
        prefilled = address;
        const typed = Object.fromEntries(locationInputs.filter((input) => input.value.trim()).map((input) => [input.dataset.budgetLocationInput, input.value]));
        applySavedLocation({ ...address, ...typed });
        fromSaved = true;
        syncAddressView();
      },
      readStored: readStoredLocation
    });

    const missingLocationInput = () => locationInputs.find((input) => input.dataset.budgetLocationInput === "uf"
      ? !/^[A-Z]{2}$/i.test(input.value.trim()) : !input.value.trim());

    const syncFiles = () => {
      if (!filesInput || !filesList) return;
      const files = [...(filesInput.files || [])];
      filesList.innerHTML = "";
      filesList.hidden = files.length === 0;
      files.forEach((file) => {
        const item = document.createElement("span");
        item.textContent = file.name;
        filesList.appendChild(item);
      });
    };

    const getSelectedAttachmentFiles = () => [...(filesInput?.files || [])];

    const validateSelectedAttachments = (files) => {
      const repository = window.Doke?.repositories?.attachments;
      if (!files?.length || !repository?.validateFiles) return files || [];
      if (files.some((file) => String(file.type || "").startsWith("video/"))) {
        throw new Error("Vídeo ainda não é aceito. Envie fotos ou PDF.");
      }
      return repository.validateFiles(files, { maxFiles: 8 });
    };

    const desiredDateInput = form.elements.namedItem("data");
    const validateDesiredDateFormat = () => {
      if (!desiredDateInput) return;
      const value = desiredDateInput.value;
      const invalid = value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-"));
      const past = !invalid && value && value < toDateValue(new Date());
      desiredDateInput.setCustomValidity(invalid ? "Informe uma data com ano de quatro dígitos." : past ? "Escolha hoje ou uma data futura." : "");
    };
    desiredDateInput?.addEventListener("input", validateDesiredDateFormat);

    // Serviço online não pergunta onde.
    const steps = () => panels.filter((panel) => panel.dataset.stepPanel !== "local" || !isRemoteService());
    const detailsError = form.querySelector("[data-details-error]");
    const detailsTooShort = () => Boolean(detailsInput) && detailsInput.value.trim().length < 20;

    const validatéStep = (index) => {
      const panel = steps()[index];
      if (!panel) return true;
      if (panel.contains(detailsInput) && detailsTooShort()) {
        if (detailsError) detailsError.hidden = false;
        detailsInput.focus({ preventScroll: true });
        return false;
      }
      const missing = panel.dataset.stepPanel === "local" ? missingLocationInput() : null;
      if (missing) {
        editAddress();
        const label = { bairro: "Informe o bairro.", cidade: "Informe a cidade.", uf: "Informe a UF com duas letras." };
        missing.closest("[hidden]")?.removeAttribute("hidden");
        missing.setCustomValidity(label[missing.dataset.budgetLocationInput]);
        missing.reportValidity();
        missing.focus({ preventScroll: true });
        return false;
      }
      const requiredMultipleChoice = [...panel.querySelectorAll('[data-budget-custom-question][data-question-required="true"][data-question-type="multiple_choice"]')];
      for (const question of requiredMultipleChoice) {
        const inputs = [...question.querySelectorAll('input[type="checkbox"]')];
        const firstInput = inputs[0];
        if (!inputs.some((input) => input.checked)) {
          firstInput?.setCustomValidity("Selecione pelo menos uma opção.");
          firstInput?.reportValidity();
          firstInput?.focus({ preventScroll: true });
          return false;
        }
        firstInput?.setCustomValidity("");
      }
      validateDesiredDateFormat();
      const fields = [...panel.querySelectorAll("input, select, textarea")].filter((field) => {
        if (field.type === "hidden" || field.type === "file") return false;
        if (field.type === "checkbox") return field.required;
        return true;
      });
      for (const field of fields) {
        if (!field.checkValidity()) {
          field.reportValidity();
          return false;
        }
      }
      return true;
    };

    const dateBox = form.querySelector("[data-budget-date]");
    const dateToggle = form.querySelector("[data-budget-date-toggle]");
    const showDate = () => {
      if (dateBox) dateBox.hidden = false;
      if (dateToggle) dateToggle.hidden = true;
    };
    dateToggle?.addEventListener("click", () => {
      showDate();
      desiredDateInput?.focus({ preventScroll: true });
    });

    const fillReview = () => {
      renderCustomAnswersReview();
      const data = new FormData(form);
      const show = (key, value) => {
        const node = pageRoot.querySelector("[data-budget-review-" + key + "]");
        if (node) node.textContent = value;
        const row = pageRoot.querySelector('[data-budget-row="' + key + '"]');
        if (row) row.hidden = !value;
      };
      const date = String(data.get("data") || "");
      show("description", String(data.get("detalhes") || "").trim());
      show("files", getSelectedAttachmentFiles().map(file => file.name).join(", "));
      const day = date ? [date.split("-").reverse().join("/"), PERIOD_PHRASES[data.get("turno")]].filter(Boolean).join(", ") : "";
      show("date", [String(data.get("urgencia") || "Sem pressa"), day].filter(Boolean).join(" \u00b7 "));
      show("address", isRemoteService() ? "" : shortAddress(savedLocation));
    };

    const goToStep = (index) => {
      const visible = steps();
      currentStep = Math.max(0, Math.min(index, visible.length - 1));
      const last = currentStep === visible.length - 1;
      showSubmissionStatus("", "idle");
      if (submitButton) submitButton.textContent = "Enviar pedido";
      panels.forEach((panel) => {
        const active = panel === visible[currentStep];
        panel.hidden = !active;
        panel.classList.toggle("is-active", active);
      });
      if (desiredDateInput?.value) showDate();
      window.DokeGuidedProgress?.update(pageRoot, currentStep + 1, visible.length);
      if (prevButton) prevButton.hidden = currentStep === 0;
      if (nextButton) nextButton.hidden = last;
      if (submitButton) submitButton.hidden = !last;
      if (currentStep > 0) recordQuoteProgress(currentStep);
      if (last) {
        fillReview();
        recordQuoteCompleted(currentStep);
      }
      const scrollTarget = pageRoot.querySelector("#budget-request-dialog .doke-modal-body");
      if (scrollTarget) scrollTarget.scrollTop = 0;
    };

    pageRoot.querySelectorAll("[data-budget-edit]").forEach((button) => {
      button.addEventListener("click", () => goToStep(steps().findIndex((panel) => panel.dataset.stepPanel === button.dataset.budgetEdit)));
    });

    detailsInput?.addEventListener("input", () => {
      if (detailsError && !detailsTooShort()) detailsError.hidden = true;
      recordQuoteStarted(currentStep);
      scheduleQuoteProgress(currentStep);
    });
    filesInput?.addEventListener("change", () => {
      syncFiles();
      recordQuoteStarted(currentStep);
      scheduleQuoteProgress(currentStep);
    });
    form.addEventListener("input", (event) => {
      if (!event.target.closest?.("[data-budget-custom-question]")) return;
      recordQuoteStarted(currentStep);
      scheduleQuoteProgress(currentStep);
    });
    form.addEventListener("change", (event) => {
      if (!event.target.closest?.("[data-budget-custom-question]")) return;
      recordQuoteStarted(currentStep);
      scheduleQuoteProgress(currentStep);
    });

    choiceGroups.forEach((group) => {
      const input = group.parentElement?.querySelector("[data-choice-input]");
      const buttons = [...group.querySelectorAll("[data-choice-value]")];
      buttons.forEach((button) => {
        button.addEventListener("click", () => {
          recordQuoteStarted(currentStep);
          buttons.forEach((item) => item.classList.remove("is-active"));
          button.classList.add("is-active");
          if (input) input.value = button.dataset.choiceValue || "";
          scheduleQuoteProgress(currentStep);
        });
      });
    });

    nextButton?.addEventListener("click", () => {
      recordQuoteStarted(currentStep);
      if (!validatéStep(currentStep)) return;
      goToStep(currentStep + 1);
    });

    prevButton?.addEventListener("click", () => goToStep(currentStep - 1));
    submitButton?.addEventListener("click", (event) => {
      event.preventDefault();
      if (currentStep !== steps().length - 1) return;
      if (typeof form.requestSubmit === "function") {
        form.requestSubmit();
      } else {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      }
    });
    goToStep(0);

    // Keep the same command across retries, including a lost create response.
    let submissionIntent = null;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (currentStep !== steps().length - 1) {
        if (validatéStep(currentStep)) goToStep(currentStep + 1);
        return;
      }
      if (!validatéStep(currentStep)) return;
      for (let i = 0; i < steps().length; i++) {
        if (!validatéStep(i)) { goToStep(i); return; }
      }
      if (form.dataset.submitState === "loading" || form.dataset.submitState === "submitted") return;
      form.dataset.submitState = "loading";
      const body = form.querySelector(".doke-modal-body");
      const restoreSubmitButton = (label = "Enviar pedido") => {
        form.dataset.submitState = "idle";
        if (body) body.inert = false;
        if (prevButton) prevButton.disabled = false;
        if (submitButton) {
          submitButton.disabled = false;
          submitButton.removeAttribute("aria-busy");
          submitButton.textContent = label;
        }
      };
      try {
      showSubmissionStatus("Enviando sua solicita\u00e7\u00e3o...", "loading");
      if (body) body.inert = true;
      if (prevButton) prevButton.disabled = true;
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.setAttribute("aria-busy", "true");
        submitButton.textContent = "Enviando...";
      }
      const data = new FormData(form);
      const createdAt = new Date().toISOString();
      const requestCategory = data.get("catégoria") || selectedService?.category || selectedService?.catégory || "";
      const serviceName = selectedService?.title || service || requestCategory;
      const customAnswers = collectCustomAnswers();
      const quoteTemplate = selectedService?.quoteTemplate || selectedService?.budgetTemplate || {};
      const ordersService = window.Doke?.services?.orders;
      const attachmentsRepository = window.Doke?.repositories?.attachments;
      const attachmentFiles = getSelectedAttachmentFiles();
      validateSelectedAttachments(attachmentFiles);

      const attachments = [];

      const payload = {
        provider,
        providerName: provider,
        providerInitials: selectedService?.providerInitials || selectedService?.avatar || "K",
        professionalId: professionalId || selectedService?.professionalId || selectedService?.providerId || "",
        providerId: professionalId || selectedService?.providerId || selectedService?.professionalId || "",
        professionalProfileId: professionalProfileId || selectedService?.professionalProfileId || "",
        serviceId: serviceId || selectedService?.id || "",
        service: serviceName,
        serviceTitle: serviceName,
        title: serviceName,
        serviceImage: getServiceImages(selectedService)[0] || "",
        serviceImages: getServiceImages(selectedService),
        serviceCategory: requestCategory || selectedService?.category || selectedService?.catégory || "",
        servicePriceMode: selectedService?.priceMode || "",
        servicePrice: selectedService?.priceValue ?? selectedService?.price ?? null,
        servicePriceLabel: selectedService?.priceLabel || "Sob orçamento",
        serviceRegion: selectedService?.location || selectedService?.serviceRegion || "",
        serviceAvailabilitySchedule: getSchedule(selectedService),
        serviceIncludedItems: selectedService?.includedItems || "",
        serviceExcludedItems: selectedService?.excludedItems || "",
        serviceMode: selectedService?.serviceMode || "",
        serviceBillingUnit: selectedService?.billingUnit || "",
        serviceSnapshot: {
          id: selectedService?.id || serviceId,
          title: selectedService?.title || serviceName,
          category: requestCategory || selectedService?.category || selectedService?.catégory || "",
          shortDescription: selectedService?.shortDescription || "",
          providerId: professionalId || selectedService?.professionalId || selectedService?.providerId || "",
          professionalProfileId: professionalProfileId || selectedService?.professionalProfileId || "",
          providerName: provider,
          providerInitials: selectedService?.providerInitials || selectedService?.avatar || "K",
          priceMode: selectedService?.priceMode || selectedService?.priceType || "",
          priceValue: selectedService?.priceValue ?? selectedService?.price ?? null,
          priceLabel: selectedService?.priceLabel || "Sob orçamento",
          billingUnit: selectedService?.billingUnit || "",
          location: selectedService?.location || selectedService?.serviceRegion || "",
          serviceMode: selectedService?.serviceMode || "",
          availabilitySchedule: getSchedule(selectedService),
          includedItems: selectedService?.includedItems || "",
          excludedItems: selectedService?.excludedItems || "",
          image: getServiceImages(selectedService)[0] || "",
          images: getServiceImages(selectedService)
        },
        requestType: "Solicitação de orçamento",
        city: approximateLocation(savedLocation).cidade || "",
        state: approximateLocation(savedLocation).uf || "",
        locationDetails: approximateLocation(savedLocation),
        property: "Não solicitado",
        urgency: data.get("urgencia") || "Sem pressa",
        desiredDate: data.get("data") || "",
        daté: data.get("data") || "",
        shift: (data.get("data") && data.get("turno")) || "Flexível",
        budget: selectedService?.priceLabel || "A definir",
        details: data.get("detalhes") || "",
        description: data.get("detalhes") || "",
        triage: {},
        quoteTemplateVersion: quoteTemplate.version || selectedService?.quoteTemplateVersion || null,
        quoteFunnelSessionKey: quoteMetricState.sessionKey,
        quoteTemplateIdentity: `${quoteTemplate.templateKind || "default"}:${quoteTemplate.personalTemplateId || quoteTemplate.templateId || "default"}:${quoteTemplate.source || "default"}`,
        quoteAnswers: customAnswers,
        quoteQuestionsSnapshot: customAnswers.map((item) => item.questionSnapshot),
        area: "",
        attachments,
        status: "pending",
        statusLabel: "Aguardando resposta",
        nextAction: "Acompanhar pedido",
        createdAt,
        creatédAt: createdAt,
        updatedAt: createdAt
      };

        if (typeof ordersService?.create !== "function") {
          throw new Error("O serviço de pedidos não está disponível. Tente novamente em instantes.");
        }
        if (attachmentFiles.length && (typeof attachmentsRepository?.uploadOrderFiles !== "function")) {
          throw new Error("O serviço de anexos não está disponível. Tente novamente em instantes.");
        }
        const latestService = await window.Doke?.services?.services?.getById?.(serviceId);
        if (!latestService || String(latestService.status || "active").toLowerCase() !== "active") {
          throw new Error("Este anúncio não está mais aceitando novos pedidos.");
        }
        const signature = JSON.stringify({
          actorId: window.Doke?.session?.getCurrentUser?.()?.id || '',
          ...payload, createdAt: null, creatédAt: null, updatedAt: null
        });
        if (!submissionIntent || submissionIntent.signature !== signature) {
          submissionIntent = { signature, payload: { ...payload, idempotencyKey: createMetricToken("quote-command") }, order: null, sent: new Map() };
        }
        let savedOrder = submissionIntent.order || await ordersService.create(submissionIntent.payload);
        if (!savedOrder?.id) {
          throw new Error("O envio não foi confirmado. Tente novamente para verificar sua solicitação.");
        }
        submissionIntent.order = savedOrder;

        if (attachmentFiles.length) {
          if (!attachmentsRepository?.uploadOrderFiles) {
            throw new Error("O serviço de anexos não está disponível. Recarregue a página e tente novamente.");
          }
          // Um arquivo por vez: ao tentar de novo, o que já foi enviado não é repetido.
          try {
            for (const file of attachmentFiles) {
              const key = [file.name, file.size, file.lastModified].join("|");
              if (submissionIntent.sent.has(key)) continue;
              const [uploaded] = await attachmentsRepository.uploadOrderFiles(savedOrder.id, [file]);
              submissionIntent.sent.set(key, uploaded);
            }
          } catch (error) {
            throw new Error("Seu pedido foi criado, mas uma foto não foi enviada. Tente novamente ou remova o arquivo.");
          }
          // Só o modo local guarda a lista dentro do pedido; no servidor os detalhes leem a pasta.
          if (ordersService.getOrdersProviderStatus?.().mockDevelopmentActive === true) {
            const updatedOrder = await ordersService.updateAttachments(savedOrder.id, [...submissionIntent.sent.values()]);
            if (!updatedOrder?.id || updatedOrder.id !== savedOrder.id) {
              throw new Error("Não foi possível confirmar os anexos do pedido. Tente novamente.");
            }
            savedOrder = updatedOrder;
          }
        }

        recordQuoteSubmitted(savedOrder);
        safeSetStorage(window.sessionStorage, storageKey, savedOrder);
        safeSetStorage(window.sessionStorage, "doke.quoteOverlay", savedOrder);
        showSubmissionStatus("", "idle");
        form.dataset.submitState = "submitted";
        if (!lifecycle.isLeaving()) showSuccessScreen(savedOrder);
        else window.dispatchEvent(new CustomEvent("doke:quote-success", { detail: { order: savedOrder } }));
      } catch (error) {
        restoreSubmitButton("Tentar novamente");
        if (!lifecycle.isLeaving()) {
          showSubmissionStatus(window.KontratErrorText(error, "N\u00e3o foi poss\u00edvel enviar o or\u00e7amento agora. Tente novamente."), "error");
          submitButton?.focus({ preventScroll: true });
        }
      } finally {
        lifecycle.onSettled();
      }
    });
  }

  // Quem veio do guia da busca, ou de um pedido que não foi para a frente, não escreve de novo o que já contou.
  const fillFromGuide = () => {
    const field = form?.querySelector("[data-details-input]");
    let told = null;
    try { told = JSON.parse(window.sessionStorage.getItem("kontrat.guide.request") || "null"); } catch {}
    const kind = (value) => String(value || "").trim().toLowerCase();
    const sameKind = kind(told?.category) && kind(told.category) === kind(selectedService?.category);
    if (!field || field.value.trim() || !told || !(told.service === String(serviceId) || sameKind)) return;
    field.value = String(told.text || "").slice(0, field.maxLength > 0 ? field.maxLength : 1000);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    try { window.sessionStorage.removeItem("kontrat.guide.request"); } catch {}
  };

  return hydrateServiceContext().then(() => { fillFromGuide(); hydration.mark("service-context"); }).catch(error => hydration.error(error));
};
window.KontratBudgetFlow = createBudgetFlow;
