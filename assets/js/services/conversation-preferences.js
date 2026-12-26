/* Preferências de conversa de cada usuário: fixar, silenciar, arquivar, marcar como não lida e ocultar.
   Ficam neste navegador, separadas por usuário. Não alteram a conversa do outro participante.
   A chave também é lida pelo centro de notificações para silenciar avisos (contrato: mutedUntil). */
(() => {
  const root = (window.Doke = window.Doke || {});
  const services = (root.services = root.services || {});
  if (services.conversationPreferences) return;

  const STORAGE_PREFIX = 'doke.messages.preferences.v1:';
  const MUTE_FOREVER = -1;

  const read = (userId) => {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(STORAGE_PREFIX + userId) || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
      return {};
    }
  };

  const write = (userId, data) => {
    try { window.localStorage.setItem(STORAGE_PREFIX + userId, JSON.stringify(data)); } catch (error) { /* armazenamento indisponível */ }
  };

  const isMutedEntry = (entry, now = Date.now()) => Boolean(entry) && (entry.mutedUntil === MUTE_FOREVER || Number(entry.mutedUntil) > now);

  const forUser = (userId) => {
    const key = String(userId || 'guest');
    const get = (conversationId) => Object.assign({}, read(key)[conversationId] || {});
    const update = (conversationId, patch) => {
      const data = read(key);
      const next = Object.assign({}, data[conversationId] || {}, patch || {});
      // Remove chaves vazias para o armazenamento não crescer à toa.
      Object.keys(next).forEach((name) => { if (next[name] === false || next[name] === 0 || next[name] === undefined || next[name] === null) delete next[name]; });
      if (Object.keys(next).length) data[conversationId] = next; else delete data[conversationId];
      write(key, data);
      return next;
    };
    return Object.freeze({
      get,
      update,
      isMuted: (conversationId) => isMutedEntry(read(key)[conversationId]),
      all: () => read(key)
    });
  };

  services.conversationPreferences = Object.freeze({ forUser, isMutedEntry, MUTE_FOREVER, STORAGE_PREFIX });
})();
