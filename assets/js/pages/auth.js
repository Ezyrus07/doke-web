const authService = window.DokeAuth || null;
const PENDING_EMAIL_KEY = "kontrat:confirm-email";

document.querySelectorAll("[data-toggle-password]").forEach((button) => {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.togglePassword || "");
    if (!input) return;

    const nextType = input.type === "password" ? "text" : "password";
    input.type = nextType;
    button.setAttribute(
      "aria-label",
      nextType === "password" ? "Mostrar senha" : "Ocultar senha"
    );
  });
});

document.querySelectorAll("[data-handle-input]").forEach((input) => {
  const wrapper = input.closest(".auth-input--prefix");
  if (!wrapper) return;

  const renderHandle = () => {
    wrapper.classList.toggle("is-active", input.value.trim().length > 0);
  };

  input.addEventListener("input", renderHandle);
  renderHandle();
});

function applyPhoneMask(value) {
  const digits = String(value || "").replace(/\D/g, "").slice(0, 11);

  if (!digits) return "";
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 11) {
    const middle = digits.length === 11 ? 7 : 6;
    return `(${digits.slice(0, 2)}) ${digits.slice(2, middle)}-${digits.slice(middle)}`;
  }

  return value;
}

document.querySelectorAll("[data-phone-mask]").forEach((input) => {
  input.addEventListener("blur", () => {
    const raw = input.value.trim();
    if (!raw || /[A-Za-z@]/.test(raw)) return;
    input.value = applyPhoneMask(raw);
  });
});

function scorePassword(value) {
  let score = 0;
  if (value.length >= 8) score += 1;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score += 1;
  if (/\d/.test(value)) score += 1;
  if (/[^A-Za-z0-9]/.test(value)) score += 1;
  return score;
}

document.querySelectorAll("[data-password-strength]").forEach((input) => {
  const meter = input
    .closest(".auth-field")
    ?.nextElementSibling;

  const bars = meter && meter.classList.contains("auth-password-strength")
    ? Array.from(meter.querySelectorAll("[data-strength-bar]"))
    : [];
  const label = meter ? meter.nextElementSibling : null;

  if (!bars.length) return;

  const renderStrength = () => {
    const value = input.value.trim();
    const score = scorePassword(value);
    const hasValue = value.length > 0;

    meter.classList.toggle("is-empty", !hasValue);

    bars.forEach((bar, index) => {
      bar.classList.toggle("is-on", hasValue && index < score);
    });

    if (label && label.hasAttribute("data-strength-label")) {
      label.classList.toggle("is-empty", !hasValue);

      if (!hasValue) {
        label.textContent = "";
      } else if (score <= 1) {
        label.textContent = "Senha fraca";
      } else if (score <= 2) {
        label.textContent = "Senha moderada";
      } else {
        label.textContent = "Senha forte";
      }
    }
  };

  input.addEventListener("input", renderStrength);
  renderStrength();
});

function setFeedback(element, tone, message) {
  if (!element) return;

  if (!message) {
    element.textContent = "";
    element.className = "auth-feedback is-hidden";
    return;
  }

  element.textContent = message;
  element.className = `auth-feedback auth-feedback--${tone}`;
}

function setButtonLoading(button, isLoading, loadingLabel) {
  if (!button) return;

  if (!button.dataset.defaultLabel) {
    button.dataset.defaultLabel = button.textContent.trim();
  }

  button.disabled = isLoading;
  button.textContent = isLoading ? loadingLabel : button.dataset.defaultLabel;
}

function getPostAuthRedirect() {
  if (authService && typeof authService.getNextUrl === "function") {
    return authService.getNextUrl("../inicio.html");
  }

  const params = new URLSearchParams(window.location.search);
  const next = params.get("next");
  return next || "../inicio.html";
}

function resolvePostAuthTarget() {
  const fallback = new URL("../inicio.html", window.location.href);
  let target;

  try {
    target = new URL(getPostAuthRedirect(), window.location.href);
  } catch (error) {
    target = fallback;
  }

  if (target.origin !== window.location.origin) target = fallback;

  const pathname = target.pathname.toLowerCase();
  if (pathname.endsWith("/auth/login.html") ||
      pathname.endsWith("/auth/cadastro.html") ||
      pathname.endsWith("/auth/esqueci-senha.html")) {
    target = fallback;
  }

  const adminRoute = window.DokeAuth?.routes?.restrictAdminDestination(
    target.pathname,
    authService?.getAuthContext?.()
  );
  return adminRoute ? new URL(adminRoute, fallback).href : target.href;
}

