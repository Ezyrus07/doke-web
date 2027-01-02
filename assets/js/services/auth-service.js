/* Doke Auth Service
   Responsibility: provider orchestration for login, registration, session and public identity.
   Provider boundary: pages call this service; repository can later switch to backend. */
(function () {
  'use strict';

  const root = window;
  const ns = root.DokeAuth || (root.DokeAuth = {});
  const Doke = root.Doke || (root.Doke = {});

  const AUTH_PROVIDER_VALUES = Object.freeze({ supabase: 'supabase' });
  const DEFAULT_LOGIN_URL = 'auth/login.html';
  const DEFAULT_APP_URL = 'inicio.html';
  let supabaseAuthSubscription = null;
  let supabaseSessionRequest = null;

  const normalizeEmail = (value) => String(value || '').trim().toLowerCase();
  const normalizePhone = (value) => String(value || '').replace(/\D/g, '');
  const normalizeText = (value) => String(value || '').trim().replace(/\s+/g, ' ');
  const isEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(value));
  const isPhone = (value) => {
    const digits = normalizePhone(value);
    return digits.length >= 10 && digits.length <= 13;
  };

  const getSessionStore = () => ns.session || Doke.session || null;
  const getSupabaseClient = () => root.DokeSupabase && typeof root.DokeSupabase.getClient === 'function'
    ? root.DokeSupabase.getClient()
    : null;
  const isSupabaseAuthRequired = () => {
    const config = root.DOKE_SUPABASE_CONFIG || {};
    return config.enabled !== false && Boolean(config.url) && Boolean(config.anonKey);
  };
  const roleFromMetadata = (user) => {
    const value = String(user?.app_metadata?.role || 'client').trim().toLowerCase();
    return ['client', 'professional', 'moderator', 'support', 'admin'].includes(value) ? value : 'client';
  };
  const publicUserFromSupabase = (user) => {
    if (!user) return null;
    const metadata = user.user_metadata || {};
    const appMetadata = user.app_metadata || {};
    const name = normalizeText(metadata.name || metadata.full_name || user.email || 'Conta Kontrat');
    const role = roleFromMetadata(user);
    const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join('') || 'K';
    return {
      id: user.id,
      name,
      displayName: name,
      email: normalizeEmail(user.email),
      phone: normalizePhone(metadata.display_phone || metadata.phone || user.phone || ''),
      role,
      type: role,
      handle: String(metadata.handle || '').trim().toLowerCase(),
      initials,
      avatarInitials: initials,
      avatarUrl: metadata.avatar_url || metadata.avatarUrl || '',
      avatar: metadata.avatar_url || metadata.avatarUrl || '',
      accountStatus: appMetadata.account_status || 'active',
      verified: Boolean(user.email_confirmed_at || user.confirmed_at),
      createdAt: user.created_at || new Date().toISOString(),
      publicProfileUrl: role === 'professional' ? 'perfil.html' : 'perfil-cliente.html',
      ownerProfileUrl: role === 'professional' ? 'perfil-profissional.html' : 'meu-perfil.html'
    };
  };
  const mergeSupabaseUserWithSnapshot = (user) => {
    const publicUser = publicUserFromSupabase(user);
    const currentUser = getSessionStore()?.getCurrentUser?.() || getSessionStore()?.getUser?.() || null;
    if (!publicUser || !currentUser || String(currentUser.id || '') !== String(publicUser.id || '')) return publicUser;
    return {
      ...currentUser,
      ...publicUser,
      profile: currentUser.profile || publicUser.profile || null,
      profiles: Array.isArray(currentUser.profiles) ? currentUser.profiles : [],
      publicProfileUrl: currentUser.publicProfileUrl || publicUser.publicProfileUrl || '',
      ownerProfileUrl: currentUser.ownerProfileUrl || publicUser.ownerProfileUrl || ''
    };
  };

  const setSupabaseSession = (session, remember = true) => {
    const user = mergeSupabaseUserWithSnapshot(session?.user);
    if (!user) throw new Error('Sua sessão não foi confirmada. Entre na conta novamente.');
    const store = getSessionStore();
    if (!store?.write) throw new Error('Session Store não foi carregado.');
    const current = store.getSession?.() || store.read?.() || null;
    return store.write({
      provider: 'supabase',
      remember,
      user,
      accountStatus: user.accountStatus || 'active',
      sessionStatus: 'active',
      expiresAt: session.expires_at ? new Date(session.expires_at * 1000).toISOString() : '',
      issuedAt: current?.issuedAt || new Date().toISOString()
    });
  };

  const getSupabaseAccessToken = async () => {
    const client = getSupabaseClient();
    if (!client?.auth || typeof client.auth.getSession !== 'function') return '';
    const response = await client.auth.getSession();
    if (response?.error) throw response.error;
    return String(response?.data?.session?.access_token || '').trim();
  };

  const getAccessToken = async () => {
    if (isSupabaseAuthRequired()) return getSupabaseAccessToken();
    return '';
  };

  const reconcileSupabaseSession = (session) => {
    const current = getSession();
    if (session?.user) {
      const stored = setSupabaseSession(session, current?.remember !== false);
      updateAccountSurfaces();
      return stored;
    }
    if (String(current?.provider || '').toLowerCase() === 'supabase') {
      getSessionStore()?.clear?.();
      updateAccountSurfaces();
    }
    return null;
  };

  const bindSupabaseAuthStateChange = (client) => {
    if (supabaseAuthSubscription || !client?.auth || typeof client.auth.onAuthStateChange !== 'function') return supabaseAuthSubscription;
    const response = client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') reconcileSupabaseSession(null);
      else if (session?.user) reconcileSupabaseSession(session);
    });
    supabaseAuthSubscription = response?.data?.subscription || response?.subscription || response || true;
    return supabaseAuthSubscription;
  };

  const refreshSupabaseSession = async ({ silent = false } = {}) => {
    try {
      if (!supabaseSessionRequest) {
        supabaseSessionRequest = Promise.resolve().then(async () => {
          const client = isSupabaseAuthRequired() && getSupabaseClient();
          if (typeof client?.auth?.getSession !== 'function') {
            throw new Error('A autenticação está temporariamente indisponível.');
          }
          bindSupabaseAuthStateChange(client);
          // The SDK restores the persisted session and renews it when needed.
          const response = await client.auth.getSession();
          if (response?.error) throw response.error;
          return reconcileSupabaseSession(response?.data?.session || null);
        }).finally(() => {
          supabaseSessionRequest = null;
        });
      }
      return await supabaseSessionRequest;
    } catch (error) {
      if (!silent) throw error;
      return getSession();
    }
  };

  const bootstrapSupabaseSessionBridge = ({ silent = true } = {}) => refreshSupabaseSession({ silent });

  const refreshSession = (options = {}) => refreshSupabaseSession(options);

  const getCurrentIdentity = () => {
    const session = getSession();
    const user = session?.user || null;
    return Object.freeze({
      user,
      profile: user?.profile || null,
      profiles: user?.profiles || [],
      publicProfileUrl: user?.publicProfileUrl || user?.profile?.publicUrl || '',
      ownerProfileUrl: user?.ownerProfileUrl || user?.profile?.ownerUrl || '',
      provider: session?.provider || AUTH_PROVIDER_VALUES.supabase
    });
  };

  const getSession = () => getSessionStore()?.getSession?.() || getSessionStore()?.read?.() || null;
  const getCurrentUser = () => getSessionStore()?.getCurrentUser?.() || getSessionStore()?.getUser?.() || null;
  const isAuthenticated = () => Boolean(getCurrentUser());
  const hasRole = (role) => getSessionStore()?.hasRole?.(role) || false;
  const getAuthContext = () => getSessionStore()?.getAuthContext?.() || Object.freeze({
    authenticated: isAuthenticated(),
    user: getCurrentUser(),
    role: getCurrentUser()?.role || 'guest',
    permissions: [],
    provider: AUTH_PROVIDER_VALUES.supabase,
    accountStatus: getCurrentUser()?.accountStatus || 'active',
    sessionStatus: getCurrentUser() ? 'active' : 'anonymous',
    canAccessAdmin: false,
    isInternal: false,
    isSupport: false
  });
  const onAuthChange = (listener) => getSessionStore()?.subscribe?.(listener) || (() => {});

  const mapLoginError = (error) => {
    const code = /^[a-z0-9_]{1,80}$/i.test(error?.code || '') ? String(error.code).toLowerCase() : 'auth_login_failed';
    const status = Number.isInteger(error?.status) ? error.status : 0;
    const message = String(error?.message || '').toLowerCase();
    let text = 'Não foi possível entrar agora. Tente novamente mais tarde.';
    if (status >= 500 || code === 'request_timeout') text = 'O serviço de autenticação está temporariamente indisponível. Tente novamente mais tarde.';
    else if (status === 429 || code === 'over_request_rate_limit') text = 'Muitas tentativas de acesso. Aguarde alguns minutos e tente novamente.';
    else if (code === 'email_not_confirmed' || message.includes('email not confirmed')) text = 'Confirme seu e-mail antes de entrar.';
    else if (code === 'invalid_credentials' || message.includes('invalid login') || message.includes('invalid credentials')) text = 'E-mail ou senha incorretos.';
    return Object.assign(new Error(text), { code: message.includes('email not confirmed') ? 'email_not_confirmed' : code, status });
  };

  const login = async ({ email, login: loginValue, password, remember = true } = {}) => {
    const access = normalizeText(email || loginValue);
    const rawPassword = String(password || '');
    if (!access || !rawPassword) throw new Error('Preencha o acesso e a senha para entrar.');

    if (isSupabaseAuthRequired()) {
      const client = getSupabaseClient();
      if (!client) throw new Error('Não foi possível carregar agora. Recarregue a página e tente de novo.');
      if (!isEmail(access)) throw new Error('Entre usando o e-mail cadastrado.');
      let response;
      try { response = await client.auth.signInWithPassword({ email: normalizeEmail(access), password: rawPassword }); }
      catch (error) { throw mapLoginError(error); }
      const { data, error } = response;
      if (error) throw mapLoginError(error);
      // Entrar de novo desfaz a desativação feita pela própria pessoa; nas outras contas não muda nada.
      const reactivation = await client.rpc?.('reactivate_my_account').then((result) => result?.data, () => null);
      const stored = setSupabaseSession(data.session, remember);
      updateAccountSurfaces();
      return reactivation?.reactivated ? { ...stored.user, reactivated: true } : stored.user;
    }
    throw new Error('Autenticação real indisponível. O login local/demo está desativado.');
  };

  // O link do e-mail volta para o login; fora da lista permitida o Supabase usa o endereço padrão.
  const confirmationRedirectUrl = () => new URL(`${resolveUrlForCurrentPage(DEFAULT_LOGIN_URL).split('?')[0]}?confirmed=1`, root.location.href).href;

  const resendConfirmation = async (value) => {
    const client = getSupabaseClient();
    if (!client) throw new Error('Não foi possível carregar agora. Recarregue a página e tente de novo.');
    const { error } = await client.auth.resend({ type: 'signup', email: normalizeEmail(value), options: { emailRedirectTo: confirmationRedirectUrl() } });
    if (!error) return;
    if (error.status === 429) throw new Error('Espere um minuto antes de pedir outro e-mail.');
    throw new Error('Não foi possível reenviar agora. Tente de novo em alguns minutos.');
  };

  // A resposta do servidor vem em inglês e nunca vai crua para a tela.
  const signUpErrorMessage = (error) => {
    const message = String(error?.message || '').toLowerCase();
    if (error?.status >= 500 || error?.name === 'AuthRetryableFetchError') return 'O servidor de cadastro não respondeu. Espere alguns minutos e tente de novo.';
    if (message.includes('already registered') || message.includes('already been registered')) return 'Já existe uma conta com esse e-mail.';
    if (error?.code === 'over_email_send_rate_limit' || message.includes('email rate limit')) return 'Não conseguimos enviar o e-mail de confirmação agora. Tente de novo em cerca de uma hora.';
    if (error?.status === 429) return 'Foram muitas tentativas seguidas. Espere um minuto e tente de novo.';
    if (error?.code === 'weak_password' || message.includes('password')) return 'Use uma senha mais forte, com letras maiúsculas e minúsculas, número e símbolo.';
    return 'Não foi possível criar a conta. Confira os dados e tente de novo.';
  };

  const register = async (payload = {}) => {
    const name = normalizeText(payload.name);
    const email = normalizeEmail(payload.email);
    const phone = normalizePhone(payload.phone);
    const password = String(payload.password || '');
    const handle = String(payload.handle || '').trim().toLowerCase();
    if (name.length < 3) throw new Error('Informe um nome mais completo.');
    if (!isEmail(email)) throw new Error('Digite um e-mail válido.');
    if (password.length < 8) throw new Error('A senha precisa ter pelo menos 8 caracteres.');

    if (isSupabaseAuthRequired()) {
      const client = getSupabaseClient();
      if (!client) throw new Error('Não foi possível carregar agora. Recarregue a página e tente de novo.');
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: confirmationRedirectUrl(), data: { name, handle, ...(phone ? { display_phone: phone } : {}) } }
      });
      if (error) throw new Error(signUpErrorMessage(error));
      if (data.session) {
        const stored = setSupabaseSession(data.session, true);
        updateAccountSurfaces();
        return { ...stored.user, pendingConfirmation: false };
      }
      return { ...publicUserFromSupabase(data.user), pendingConfirmation: true };
    }
    throw new Error('Cadastro real indisponível. O cadastro local/demo está desativado.');
  };


  const logout = async ({ redirect = false, redirectTo } = {}) => {
    const client = getSupabaseClient();
    if (client) {
      try { await client.auth.signOut(); } catch (error) { console.warn?.('[DokeAuth] Supabase logout failed.', error); }
    }
    getSessionStore()?.clear?.();
    try {
      root.localStorage.removeItem('doke.auth.users.v1');
      root.localStorage.removeItem('doke.auth.userProfiles.v1');
    } catch {}
    if (redirect) root.location.assign(redirectTo || resolveUrlForCurrentPage(DEFAULT_LOGIN_URL));
    return true;
  };

  const signOut = logout;
  const signIn = (payload) => login(payload);

  const getCurrentPathForNext = () => {
    const path = root.location.pathname.split('/').pop() || 'inicio.html';
    return `${path}${root.location.search || ''}${root.location.hash || ''}`;
  };

  function resolveUrlForCurrentPage(target) {
    const value = String(target || '').trim();
    if (!value) return '';
    if (/^(https?:)?\/\//.test(value) || value.startsWith('mailto:') || value.startsWith('#')) return value;

    const inAuthFolder = root.location.pathname.includes('/auth/');
    if (!inAuthFolder) return value;

    if (value.startsWith('auth/')) return value.replace(/^auth\//, '');
    if (value === 'inicio.html' || value.startsWith('inicio.html?')) return `../${value}`;
    if (!value.startsWith('../') && !value.startsWith('./')) return `../${value}`;
    return value;
  }

  const appendNext = (loginUrl, next) => {
    const target = resolveUrlForCurrentPage(loginUrl || DEFAULT_LOGIN_URL);
    const nextValue = next || getCurrentPathForNext();
    const joiner = target.includes('?') ? '&' : '?';
    return `${target}${joiner}next=${encodeURIComponent(nextValue)}`;
  };

  const requireAuth = ({ enforce = false, redirectToLogin = DEFAULT_LOGIN_URL, next } = {}) => {
    const authenticated = isAuthenticated();
    document.documentElement.dataset.authenticated = String(authenticated);

    if (!authenticated && enforce) {
      root.location.assign(appendNext(redirectToLogin, next));
    }

    return authenticated;
  };

  const redirectIfAuthenticated = ({ enforce = false, redirectToApp = DEFAULT_APP_URL } = {}) => {
    const authenticated = isAuthenticated();

    if (authenticated && enforce) {
      root.location.assign(resolveUrlForCurrentPage(redirectToApp));
    }

    return authenticated;
  };

  const getNextUrl = (fallback = DEFAULT_APP_URL) => {
    const params = new URLSearchParams(root.location.search);
    const next = params.get('next');
    if (!next) return resolveUrlForCurrentPage(fallback);

    const clean = next.replace(/^\/+/, '');
    if (/^(https?:)?\/\//.test(clean)) return resolveUrlForCurrentPage(fallback);
    return resolveUrlForCurrentPage(clean);
  };

  const getFirstName = (name) => normalizeText(name).split(/\s+/).filter(Boolean)[0] || name || 'Conta';
  const getRoleLabel = (user) => {
    if (user?.role === 'professional') return 'Profissional';
    if (user?.role === 'client') return 'Cliente';
    if (user?.role === 'support') return 'Suporte';
    if (user?.role === 'admin') return 'Admin';
    if (user?.role === 'moderator') return 'Moderação';
    return 'Conta';
  };

  const updateAccountSurfaces = () => {
    const user = getCurrentUser();
    const authenticated = Boolean(user);
    const displayName = !authenticated ? 'Entrar' : user.handle ? '@' + user.handle : getFirstName(user.name || user.email || 'Conta Kontrat');
    const initials = authenticated ? user?.initials || user?.avatarInitials || 'K' : 'K';
    const avatarUrl = authenticated ? user?.profile?.avatarUrl || user?.avatarUrl || user?.avatar || '' : '';
    const roleLabel = authenticated ? getRoleLabel(user) : 'Conta';

    document.documentElement.dataset.authenticated = String(authenticated);
    document.documentElement.dataset.authRole = user?.role || 'guest';

    document.querySelectorAll('.home-side-meta__profile-wrap').forEach((element) => {
      element.hidden = false;
      element.dataset.authenticated = String(authenticated);
    });

    document.querySelectorAll('.home-side-meta__profile').forEach((element) => {
      element.hidden = false;
      element.setAttribute('aria-label', authenticated ? 'Abrir menu da conta' : 'Entrar na Kontrat');
      element.dataset.authenticated = String(authenticated);
    });

    document.querySelectorAll('.home-side-meta__avatar.doke-avatar, .sidebar__avatar, [data-user-avatar]').forEach((element) => {
      element.replaceChildren();
      if (avatarUrl) {
        const image = document.createElement('img');
        image.src = avatarUrl;
        image.alt = '';
        element.appendChild(image);
      } else {
        element.textContent = initials;
      }
    });

    document.querySelectorAll('.home-side-meta__identity strong, [data-user-name]').forEach((element) => {
      element.textContent = displayName;
    });

    document.querySelectorAll('.home-side-meta__identity span, [data-user-role]').forEach((element) => {
      element.textContent = roleLabel;
    });

    document.querySelectorAll('[data-profile-menu], [data-home-profile-menu]').forEach((menu) => {
      const mount = window.DokeHeaderProfileMount;
      if (mount?.renderMenuIdentity) {
        mount.renderMenuIdentity(menu, {
          isLogged: authenticated,
          fullName: authenticated ? (user.name || displayName) : 'Conta Kontrat',
          initials, avatarUrl, role: roleLabel,
          handle: authenticated && user?.handle ? '@' + user.handle : ''
        });
      } else {
        const header = menu.querySelector('.profile-dropdown__header');
        if (header) header.textContent = authenticated && user?.handle ? '@' + user.handle : 'Conta Kontrat';
      }
    });

    document.querySelectorAll('[data-authenticated-only]').forEach((element) => {
      element.hidden = !authenticated;
    });

    document.querySelectorAll('[data-guest-only]').forEach((element) => {
      element.hidden = authenticated;
    });

    document.dispatchEvent(new CustomEvent('doke:auth-surface-ready', {
      detail: {
        user,
        authenticated
      }
    }));
  };

  const bindLogoutButtons = () => {
    document.querySelectorAll('[data-profile-logout], [data-sidebar-logout], [data-auth-logout]').forEach((button) => {
      if (button.dataset.authLogoutBound === 'true') return;
      button.dataset.authLogoutBound = 'true';
      button.addEventListener('click', (event) => {
        event.preventDefault();
        logout({ redirect: true, redirectTo: appendNext(DEFAULT_LOGIN_URL, getCurrentPathForNext()) });
      });
    });
  };

  const boot = () => {
    updateAccountSurfaces();
    bindLogoutButtons();
    onAuthChange(updateAccountSurfaces);
    document.addEventListener('doke:auth-session-change', updateAccountSurfaces);
    document.addEventListener('doke:route-ready', () => {
      bindLogoutButtons();
      updateAccountSurfaces();
    });
    document.addEventListener('doke:stable-route-ready', () => {
      bindLogoutButtons();
      updateAccountSurfaces();
    });

    if (isSupabaseAuthRequired()) {
      bootstrapSupabaseSessionBridge({ silent: true }).then(() => updateAccountSurfaces());
      document.addEventListener('doke:supabase-client-ready', () => {
        bootstrapSupabaseSessionBridge({ silent: true }).then(() => updateAccountSurfaces());
      });
    }

    root.setTimeout(updateAccountSurfaces, 0);
    root.setTimeout(updateAccountSurfaces, 120);
    root.setTimeout(updateAccountSurfaces, 420);
  };

  const api = Object.freeze({
    provider: AUTH_PROVIDER_VALUES.supabase,
    authProvider: AUTH_PROVIDER_VALUES.supabase,
    getActiveAuthProvider: () => AUTH_PROVIDER_VALUES.supabase,
    refreshSession,
    refreshSupabaseSession,
    bootstrapSupabaseSessionBridge,
    getAccessToken,
    getCurrentIdentity,
    getAuthContext,
    login,
    signIn,
    register,
    resendConfirmation,
    logout,
    signOut,
    getSession,
    getCurrentUser,
    isAuthenticated,
    hasRole,
    onAuthChange,
    requireAuth,
    redirectIfAuthenticated,
    getNextUrl,
    isEmail,
    isPhone,
    normalizeEmail,
    normalizePhone
  });

  ns.service = api;

  // Compatibility with the existing auth page controller, which reads window.DokeAuth directly.
  Object.assign(ns, api);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
