// Levar algo da Kontrat para fora: compartilhar um link ou guardar um arquivo no aparelho.
(function (root) {
  'use strict';
  if (root.KontratDeviceShare) return;

  // No celular abre a janela do aparelho; no computador copia o link.
  async function link(title, what) {
    const url = root.location.href;
    try {
      if (root.navigator.share) { await root.navigator.share({ title, url }); return; }
      await root.navigator.clipboard.writeText(url);
      root.DokeDialog?.alert('Link ' + what + ' copiado.', { title: 'Compartilhar' });
    } catch (error) {
      // Quem fecha a janela de compartilhar não vê erro.
      if (error?.name !== 'AbortError') root.DokeDialog?.alert(url, { title: 'Copie o link ' + what });
    }
  }

  function save(name, type, text) {
    const url = root.URL.createObjectURL(new root.Blob([text], { type: type + ';charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.hidden = true;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    // O Safari ainda está lendo o arquivo logo depois do clique.
    root.setTimeout(() => root.URL.revokeObjectURL(url), 60000);
  }

  // Um título que começa com = ou @ seria lido como fórmula pela planilha.
  const cell = (value) => {
    const text = String(value ?? '').replace(/^(?=[=+@\t\r]|-(?!\s?(R\$|\d)))/, "'");
    return /[";\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  };

  root.KontratDeviceShare = Object.freeze({ link, save, cell });
})(window);