function redirectAfterAuth() {
  const target = resolvePostAuthTarget();
  document.documentElement.dataset.authRedirecting = "true";

  window.setTimeout(() => {
    if (window.location.href !== target) window.location.replace(target);
  }, 700);

  window.location.replace(target);
}

function isStrongPassword(password) {
  return scorePassword(password) >= 3;
}

const loginForm = document.querySelector("[data-auth-login]");

if (authService && loginForm) {
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const loginInput = document.getElementById("email-login");
    const passwordInput = document.getElementById("senha-login");
    const submitButton = loginForm.querySelector("[data-auth-submit]");
    const feedback = loginForm.querySelector("[data-auth-feedback]");

    const login = loginInput ? loginInput.value.trim() : "";
    const password = passwordInput ? passwordInput.value : "";

    if (!login || !password) {
      setFeedback(feedback, "error", "Preencha o acesso e a senha para entrar.");
      return;
    }

    let redirecting = false;
    try {
      setButtonLoading(submitButton, true, "Entrando...");
      setFeedback(feedback, "success", "Validando seu acesso...");
      const user = await authService.signIn({ login, password });
      window.DokeHeaderProfileMount?.mount?.();
      document.dispatchEvent(new CustomEvent("doke:auth-login-success", { detail: { user } }));
      redirecting = true;
      setButtonLoading(submitButton, true, "Redirecionando...");
      setFeedback(feedback, "success", user.reactivated ? 'Sua conta foi reativada. Redirecionando...' : `Acesso liberado. Bem-vindo, ${user.name}. Redirecionando...`);
      redirectAfterAuth();
    } catch (error) {
      if (error.code === "email_not_confirmed") {
        // Falta só confirmar: leva à etapa. O e-mail vai pela sessão, não pelo endereço.
        redirecting = true;
        window.sessionStorage.setItem(PENDING_EMAIL_KEY, login);
        const back = new URLSearchParams(window.location.search).get("next");
        window.DokeNavigate("cadastro.html?etapa=confirmar" + (back ? "&next=" + encodeURIComponent(back) : ""));
        return;
      }
      setFeedback(feedback, "error", window.KontratErrorText(error));
    } finally {
      if (!redirecting) setButtonLoading(submitButton, false, "Entrar");
    }
  });
}

// Quem veio de outra tela continua sabendo para onde voltar ao trocar entre entrar e criar conta.
const returnTo = new URLSearchParams(window.location.search).get("next");
if (returnTo) {
  document.querySelectorAll('a[href="login.html"], a[href="cadastro.html"]').forEach((link) => {
    link.setAttribute("href", link.getAttribute("href") + "?next=" + encodeURIComponent(returnTo));
  });
}

const signupForm = document.querySelector("[data-auth-signup]");

if (authService && signupForm) {
  signupForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const usernameInput = document.getElementById("usuario-cadastro");
    const nameInput = document.getElementById("nome-cadastro");
    const emailInput = document.getElementById("email-cadastro");
    const passwordInput = document.getElementById("senha-cadastro");
    const submitButton = signupForm.querySelector("[data-auth-submit]");
    const feedback = signupForm.querySelector("[data-auth-feedback]");

    const handle = usernameInput ? usernameInput.value.trim() : "";
    const name = nameInput ? nameInput.value.trim() : "";
    const email = emailInput ? emailInput.value.trim() : "";
    const password = passwordInput ? passwordInput.value : "";

    if (!handle || !name || !email || !password) {
      setFeedback(feedback, "error", "Preencha nome de usuário, nome que aparece, e-mail e senha.");
      return;
    }

    if (!authService.isEmail(email)) {
      setFeedback(feedback, "error", "Digite um e-mail válido para continuar.");
      return;
    }

    if (!isStrongPassword(password)) {
      setFeedback(feedback, "error", "Use uma senha mais forte para criar a conta.");
      return;
    }

    try {
      setButtonLoading(submitButton, true, "Criando conta...");
      setFeedback(feedback, "success", "Preparando seu acesso na Kontrat...");
      // A consulta do usuário fica depois do "Criando conta...": ela pode demorar.
      const usernameCheck = await authService.checkUsernameAvailability(handle);
      if (!usernameCheck.available) {
        setFeedback(feedback, "error", usernameCheck.reason || "Escolha outro usuário.");
        usernameInput?.focus();
        return;
      }
      const user = await authService.register({ name, handle: usernameCheck.handle, email, password, role: "client" });
      if (user.pendingConfirmation) {
        // O Supabase responde igual para e-mail novo e já cadastrado; o texto vale para os dois.
        feedback?.classList.add("is-hidden");
        showConfirmationStep(email);
      } else {
        setFeedback(feedback, "success", `Conta criada com sucesso. Bem-vindo, ${user.name}. Redirecionando...`);
        window.DokeHeaderProfileMount?.mount?.();
        document.dispatchEvent(new CustomEvent("doke:auth-login-success", { detail: { user } }));
        setButtonLoading(submitButton, true, "Redirecionando...");
        redirectAfterAuth();
      }
    } catch (error) {
      setFeedback(feedback, "error", window.KontratErrorText(error));
    } finally {
      setButtonLoading(submitButton, false, "Criar conta");
    }
  });
}


