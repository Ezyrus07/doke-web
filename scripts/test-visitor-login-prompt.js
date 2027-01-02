// Sem conta, Seguir, Participar e Abrir chamado levam ao login em vez de não fazer nada ou falhar no fim.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');

(async () => {
  const askLogin = read('assets/js/ui/system-dialog.js').match(/askLogin: (function[\s\S]*?\n    \}),\n/)[1];
  const run = async (accepted) => {
    const calls = { assigned: '', options: null };
    const window = {
      location: { pathname: '/perfil.html', search: '?id=1', assign: (url) => { calls.assigned = url; } },
      DokeDialog: { confirm: async (message, options) => { calls.options = options; return accepted; } }
    };
    await new Function('window', `return (${askLogin});`)(window)('Entre na sua conta para seguir.');
    return calls;
  };
  const yes = await run(true);
  assert.equal(yes.options.confirmText, 'Entrar');
  assert.equal(yes.assigned, 'auth/login.html?next=%2Fperfil.html%3Fid%3D1');
  assert.equal((await run(false)).assigned, '');

  assert.match(read('assets/js/pages/profile/follow-button.js'), /if \(!viewer\) return root\.DokeDialog\?\.askLogin\('Entre na sua conta para seguir\.'\);/);
  assert.match(read('assets/js/pages/comunidade.js'), /window\.DokeDialog\?\.askLogin\('Entre na sua conta para participar de comunidades\.'\)/);
  assert.match(read('assets/js/pages/ajuda.js'), /askLogin\('Entre na sua conta para falar com o suporte\.'\)/);
  // Botões sobre a foto não abrem a tela cheia, e o login devolve a pessoa ao anúncio.
  assert.match(read('assets/js/components/media-lightbox.js'), /control !== detailTrigger && detailTrigger\.contains\(control\)\) return;/);
  for (const file of ['assets/js/components/service-favorites-controller.js', 'assets/js/pages/detail-ad-experience.js']) {
    assert.match(read(file), /encodeURIComponent\(root\.location\.pathname \+ root\.location\.search\)\)/);
  }
  assert.doesNotMatch(read('detalhe-anuncio.html'), /data-share-toggle="" type="button" disabled/);
  console.log('PASS visitor login prompt');
})();
