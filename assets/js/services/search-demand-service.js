/* Guarda o que a pessoa procurou e não achou. O banco só deixa gravar e ler o que é dela. */
(function (root) {
  'use strict';

  var BUTTON = '[data-results-empty-register]';

  function rowFromUrl(search) {
    var params = new URLSearchParams(search || '');
    function value(name, size) { return String(params.get(name) || '').trim().slice(0, size); }
    var state = value('state', 2).toUpperCase();
    return {
      query: value('q', 120),
      category: value('category', 80),
      state: /^[A-Z]{2}$/.test(state) ? state : '',
      city: value('city', 120),
      neighborhood: value('neighborhood', 120)
    };
  }

  // 'saved' grava (ou já estava gravado); 'login' pede para entrar; 'error' tenta de novo depois.
  function register(search) {
    var user = root.Doke && root.Doke.session && root.Doke.session.getCurrentUser();
    var client = root.DokeSupabase && root.DokeSupabase.getClient();
    if (!user) return Promise.resolve('login');
    if (!client) return Promise.resolve('error');
    return Promise.resolve(client.from('search_unmet_requests').insert(rowFromUrl(search))).then(function (result) {
      var error = result && result.error;
      if (!error || error.code === '23505') return 'saved';
      return error.code === '42501' ? 'login' : 'error';
    }).catch(function () { return 'error'; });
  }

  root.DokeSearchDemand = Object.freeze({ rowFromUrl: rowFromUrl, register: register });

  if (!root.document || root.document.documentElement.dataset.searchDemandBound) return;
  root.document.documentElement.dataset.searchDemandBound = 'true';
  root.document.addEventListener('click', function (event) {
    var button = event.target && event.target.closest && event.target.closest(BUTTON);
    if (!button || button.disabled) return;
    button.disabled = true;
    button.textContent = 'Anotando...';
    register(root.location.search).then(function (status) {
      if (status === 'login') {
        root.location.assign('auth/login.html?next=' + encodeURIComponent(root.location.pathname + root.location.search));
        return;
      }
      button.disabled = status === 'saved';
      button.textContent = status === 'saved' ? 'Anotado. Obrigado' : 'Não deu certo. Tentar de novo';
    });
  });
}(window));