// Confirmar o e-mail é a etapa seguinte: o formulário sai da tela.
const confirmationStep = document.querySelector("[data-confirmation-panel]");

function showConfirmationStep(email) {
  confirmationStep.querySelector("[data-confirmation-email]").textContent = email;
  document.querySelector("[data-signup-title]").textContent = "Confirme seu e-mail";
  signupForm.hidden = true;
  confirmationStep.hidden = false;
  window.scrollTo(0, 0);
}

// Quem tentou entrar sem confirmar chega direto nesta etapa.
const pendingEmail = new URLSearchParams(window.location.search).get("etapa") === "confirmar"
  && window.sessionStorage.getItem(PENDING_EMAIL_KEY);
if (confirmationStep && pendingEmail) showConfirmationStep(pendingEmail);

const resendButton = confirmationStep?.querySelector("[data-confirmation-resend]");
// O servidor só aceita outro envio depois de um minuto: o botão mostra quanto falta.
function startResendCountdown(seconds) {
  setButtonLoading(resendButton, true, `Reenviar em ${seconds}s`);
  window.setTimeout(() => {
    if (seconds > 1) startResendCountdown(seconds - 1);
    else setButtonLoading(resendButton, false);
  }, 1000);
}

resendButton?.addEventListener("click", async () => {
  const status = confirmationStep.querySelector("[data-confirmation-status]");
  status.textContent = "";
  setButtonLoading(resendButton, true, "Enviando...");
  try {
    await authService.resendConfirmation(confirmationStep.querySelector("[data-confirmation-email]").textContent);
    // Para conta já confirmada o servidor aceita o pedido e não manda nada.
    status.textContent = "Pedido enviado. Se nada chegar, sua conta já pode estar confirmada: tente entrar.";
    startResendCountdown(60);
  } catch (error) {
    status.textContent = window.KontratErrorText(error);
    setButtonLoading(resendButton, false);
  }
});

