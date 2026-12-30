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

  // O formato que todo calendário lê (iPhone, Google, Outlook). O mesmo código de cada item evita repetir ao baixar de novo.
  function calendar(name, events) {
    const compact = (value) => value.replace(/[-:]|\.\d+/g, '');
    const clean = (value) => String(value).replace(/([\\;,])/g, '\\$1').replace(/\s+/g, ' ');
    const stamp = compact(new Date().toISOString());
    const lines = events.flatMap((event) => ['BEGIN:VEVENT', 'UID:' + event.id + '@kontrat', 'DTSTAMP:' + stamp,
      ...(event.at ? ['DTSTART:' + compact(new Date(event.at).toISOString()), 'DURATION:PT1H'] : ['DTSTART;VALUE=DATE:' + compact(event.day)]),
      'SUMMARY:' + clean(event.title), 'DESCRIPTION:' + clean(event.text), 'URL:' + new URL(event.href, root.location.href).href,
      // Lembrete avisa às 9h do dia.
      ...(event.alarm ? ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + clean(event.title), 'TRIGGER:PT9H', 'END:VALARM'] : []), 'END:VEVENT']);
    save(name, 'text/calendar', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kontrat//Agenda//PT', ...lines, 'END:VCALENDAR', ''].join('\r\n'));
  }

  // O mesmo dia, meses depois; num mês mais curto, o último dia dele.
  function monthsAhead(months, from = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })) {
    const [year, month, day] = from.split('-').map(Number);
    const last = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month - 1 + months, Math.min(day, last))).toISOString().slice(0, 10);
  }

  // Um título que começa com = ou @ seria lido como fórmula pela planilha.
  const cell = (value) => {
    const text = String(value ?? '').replace(/^(?=[=+@\t\r]|-(?!\s?(R\$|\d)))/, "'");
    return /[";\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  };

  root.KontratDeviceShare = Object.freeze({ link, save, cell, calendar, monthsAhead });
})(window);