// Volta do link de confirmação enviado por e-mail.
if (loginForm) {
  const feedback = loginForm.querySelector("[data-auth-feedback]");
  if (/[#&]error_code=/.test(window.location.hash)) {
    setFeedback(feedback, "error", "Esse link já foi usado ou venceu. Se você já confirmou o e-mail, é só entrar.");
  } else if (new URLSearchParams(window.location.search).get("confirmed") === "1") {
    setFeedback(feedback, "success", "E-mail confirmado. Entre com a sua senha.");
  }
}

const usernameInput = document.getElementById("usuario-cadastro");
const usernameHint = document.querySelector("[data-username-hint]");
let usernameCheckTimer = 0;

if (authService && usernameInput && usernameHint) {
  const checkUsername = () => {
    window.clearTimeout(usernameCheckTimer);
    usernameCheckTimer = window.setTimeout(async () => {
      const result = await authService.checkUsernameAvailability(usernameInput.value);
      usernameInput.value = result.handle || usernameInput.value;
      usernameHint.textContent = result.available
        ? `@${result.handle} está disponível.`
        : (result.reason || "Escolha outro usuário.");
      usernameHint.classList.toggle("is-success", result.available);
      usernameHint.classList.toggle("is-error", !result.available && Boolean(usernameInput.value.trim()));
    }, 220);
  };
  usernameInput.addEventListener("input", checkUsername);
  usernameInput.addEventListener("blur", checkUsername);
}

const recoveryForm = document.querySelector("[data-auth-recovery]");

if (authService && recoveryForm) {
  const feedback = recoveryForm.querySelector("[data-auth-feedback]");
  const submitButton = recoveryForm.querySelector("[data-auth-submit]");
  const resetButton = recoveryForm.querySelector("[data-recovery-reset-submit]");
  const resetSection = recoveryForm.querySelector("[data-recovery-reset]");
  const contactLabel = recoveryForm.querySelector("[data-recovery-contact-label]");
  const contactInput = document.getElementById("recovery-contact");
  const codeInput = document.getElementById("recovery-code");
  const nextPasswordInput = document.getElementById("recovery-password");
  const methodInputs = Array.from(
    recoveryForm.querySelectorAll('input[name="recovery-method"]')
  );

  const recoveryStaté = {
    method: "email",
    contact: ""
  };

  const syncMethodCopy = () => {
    const selected = methodInputs.find((input) => input.checked);
    recoveryStaté.method = selected ? selected.value : "email";

    if (!contactLabel || !contactInput) return;

    if (recoveryStaté.method === "phone") {
      contactLabel.textContent = "Telefone cadastrado";
      contactInput.placeholder = "(11) 99999-9999";
      contactInput.value = applyPhoneMask(contactInput.value);
    } else {
      contactLabel.textContent = "E-mail cadastrado";
      contactInput.placeholder = "voce@email.com";
    }
  };

  methodInputs.forEach((input) => {
    input.addEventListener("change", syncMethodCopy);
  });

  syncMethodCopy();

  recoveryForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const contact = contactInput ? contactInput.value.trim() : "";
    recoveryStaté.contact = contact;

    if (!contact) {
      setFeedback(feedback, "error", "Informe o contato usado na sua conta.");
      return;
    }

    if (
      recoveryStaté.method === "email" &&
      !authService.isEmail(contact)
    ) {
      setFeedback(feedback, "error", "Digite um e-mail válido para recuperar o acesso.");
      return;
    }

    if (
      recoveryStaté.method === "phone" &&
      !authService.isPhone(contact)
    ) {
      setFeedback(feedback, "error", "Digite um telefone válido com DDD.");
      return;
    }

    try {
      setButtonLoading(submitButton, true, "Enviando...");
      const result = await authService.requestRecovery({
        method: recoveryStaté.method,
        contact
      });

      const message = result.debugCode
        ? `Código enviado para ${result.maskedContact}. Ambiente local: use ${result.debugCode} para redefinir a senha.`
        : `Código enviado para ${result.maskedContact}. Verifique seu contato para criar a nova senha.`;

      setFeedback(
        feedback,
        "success",
        message
      );

      resetSection?.classList.remove("is-hidden");
    } catch (error) {
      setFeedback(feedback, "error", window.KontratErrorText(error));
    } finally {
      setButtonLoading(submitButton, false, "Enviar código");
    }
  });

  resetButton?.addEventListener("click", async () => {
    const code = codeInput ? codeInput.value.trim() : "";
    const nextPassword = nextPasswordInput ? nextPasswordInput.value : "";

    if (!recoveryStaté.contact) {
      setFeedback(feedback, "error", "Peça o código primeiro.");
      return;
    }

    if (!code || !nextPassword) {
      setFeedback(feedback, "error", "Preencha o código recebido e a nova senha.");
      return;
    }

    if (!isStrongPassword(nextPassword)) {
      setFeedback(feedback, "error", "Use uma nova senha mais forte.");
      return;
    }

    try {
      setButtonLoading(resetButton, true, "Redefinindo...");
      await authService.resetPassword({
        method: recoveryStaté.method,
        contact: recoveryStaté.contact,
        code,
        nextPassword
      });

      setFeedback(feedback, "success", "Senha redefinida com sucesso. Você já pode entrar.");
      await navigateAuth('login.html', { replace: true, source: 'password-reset-success' });
    } catch (error) {
      setFeedback(feedback, "error", window.KontratErrorText(error));
    } finally {
      setButtonLoading(resetButton, false, "Redefinir senha");
    }
  });
}

const quoteText = document.querySelector("[data-auth-quote]");
const quoteAuthor = document.querySelector("[data-auth-author]");
const quoteRole = document.querySelector("[data-auth-role]");
const visualKicker = document.querySelector("[data-auth-kicker]");
const visualHeading = document.querySelector("[data-auth-heading]");
const visualImage = document.querySelector("[data-auth-image]");
const cardTitle = document.querySelector("[data-auth-card-title]");
const cardText = document.querySelector("[data-auth-card-text]");
const cardValue = document.querySelector("[data-auth-card-value]");
const cardLabel = document.querySelector("[data-auth-card-label]");
const prevButton = document.querySelector("[data-auth-prev]");
const nextButton = document.querySelector("[data-auth-next]");

if (quoteText && quoteAuthor && quoteRole && prevButton && nextButton) {
  const pageScene = document.body.classList.contains("auth-page--signup")
    ? "signup"
    : document.querySelector("[data-auth-recovery]")
      ? "recovery"
      : "login";

  const slidesByScene = {
    login: [
      {
        kicker: "Fluxo centralizado",
        heading: "Pedidos, mensagens e acesso organizados desde a primeira entrada.",
        image: "../assets/img/auth/pintor-cutout.webp",
        imageAlt: "Profissional utilizando a plataforma Kontrat",
        quote: "Entre para acompanhar pedidos, mensagens e oportunidades em um fluxo mais organizado na Kontrat.",
        author: "Área centralizada",
        role: "Gestão mais clara para quem usa a plataforma",
        cardTitle: "Painel claro",
        cardText: "acompanhe conta, conversas e pedidos sem ruído visual.",
        cardValue: "1 acesso",
        cardLabel: "para reunir a experiência principal do usuário"
      },
      {
        kicker: "Conta segura",
        heading: "Acesso com cara de produto sólido, não de tela improvisada.",
        image: "../assets/img/auth/carpinteira-cutout.webp",
        imageAlt: "Profissional utilizando a plataforma Kontrat",
        quote: "Com uma camada de acesso mais clara, o Kontrat transmite confiança antes mesmo do usuário começar a navegar.",
        author: "Experiência Kontrat",
        role: "Primeira impressão alinhada com a proposta do produto",
        cardTitle: "Leitura rápida",
        cardText: "o usuário entende o que fazer sem procurar demais.",
        cardValue: "+ clareza",
        cardLabel: "menos atrito no momento de entrar"
      },
      {
        kicker: "Entrada profissional",
        heading: "O login prepara a navegação sem competir com o conteúdo principal.",
        image: "../assets/img/auth/pintor-cutout.webp",
        imageAlt: "Profissional utilizando a plataforma Kontrat",
        quote: "O acesso foi desenhado para abrir caminho ao produto, não para criar mais uma camada visual confusa.",
        author: "Base consistente",
        role: "Fluxo mais limpo para cliente e profissional",
        cardTitle: "Foco no essencial",
        cardText: "campos, ações e suporte visíveis no momento certo.",
        cardValue: "Sem ruído",
        cardLabel: "o visual ajuda em vez de competir"
      }
    ],
    signup: [
      {
        kicker: "Entrada profissional",
        heading: "Cadastro simples para começar bem e manter a experiência coerente.",
        image: "../assets/img/auth/carpinteira-cutout.webp",
        imageAlt: "Profissional utilizando a plataforma Kontrat",
        quote: "O cadastro foi pensado para ser direto, profissional e pronto para conectar clientes, profissionais e negócios.",
        author: "Entrada profissional",
        role: "Onboarding alinhado com a identidade do site",
        cardTitle: "Onboarding limpo",
        cardText: "menos ruído visual e mais clareza para concluir o acesso.",
        cardValue: "+ confiança",
        cardLabel: "quando o primeiro contato parece sólido e profissional"
      },
      {
        kicker: "Base pronta",
        heading: "Primeiro contato enxuto, sem sensação de formulário genérico.",
        image: "../assets/img/auth/pintor-cutout.webp",
        imageAlt: "Profissional utilizando a plataforma Kontrat",
        quote: "Quando o cadastro parece resolvido e bem hierarquizado, o produto já começa transmitindo credibilidade.",
        author: "Percepção de qualidade",
        role: "O design ajuda a reduzir abandono no primeiro passo",
        cardTitle: "Conclusão mais fácil",
        cardText: "o usuário entende rapidamente como finalizar o acesso.",
        cardValue: "1 minuto",
        cardLabel: "para concluir sem sobrecarga visual"
      },
      {
        kicker: "Produto escalável",
        heading: "Uma tela de cadastro boa precisa ser clara hoje e sustentável amanhã.",
        image: "../assets/img/auth/carpinteira-cutout.webp",
        imageAlt: "Profissional utilizando a plataforma Kontrat",
        quote: "A entrada do produto precisa parecer parte do sistema, não um bloco isolado sem relação com a marca.",
        author: "Coerência visual",
        role: "Base melhor para evolução futura do fluxo de acesso",
        cardTitle: "Estrutura estável",
        cardText: "mais fácil de expandir sem remendos visuais depois.",
        cardValue: "+ consistência",
        cardLabel: "entre identidade, UX e manutenção"
      }
    ],
    recovery: [
      {
        kicker: "Recuperação segura",
        heading: "Volte para a plataforma sem tornar o fluxo mais pesado do que precisa.",
        image: "../assets/img/auth/carpinteira-cutout.webp",
        imageAlt: "Profissional utilizando a plataforma Kontrat",
        quote: "Recupere o acesso de forma simples para voltar aos seus pedidos, mensagens e oportunidades na Kontrat.",
        author: "Retorno rápido",
        role: "Fluxo claro para usuários que precisam voltar à conta",
        cardTitle: "Retorno rápido",
        cardText: "um caminho claro para recuperar conta e seguir o uso normal.",
        cardValue: "Fluxo seguro",
        cardLabel: "sem esconder o próximo passo do usuário"
      },
      {
        kicker: "Sem fricção",
        heading: "Recuperar acesso não pode parecer punição para quem só quer voltar ao produto.",
        image: "../assets/img/auth/pintor-cutout.webp",
        imageAlt: "Profissional utilizando a plataforma Kontrat",
        quote: "Um bom fluxo de recuperação reduz ansiedade porque deixa claro o que acontece agora e o que vem depois.",
        author: "UX funcional",
        role: "Menos atrito em uma etapa sensível do produto",
        cardTitle: "Próximo passo visível",
        cardText: "o usuário entende o processo e continua sem hesitação.",
        cardValue: "+ previsibilidade",
        cardLabel: "quando a interface não esconde a lógica"
      },
      {
        kicker: "Retorno ao uso",
        heading: "A página de recuperação precisa resolver o problema e sair do caminho.",
        image: "../assets/img/auth/carpinteira-cutout.webp",
        imageAlt: "Profissional utilizando a plataforma Kontrat",
        quote: "Fluxos de senha eficientes reforçam confiança porque tratam um momento crítico com objetividade e ordem.",
        author: "Confiança operacional",
        role: "Importante para não quebrar a percepção de qualidade do produto",
        cardTitle: "Objetividade",
        cardText: "campos e ações no ponto certo para concluir mais rápido.",
        cardValue: "Sem excesso",
        cardLabel: "somente o que ajuda a resolver"
      }
    ]
  };

  const slides = slidesByScene[pageScene] || slidesByScene.login;
  let current = 0;

  const renderSlide = () => {
    const slide = slides[current];

    quoteText.textContent = slide.quote;
    quoteAuthor.textContent = slide.author;
    quoteRole.textContent = slide.role;

    if (visualKicker) visualKicker.textContent = slide.kicker;
    if (visualHeading) visualHeading.textContent = slide.heading;
    if (visualImage) {
      visualImage.src = slide.image;
      visualImage.alt = slide.imageAlt;
    }
    if (cardTitle) cardTitle.textContent = slide.cardTitle;
    if (cardText) cardText.textContent = slide.cardText;
    if (cardValue) cardValue.textContent = slide.cardValue;
    if (cardLabel) cardLabel.textContent = slide.cardLabel;
  };

  prevButton.addEventListener("click", () => {
    current = (current - 1 + slides.length) % slides.length;
    renderSlide();
  });

  nextButton.addEventListener("click", () => {
    current = (current + 1) % slides.length;
    renderSlide();
  });

  renderSlide();
}
