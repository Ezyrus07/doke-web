// Pedido de aluguel na página do item: quem aluga escolhe as datas; o dono responde. Preço, datas e permissão quem confere é o banco.
(function (root) {
  'use strict';

  const products = root.KontratProfileProducts;
  if (!products || root.KontratRentalBox) return;
  const { money, rentalPrice } = products;
  const DAY = 86400000;

  const MESSAGES = {
    DOKE_RENTAL_BUSY: 'Essas datas já estão reservadas.',
    DOKE_RENTAL_DATES: 'Confira as datas: até 30 diárias, com retirada em até 90 dias.',
    DOKE_RENTAL_ALREADY_ASKED: 'Você já pediu este item. Espere a resposta.',
    DOKE_RENTAL_LIMIT: 'Você fez muitos pedidos. Espere as respostas.',
    DOKE_RENTAL_NOT_AVAILABLE: 'Este item não está disponível agora.',
    DOKE_RENTAL_CHANGED: 'Este pedido mudou. Atualize a página.',
    DOKE_RENTAL_CHANGE_PENDING: 'Já há uma nova data esperando resposta.',
    DOKE_RENTAL_PROBLEM_OPEN: 'Já há um problema informado neste aluguel.'
  };
  const STATUS = { requested: ['Esperando resposta', 'warning'], awaiting_payment: ['Aguardando pagamento', 'warning'],
    paid: ['Pago', 'success'], in_use: ['Em uso', 'success'], returned: ['Devolvido', 'warning'], problem: ['Problema informado', 'warning'], team: ['Com a equipe', 'warning'], finished: ['Concluído', 'neutral'], expired: ['Prazo vencido', 'neutral'], declined: ['Recusado', 'neutral'], cancelled: ['Cancelado', 'neutral'] };
  const FIELDS = 'id,product_id,item_name,renter_id,owner_id,starts_on,ends_on,rent_cents,deposit_cents,status,pay_by,paid_at,new_starts_on,new_ends_on,new_rent_cents,close_reason,received_at,returned_at,deposit_returned_at,pickup_photo,return_photo,problem_by,problem_at,problem_reason,problem_photo,problem_kind,problem_owner_cents,team_requested_at,team_decided_at,team_decision_reason,deposit_to_owner_cents,rent_refund_cents,created_at';
  const PHOTOS = 'rental-photos';

  const state = (request) => root.KontratRentalState(request);
  const deadline = (value) => new Date(value).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(', ', ' às ');

  // O que venceu o prazo é cancelado antes de listar.
  async function sync(api) {
    const { error } = await api.rpc('sync_rentals');
    if (error) console.warn('[KontratRental:sync]', error);
  }

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function button(kind, text, action) {
    const element = node('button', 'doke-btn doke-btn--' + kind, text);
    element.type = 'button';
    if (action) element.addEventListener('click', action);
    return element;
  }

  // Datas como "2026-12-30", no fuso de quem usa o site; a conta de dias não passa por horário.
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const addDays = (value, days) => new Date(Date.parse(value) + days * DAY).toISOString().slice(0, 10);
  const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
  const short = (value) => value.slice(8, 10) + '/' + value.slice(5, 7);
  const count = (days) => days + (days === 1 ? ' diária' : ' diárias');

  // Escolher retirada e devolução no calendário, com o total. Igual para pedir e para mudar a data.
  function datePicker({ busy, prices, deposit, status }) {
    // Primeiro toque: retirar. Segundo, num dia depois: devolver.
    let from = '';
    let to = '';
    const first = today();
    const startLimit = addDays(first, 90);
    const taken = (day) => busy.some((range) => day >= range.starts_on && day <= range.ends_on);
    const hint = node('p', 'rental-box__chosen');
    const calendar = root.KontratRentalCalendar.create({
      first,
      last: addDays(startLimit, 30),
      state: (day) => {
        const choosingEnd = from && !to && day > from;
        if (taken(day)) return { disabled: true, note: 'ocupado', className: 'is-busy' };
        if (day < first || day > (choosingEnd ? addDays(from, 30) : startLimit)) return { disabled: true };
        if (day === from || day === to) return { pressed: true, className: 'is-chosen', note: day === from ? 'retirada' : 'devolução' };
        return { className: to && day > from && day < to ? 'is-between' : '' };
      },
      onPick: (day) => {
        if (!from || to || day <= from) { from = day; to = ''; update(); return; }
        // O dia da devolução ainda é de quem alugou: nada ocupado no meio.
        if (busy.some((range) => from <= range.ends_on && day >= range.starts_on)) {
          from = day; to = ''; update(); status.textContent = MESSAGES.DOKE_RENTAL_BUSY; return;
        }
        to = day;
        update();
      }
    });
    const total = node('dl', 'rental-box__total');
    const line = (label, value) => total.append(node('dt', '', label), node('dd', '', value));
    function update() {
      hint.textContent = !from ? 'Toque no dia de retirar.' : !to ? 'Retirar ' + short(from) + '. Agora toque no dia de devolver.'
        : 'Retirar ' + short(from) + ' e devolver ' + short(to) + '.';
      total.replaceChildren();
      status.textContent = '';
      const chosen = from && to ? daysBetween(from, to) : 0;
      total.hidden = chosen < 1;
      if (total.hidden) return;
      const rent = rentalPrice(chosen, prices.rental_day_cents, prices.rental_week_cents, prices.rental_month_cents);
      line(count(chosen), money(rent));
      line('Caução (volta para você)', money(deposit));
      line('Total', money(rent + deposit));
    }
    update();
    return { nodes: [calendar.box, hint, total], range: () => from && to ? [from, to] : null };
  }

  // O calendário da mudança só abre no toque.
  function changeDates(request, { api, run }) {
    const status = node('p', 'rental-box__note');
    status.setAttribute('role', 'status');
    const panel = node('div', 'rental-box__form rental-box__change');
    panel.hidden = true;
    const toggle = button('tonal doke-btn--sm', 'Mudar data', async () => {
      if (panel.childElementCount) { panel.hidden = !panel.hidden; return; }
      toggle.disabled = true;
      const [item, reserved] = await Promise.all([
        api.from('products').select('rental_day_cents,rental_week_cents,rental_month_cents').eq('id', request.product_id).limit(1),
        api.rpc('rental_busy_dates', { p_product_id: request.product_id })]);
      toggle.disabled = false;
      panel.hidden = false;
      if (item.error || reserved.error || !item.data?.length) { panel.replaceChildren(node('p', 'rental-box__note', MESSAGES.DOKE_RENTAL_NOT_AVAILABLE)); return; }
      // Os dias deste aluguel ficam livres para a escolha.
      const busy = (reserved.data || []).filter((range) => range.starts_on !== request.starts_on || range.ends_on !== request.ends_on);
      const picker = datePicker({ busy, prices: item.data[0], deposit: request.deposit_cents, status });
      const send = button('primary', 'Enviar nova data', () => {
        const range = picker.range();
        if (!range) { status.textContent = 'Escolha o dia de retirar e o de devolver.'; return; }
        run('ask_rental_change', { p_id: request.id, p_starts_on: range[0], p_ends_on: range[1] }, send);
      });
      panel.replaceChildren(...picker.nodes, send, status, node('p', 'rental-box__note', 'A data só muda se o dono aceitar.'));
    });
    return { toggle, panel };
  }

  // Retirada e devolução: uma foto opcional registra como o item estava.
  async function uploadRentalDraft(api, id, stage, file) {
    if (!file) return null;
    const userId = (await api.auth.getSession()).data?.session?.user?.id;
    const photo = await root.DokePortfolioComposer.shrink(file);
    const { data: draft, error } = await api.rpc('reserve_rental_photo_draft', { p_id: id, p_stage: stage });
    if (error) throw error;
    const uploaded = await api.storage.from(PHOTOS).upload(userId + '/' + draft, photo, { contentType: photo.type });
    if (uploaded.error) throw uploaded.error;
    return draft;
  }

  const handOver = (api, reload, rpc, id, title) => root.DokeChatDialog.open({
    title,
    confirmText: title,
    bodyHtml: '<label class="doke-upload-card doke-chat-dialog__upload" data-upload-idle="Toque para escolher"><input type="file" accept="image/jpeg,image/png,image/webp"><span>Foto do item (opcional)</span><small data-upload-status aria-live="polite">Toque para escolher</small></label>',
    collect: (dialog) => ({ files: Array.from(dialog.querySelector('input[type="file"]')?.files || []) }),
    errorText: (failure) => failure?.message === 'DOKE_RENTAL_PHOTO_DRAFT_LIMIT'
      ? 'O limite de fotos pendentes desta etapa foi atingido. Tente depois ou confirme sem foto.'
      : 'Não foi possível. Atualize a página e confira.',
    submit: async ({ files }) => {
      const photo = await uploadRentalDraft(api, id, rpc === 'receive_rental' ? 'pickup' : 'return', files[0]);
      const { error } = await api.rpc(rpc, { p_id: id, p_photo: photo });
      if (error) throw error;
      await reload();
      return true;
    }
  });

  const photoField = (label) => '<label class="doke-upload-card doke-chat-dialog__upload" data-upload-idle="Toque para escolher"><input type="file" accept="image/jpeg,image/png,image/webp"><span>' + label + '</span><small data-upload-status aria-live="polite">Toque para escolher</small></label>';
  const textField = (label, placeholder) => '<textarea class="doke-chat-dialog__text" rows="3" maxlength="500" aria-label="' + label + '" placeholder="' + placeholder + '"></textarea>';
  // "50", "50,00" e "R$ 1.250,00" viram centavos.
  const toCents = (value) => {
    const text = String(value || '').replace(/R\$|\s/g, '');
    return Math.round(Number(text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text || NaN) * 100);
  };

  // Primeiro as opções, como no serviço. O que já foi confirmado não é oferecido como problema.
  // Cada lado só vê o que já poderia ter acontecido; o banco confere o mesmo.
  const PROBLEMS = { no_show: 'Não veio buscar', not_returned: 'Não foi devolvido', damaged: 'Voltou quebrado',
    missing: 'Faltou peça ou acessório', dirty: 'Voltou sujo ou mal cuidado', not_received: 'Não recebi o item',
    defect: 'Veio com defeito', different: 'Veio diferente do anunciado', other: 'Outro motivo' };
  const problemOptions = (request, owner) => {
    const day = today();
    const back = ['damaged', 'missing', 'dirty'];
    let kinds = [];
    if (owner) {
      if (request.returned_at) kinds = back;
      else {
        if (!request.received_at && day > request.starts_on) kinds = ['no_show'];
        if (day > request.ends_on) kinds = kinds.concat('not_returned', back);
      }
    } else if (!request.returned_at) {
      if (!request.received_at) kinds = ['not_received', 'defect', 'different'];
      else if (day <= request.ends_on) kinds = ['defect', 'different'];
    }
    return (kinds.length ? kinds.concat('other') : kinds).map((id) => ({ id, label: PROBLEMS[id] }));
  };

  // O dono diz quanto da caução quer; quem alugou pede o dinheiro de volta.
  const problemForm = (api, reload, request, owner, kind) => {
    // O mesmo critério do banco: só pede caução quando já dá para cobrar dano.
    const asks = owner && kind !== 'no_show' && Boolean(request.returned_at || today() > request.ends_on);
    return root.DokeChatDialog.open({
    title: PROBLEMS[kind],
    confirmText: 'Enviar',
    bodyHtml: textField('O que houve', 'Conte o que aconteceu')
      + (asks ? '<input class="doke-chat-dialog__text" inputmode="decimal" data-amount aria-label="Quanto da caução você quer ficar" placeholder="Quanto da caução quer ficar? (até ' + money(request.deposit_cents) + ')">' : '')
      + photoField('Foto (opcional)'),
    collect: (dialog) => ({ reason: dialog.querySelector('textarea').value.trim(), amount: dialog.querySelector('[data-amount]')?.value,
      files: Array.from(dialog.querySelector('input[type="file"]')?.files || []) }),
    errorText: (failure) => failure?.message === 'DOKE_RENTAL_PHOTO_DRAFT_LIMIT'
      ? 'O limite de fotos pendentes desta etapa foi atingido. Tente depois ou envie sem foto.'
      : String(failure?.message).includes('AMOUNT') ? 'Escreva um valor até ' + money(request.deposit_cents) + '.'
      : String(failure?.message).includes('REASON') ? 'Conte em pelo menos 3 letras.' : 'Não foi possível. Atualize a página e confira.',
    submit: async ({ reason, amount, files }) => {
      if (reason.length < 3) throw new Error('DOKE_REASON_REQUIRED');
      const cents = asks ? toCents(amount) : null;
      if (asks && !(cents >= 1 && cents <= request.deposit_cents)) throw new Error('DOKE_RENTAL_AMOUNT');
      const full = kind === 'other' ? reason : (PROBLEMS[kind] + '. ' + reason).slice(0, 500);
      const photo = await uploadRentalDraft(api, request.id, 'problem', files[0]);
      const { error } = await api.rpc('open_rental_problem',
        { p_id: request.id, p_kind: kind, p_reason: full, p_owner_cents: cents, p_photo: photo });
      if (error) throw error;
      await reload();
      return true;
    }
  });
  };

  const openProblem = async (api, reload, request, owner) => {
    const picked = await root.DokeChatDialog.chooseOne({ title: 'O que aconteceu?', options: problemOptions(request, owner) });
    if (picked) await problemForm(api, reload, request, owner, picked);
  };

  const refuseProblem = (api, reload, request) => root.DokeChatDialog.open({
    title: 'Por que não aceita?',
    confirmText: 'Não aceitar',
    bodyHtml: textField('Sua resposta', 'A equipe vai ler os dois lados'),
    collect: (dialog) => ({ reason: dialog.querySelector('textarea').value.trim() }),
    errorText: (failure) => String(failure?.message).includes('REASON') ? 'Conte em pelo menos 3 letras.' : 'Não foi possível. Atualize a página e confira.',
    submit: async ({ reason }) => {
      if (reason.length < 3) throw new Error('DOKE_REASON_REQUIRED');
      const result = await api.rpc('answer_rental_problem', { p_id: request.id, p_accept: false, p_reason: reason });
      if (result.error) throw result.error;
      await reload();
      return true;
    }
  });

  // Saiu e voltou, sem o dinheiro todo ter sido devolvido; o banco usa o mesmo critério.
  const wasUsed = (request) => Boolean(request.paid_at && (request.rent_refund_cents || 0) < request.rent_cents
    && (request.returned_at || (request.deposit_returned_at && request.received_at && !request.problem_at)));

  // Ficou com o item: só depois que a reclamação termina a favor do dono; o banco usa o mesmo critério.
  const wasKept = (request) => Boolean(request.paid_at && (request.rent_refund_cents || 0) < request.rent_cents
    && !request.returned_at && request.problem_kind === 'not_returned' && request.deposit_returned_at
    && (request.deposit_to_owner_cents > 0 || !request.team_decided_at));

  // As notas que quem está vendo já deu aos aluguéis que pediu e, para os donos, a nota de quem pede.
  const withRatings = async (api, requests, viewer) => {
    const lent = requests.filter((request) => request.owner_id === viewer);
    if (lent.length) {
      const found = await api.rpc('list_rental_renter_ratings', { p_rental_ids: lent.map((request) => request.id) });
      // Sem a resposta não se mostra nota nem se oferece avaliar.
      if (found.error) console.warn('[KontratRental:renter]', found.error);
      else lent.forEach((request) => { request.renter = (found.data || []).find((entry) => entry.rental_id === request.id); });
    }
    const used = requests.filter((request) => request.renter_id === viewer && wasUsed(request));
    if (!used.length) return requests;
    const { data, error } = await api.rpc('list_my_rental_reviews', { p_rental_ids: used.map((request) => request.id) });
    // Sem a resposta não se oferece "Avaliar": poderia já ter sido avaliado.
    used.forEach((request) => { request.my_rating = error ? -1 : data.find((entry) => entry.rental_id === request.id)?.rating || 0; });
    return requests;
  };

  // As fotos são privadas: o endereço é pedido na hora de ver.
  async function showPhotos(api, request) {
    const taken = [['Na retirada', request.pickup_photo, request.renter_id], ['Na devolução', request.return_photo, request.renter_id],
      ['Do problema', request.problem_photo, request.problem_by]].filter(([, id]) => id);
    const signed = await Promise.all(taken.map(([, id, author]) => api.storage.from(PHOTOS).createSignedUrl(author + '/' + id, 3600)));
    const body = node('div', 'rental-box__photos');
    taken.forEach(([label], index) => {
      const figure = node('figure');
      const image = node('img');
      Object.assign(image, { src: signed[index].data?.signedUrl || '', alt: 'Foto do item ' + label.toLowerCase() });
      figure.append(image, node('figcaption', '', label));
      body.append(figure);
    });
    root.DokeChatDialog.open({ title: 'Fotos do item', bodyHtml: body.outerHTML, confirmText: 'Fechar', cancelText: '' });
  }

  // Os botões que cabem a quem está vendo, iguais na página do item, na lista e na conversa.
  function requestActions(request, options) {
    const { api, owner, run, reload, name, talk: canTalk = true } = options;
    const actions = node('div', 'rental-box__actions');
    const notes = [];
    const note = (text) => notes.push(node('p', 'rental-box__note', text));
    const current = state(request);
    const open = request.ends_on >= today() && ['requested', 'awaiting_payment'].includes(current);
    const changing = open && Boolean(request.new_starts_on);
    // Aceito, os dois combinam a retirada por mensagem.
    if (canTalk && ['awaiting_payment', 'paid', 'in_use', 'returned', 'problem', 'team'].includes(current)) {
      const talk = button('tonal doke-btn--sm', 'Conversar', async () => {
        talk.disabled = true;
        const { data, error } = await api.rpc('open_rental_conversation', { p_id: request.id });
        if (error) {
          console.warn('[KontratRental:chat]', error);
          talk.disabled = false;
          actions.append(node('p', 'rental-box__note', 'Não foi possível abrir a conversa.'));
          return;
        }
        // Carregamento completo: a lista de Mensagens precisa vir já com a conversa nova.
        root.location.assign('mensagens.html?conversation=' + encodeURIComponent(data));
      });
      actions.append(talk);
    }
    // Mesma janela de motivo dos serviços; "Voltar" não faz nada.
    const askReason = async (kind, message) => {
      const dialog = root.DokeDeclineReasonDialog;
      const reason = await dialog.request({ kind, message });
      return reason === null ? undefined : reason === dialog.SKIP ? null : reason;
    };
    const cancel = (label, question, kind) => {
      const control = button('tonal doke-btn--sm', label, async () => {
        const reason = await askReason(kind, question);
        if (reason !== undefined) run('cancel_rental', { p_id: request.id, p_reason: reason }, control);
      });
      control.classList.add('rental-box__quiet');
      actions.append(control);
    };
    const answer = (kind, text, accept) => {
      const control = button(kind, text, () => run('decide_rental_change',
        { p_id: request.id, p_accept: accept, p_starts_on: request.new_starts_on, p_ends_on: request.new_ends_on }, control));
      actions.append(control);
    };
    let change = null;
    const who = name ? '@' + name : 'quem alugou';
    const started = request.starts_on <= today();
    const finish = () => {
      const control = button(current === 'returned' ? 'primary doke-btn--sm' : 'tonal doke-btn--sm', 'Voltou tudo certo', async () => {
        if (await root.DokeDialog.confirm('A caução de ' + money(request.deposit_cents) + ' volta para quem alugou.', { title: 'Voltou tudo certo?', confirmText: 'Devolver a caução', cancelText: 'Voltar' })) run('finish_rental', { p_id: request.id }, control);
      });
      actions.append(control);
    };
    if (current === 'paid') {
      if (!started) note('Retirada em ' + short(request.starts_on) + '.');
      else if (owner) {
        note('Aguardando ' + who + ' confirmar a retirada.');
      } else actions.prepend(button('primary doke-btn--sm', 'Recebi o item', () => handOver(api, reload, 'receive_rental', request.id, 'Recebi o item')));
    } else if (current === 'in_use') {
      note('Devolução em ' + short(request.ends_on) + '.');
      // Se ninguém marcar a devolução, o dono consegue encerrar dois dias depois do fim.
      if (owner) { if (addDays(request.ends_on, 2) < today()) finish(); }
      else actions.prepend(button('primary doke-btn--sm', 'Devolvi o item', () => handOver(api, reload, 'return_rental', request.id, 'Devolvi o item')));
    } else if (current === 'returned') {
      note((owner ? 'Confira o item. Sem resposta sua' : 'Sem resposta do dono') + ' até ' + deadline(Date.parse(request.returned_at) + 48 * 3600000) + ', a caução volta sozinha.');
      if (owner) finish();
    } else if (current === 'problem' || current === 'team') {
      const byOwner = request.problem_by === request.owner_id;
      const mine = byOwner === owner;
      note((mine ? 'Você informou: ' : byOwner ? 'O dono informou: ' : 'Quem alugou informou: ') + request.problem_reason.replace(/([^.!?])$/, '$1.')
        + (byOwner && !request.problem_owner_cents ? ' A caução volta inteira e as diárias ficam com o dono.'
          : byOwner ? ' Pede ' + money(request.problem_owner_cents) + ' da caução.' : ' Pede o dinheiro de volta.'));
      if (current === 'team') note('A equipe vai decidir.');
      else {
        const until = deadline(Date.parse(request.problem_at) + 48 * 3600000);
        if (mine) note('Esperando resposta até ' + until + '. Depois a equipe decide.');
        else {
          note('Sem resposta até ' + until + ', a equipe decide.');
          const agree = button('primary doke-btn--sm', 'Aceitar', async () => {
            const what = byOwner && !request.problem_owner_cents ? 'A caução volta inteira e as diárias ficam com o dono.'
              : byOwner ? money(request.problem_owner_cents) + ' da caução fica com o dono e o resto volta.'
              : 'A caução e as diárias voltam para quem alugou.';
            if (await root.DokeDialog.confirm(what + ' É um teste: nenhum valor é movimentado.', { title: 'Aceitar?', confirmText: 'Aceitar', cancelText: 'Voltar' })) {
              run('answer_rental_problem', { p_id: request.id, p_accept: true, p_reason: '' }, agree);
            }
          });
          actions.append(agree, button('tonal doke-btn--sm', 'Não aceitar', () => refuseProblem(api, reload, request)));
        }
      }
    } else if (current === 'finished') {
      if (!request.problem_at) note('Caução de ' + money(request.deposit_cents) + ' devolvida (teste).');
      else {
        const kept = request.deposit_to_owner_cents || 0;
        note('Caução: ' + money(kept) + ' para o dono, ' + money(request.deposit_cents - kept) + ' de volta'
          + (request.rent_refund_cents ? ', e ' + money(request.rent_refund_cents) + ' das diárias devolvidos' : '') + ' (teste).');
        if (request.team_decision_reason) note('Decisão da equipe: ' + request.team_decision_reason);
      }
    }
    const renter = owner ? request.renter : null;
    // A nota de quem pede ajuda o dono a decidir; some depois que o aluguel acaba.
    if (renter?.total && ['requested', 'awaiting_payment', 'paid'].includes(current)) {
      note('Nota de ' + who + ': ★ ' + Number(renter.average).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' em ' + renter.total
        + (renter.total > 1 ? ' aluguéis.' : ' aluguel.') + (renter.last_comment ? ' "' + renter.last_comment + '"' : ''));
    }
    if (renter && (wasUsed(request) || wasKept(request))) {
      if (renter.my_rating) note('Sua nota para ' + who + ': ' + root.DokeReview.starsText(renter.my_rating));
      else {
        actions.append(button('primary doke-btn--sm', 'Avaliar quem alugou', async () => {
          if (await root.DokeReview.askRenter(api, request.id, who)) await reload();
        }));
      }
    }
    if (!owner && request.my_rating === 0) {
      actions.append(button('primary doke-btn--sm', 'Avaliar', async () => {
        if (await root.DokeReview.askRental(api, request.id, request.item_name)) await reload();
      }));
    } else if (!owner && request.my_rating > 0) note('Sua avaliação: ' + root.DokeReview.starsText(request.my_rating));
    // Acabou: a mesma pessoa volta ao anúncio, com o preço e as datas livres de hoje.
    if (!owner && canTalk && current === 'finished') {
      const again = node('a', 'doke-btn doke-btn--tonal doke-btn--sm', 'Alugar de novo');
      again.href = 'produto.html?id=' + request.product_id;
      actions.append(again);
    }
    const late = request.returned_at && Date.now() - Date.parse(request.returned_at) > 48 * 3600000;
    const report = ['paid', 'in_use', 'returned'].includes(current) && started && !late && problemOptions(request, owner).length > 0;
    if (['declined', 'cancelled'].includes(current) && request.close_reason) note('Motivo: ' + request.close_reason);
    if (request.pickup_photo || request.return_photo || request.problem_photo) actions.append(button('tonal doke-btn--sm', 'Ver fotos', () => showPhotos(api, request)));
    if (report) {
      const problem = button('tonal doke-btn--sm', 'Informar um problema', () => openProblem(api, reload, request, owner));
      // Como no serviço: botão comum, antes do principal.
      actions.insertBefore(problem, actions.querySelector('.doke-btn--primary'));
    }
    if (current === 'awaiting_payment' && open) {
      if (owner) note('Aguardando o pagamento' + (name ? ' de @' + name : '') + (request.pay_by ? ' até ' + deadline(request.pay_by) : '') + '.');
      else {
        const cents = request.rent_cents + request.deposit_cents;
        if (request.pay_by) note('Pague até ' + deadline(request.pay_by) + '.' + (changing ? ' Pagar mantém as datas atuais.' : ''));
        actions.prepend(button('primary doke-btn--sm', 'Pagar ' + money(cents), () => root.DokeTestPayment.open({
          kind: 'rental', cents, provider: '', onPaid: reload,
          service: request.item_name + '\nDiárias ' + money(request.rent_cents) + ' + caução ' + money(request.deposit_cents),
          pay: async (method, value) => {
            const result = await api.rpc('pay_rental_test', { p_id: request.id, p_expected_cents: value, p_method: method });
            if (result.error) throw result.error;
          }
        })));
      }
    }
    if (changing) {
      const asked = short(request.new_starts_on) + ' a ' + short(request.new_ends_on) + ', diárias ' + money(request.new_rent_cents) + '.';
      note(owner ? 'Quer mudar para ' + asked : 'Nova data pedida: ' + asked + ' Esperando o dono.');
      if (owner) { answer('primary doke-btn--sm', 'Aceitar nova data', true); answer('tonal doke-btn--sm', 'Recusar data', false); }
      else answer('tonal doke-btn--sm', 'Desistir da mudança', false);
    } else if (open && current === 'requested' && owner) {
      const accept = button('primary doke-btn--sm', 'Aceitar', () => run('decide_rental', { p_id: request.id, p_accept: true }, accept));
      const decline = button('tonal doke-btn--sm', 'Recusar', async () => {
        const reason = await askReason('rentalDecline');
        if (reason !== undefined) run('decide_rental', { p_id: request.id, p_accept: false, p_reason: reason }, decline);
      });
      actions.append(accept, decline);
    } else if (open && !owner) {
      change = changeDates(request, options);
      actions.append(change.toggle);
    }
    if (open && current === 'requested' && !owner) cancel('Cancelar pedido', 'O dono é avisado.', 'rentalRequestCancel');
    else if (current === 'awaiting_payment' && request.starts_on > today()) cancel('Cancelar aluguel', 'A outra pessoa é avisada e as datas ficam livres.', owner ? 'rentalCancelOwner' : 'rentalCancelRenter');
    else if (current === 'paid' && request.starts_on > today()) {
      const back = money(request.rent_cents + request.deposit_cents) + ' de volta (teste)';
      cancel('Cancelar aluguel', owner ? 'Quem alugou recebe ' + back + ' e é avisado.' : 'Você recebe ' + back + ' e o dono é avisado.',
        owner ? 'rentalCancelOwner' : 'rentalCancelRenter');
    } else if (current === 'cancelled' && request.paid_at) {
      note('Cancelado. ' + money(request.rent_cents + request.deposit_cents) + ' devolvidos para quem alugou (teste).');
    }
    if (canTalk && removable(request, owner)) {
      const hide = button('tonal doke-btn--sm', 'Tirar da lista', () => run('hide_rental', { p_id: request.id }, hide));
      hide.classList.add('rental-box__quiet');
      actions.append(hide);
    }
    // Na conversa, os botões são os mesmos do cartão dela.
    if (!canTalk) actions.querySelectorAll('button').forEach((control) => { control.classList.add('messages-order-card__button'); control.classList.remove('doke-btn--sm'); });
    return [...notes, ...(actions.children.length ? [actions] : []), ...(change ? [change.panel] : [])];
  }

  const period = (request) => short(request.starts_on) + ' a ' + short(request.ends_on);
  const days = (request) => count(daysBetween(request.starts_on, request.ends_on));

  // Na lista geral, o mesmo cartão dos pedidos de produto.
  function listCard(request, options) {
    const orders = root.KontratProductOrders;
    // As mesmas marcas dos pedidos de produto: os filtros de Pedidos e Vendas valem aqui.
    const open = request.ends_on >= today();
    const current = state(request);
    // Espera por quem está vendo: o dono responde; quem aluga paga.
    const waiting = root.KontratRentalTurn(request, Boolean(options.owner), today());
    const mark = ['cancelled', 'declined', 'expired'].includes(current) ? ' orders-product__card--cancelled'
      : waiting ? ' orders-product__card--action'
        : current === 'finished' ? ' orders-product__card--done' : '';
    const box = node('li', 'orders-product__card' + mark);
    const head = node('div', 'orders-product__head');
    head.append(node('span', 'orders-product__chip orders-product__chip--' + current, STATUS[current][0]),
      node('small', 'orders-product__muted', options.owner ? '@' + (options.name || 'usuário') : 'Aluguel'));
    const line = node('li');
    const copy = node('span');
    const link = node('a', 'rental-box__item', request.item_name);
    link.href = 'produto.html?id=' + request.product_id;
    copy.append(link, node('small', 'orders-product__muted', period(request) + ' · ' + days(request)));
    line.append(orders.photo(options.photo), copy);
    const items = node('ul', 'orders-product__items');
    items.append(line);
    const total = node('p', 'orders-product__total');
    const label = node('span', '', 'Diárias');
    label.append(node('small', 'orders-product__muted', 'Caução de ' + money(request.deposit_cents) + ' à parte'));
    total.append(label, node('strong', '', money(request.rent_cents)));
    box.append(head, items, total, ...requestActions(request, options));
    return box;
  }

  // As conversas de aluguel, com o item e a situação, para a lista de Mensagens. O banco só entrega as de quem participa.
  async function conversations(api) {
    await sync(api);
    const { data, error } = await api.from('rental_requests').select(FIELDS + ',conversation_id').not('conversation_id', 'is', null);
    if (error) throw error;
    return (data || []).map((request) => ({ id: request.conversation_id, name: request.item_name, status: STATUS[state(request)][0] }));
  }

  // O aluguel de uma conversa de Mensagens, no formato do cartão que Mensagens mostra.
  async function forConversation(api, conversationId) {
    await sync(api);
    const { data, error } = await api.from('rental_requests').select(FIELDS).eq('conversation_id', conversationId).limit(1);
    if (error) throw error;
    const request = data?.[0];
    if (!request) return null;
    const covers = await root.KontratProductOrders.photos(api, [request]);
    const viewer = (await api.auth.getSession()).data?.session?.user?.id;
    const owner = request.owner_id === viewer;
    await withRatings(api, [request], viewer);
    const other = await api.from('user_profiles').select('user_id,username').eq('user_id', request.renter_id);
    // A tela da conversa se redesenha; os botões são montados uma vez para o calendário não fechar sozinho.
    let nodes = null;
    return {
      actions: (box, changed) => {
        if (!box) return;
        if (!nodes) {
          const status = node('p', 'rental-box__note');
          status.setAttribute('role', 'status');
          const run = async (name, args, control) => {
            status.textContent = '';
            control.disabled = true;
            const result = await api.rpc(name, args);
            if (result.error) {
              console.warn('[KontratRental:conversation]', result.error);
              status.textContent = MESSAGES[result.error.message] || 'Não foi possível concluir. Tente novamente.';
              control.disabled = false;
            } else changed();
          };
          const content = node('div', 'rental-box');
          content.append(...requestActions(request, { api, owner, run, reload: changed, name: other.data?.[0]?.username, talk: false }), status);
          root.KontratLiveReload?.watch(content, /^rental_/, changed);
          nodes = content;
        }
        // Antes do "Abrir pedido", na mesma fileira.
        box.prepend(nodes);
      },
      name: request.item_name,
      status: STATUS[state(request)][0],
      facts: [['Datas', period(request)], ['Diárias', money(request.rent_cents)], ['Caução', money(request.deposit_cents)]],
      cover: covers.get(request.product_id) || '',
      href: owner ? 'pedidos.html?aba=vendas&tipo=alugueis' : 'pedidos.html?tipo=alugueis'
    };
  }

  // O que a pessoa tirou da própria lista. Se a situação mudar, o cartão volta.
  async function hiddenRentals(api) {
    const { data, error } = await api.from('rental_hidden').select('rental_id,state');
    if (error) console.warn('[KontratRental:hidden]', error);
    return new Map((data || []).map((row) => [row.rental_id, row.state]));
  }
  // Só quando não há mais nada a fazer: encerrado, ou devolvido para quem alugou.
  const removable = (request, owner) => ['finished', 'declined', 'cancelled', 'expired'].includes(state(request))
    || (!owner && state(request) === 'returned');

  // Tudo o que a pessoa pediu e o que pediram para os itens dela.
  // sides: o que pedi ('asked') e o que pediram para os meus itens ('received').
  async function renderList(body, api, viewer, { sides = ['received', 'asked'], changed = () => {} } = {}) {
    const list = node('div', 'rental-box rental-list');
    const status = node('p', 'rental-box__note');
    status.setAttribute('role', 'status');
    async function run(name, args, control) {
      status.textContent = '';
      control.disabled = true;
      try {
        const { error } = await api.rpc(name, args);
        if (error) throw error;
        changed(await load());
      } catch (error) {
        console.warn('[KontratRental:list]', error);
        status.textContent = MESSAGES[error?.message] || 'Não foi possível concluir. Tente novamente.';
        control.disabled = false;
      }
    }
    const reload = async () => changed(await load());
    async function load() {
      await sync(api);
      const read = async (side) => {
        if (!sides.includes(side)) return [];
        const { data, error } = await api.from('rental_requests').select(FIELDS)
          .eq(side === 'asked' ? 'renter_id' : 'owner_id', viewer).order('created_at', { ascending: false }).limit(30);
        if (error) throw error;
        return data || [];
      };
      const [asked, received] = await Promise.all([read('asked'), read('received')]);
      await withRatings(api, [...asked, ...received], viewer);
      const people = received.length
        ? await api.from('user_profiles').select('user_id,username').in('user_id', received.map((r) => r.renter_id)) : { data: [] };
      const names = new Map((people.data || []).map((p) => [p.user_id, p.username]));
      const photos = await root.KontratProductOrders.photos(api, [...asked, ...received]);
      const hidden = await hiddenRentals(api);
      const section = (title, requests, owner) => {
        requests = requests.filter((request) => hidden.get(request.id) !== state(request));
        if (!requests.length) return [];
        const cards = node('ul', 'orders-product__list');
        cards.append(...requests.map((request) =>
          listCard(request, { api, owner, name: names.get(request.renter_id), photo: photos.get(request.product_id), run, reload })));
        // Com um lado só, a aba já diz o que é.
        return sides.length > 1 ? [node('h2', 'orders-product__history', title), cards] : [cards];
      };
      list.replaceChildren(...section('Pedidos para os meus itens', received, true), ...section('Aluguéis que pedi', asked, false), status);
      return asked.length + received.length;
    }
    // Quem chama conta os cartões: avisa só depois de eles estarem na tela.
    const total = await load();
    body.replaceChildren(list);
    changed(total);
    root.KontratLiveReload?.watch(list, /^rental_/, reload);
  }

  // O dono fecha os dias em que o item não pode sair; um toque fecha, outro abre. Igual no anúncio e em Meus itens.
  // onOpen lê os dias fechados quando a agenda só carrega no toque.
  function ownerDays({ api, productId, rentals, blocked, status, label, onOpen }) {
    const wrap = node('div', 'rental-box__days');
    const rented = (day) => rentals().some((r) => r.product_id === productId && r.status === 'accepted' && day >= r.starts_on && day <= r.ends_on);
    const first = today();
    const last = addDays(first, 120);
    let saving = false;
    const calendar = root.KontratRentalCalendar.create({
      first,
      last,
      state: (day) => {
        if (rented(day)) return { disabled: true, note: 'alugado', className: 'is-busy' };
        if (day < first || day > last) return { disabled: true };
        return blocked().has(day) ? { pressed: true, note: 'fechado por você', className: 'is-blocked' } : {};
      },
      onPick: async (day) => {
        if (saving) return;
        saving = true;
        status.textContent = '';
        const close = !blocked().has(day);
        try {
          const { error } = await api.rpc('set_rental_blocked', { p_product_id: productId, p_day: day, p_blocked: close });
          if (error) throw error;
          if (close) blocked().add(day); else blocked().delete(day);
          calendar.draw(day);
        } catch (error) {
          console.warn('[KontratRental:days]', error);
          status.textContent = MESSAGES[error?.message] || 'Não foi possível salvar o dia. Tente novamente.';
        }
        saving = false;
      }
    });
    const panel = node('div', 'rental-box__form');
    panel.append(node('p', 'rental-box__note', 'Toque no dia para fechar ou abrir. Aluguel aceito já fica fechado.'), calendar.box);
    panel.hidden = true;
    const toggle = button('tonal doke-btn--sm', label, async () => {
      if (panel.hidden && onOpen) {
        toggle.disabled = true;
        const opened = await onOpen();
        toggle.disabled = false;
        if (!opened) return;
        calendar.draw();
      }
      panel.hidden = !panel.hidden;
      toggle.setAttribute('aria-expanded', String(!panel.hidden));
    });
    toggle.setAttribute('aria-expanded', 'false');
    wrap.append(toggle, panel);
    return { box: wrap, toggle, panel, draw: calendar.draw };
  }

  async function blockedDays(api, productId) {
    const { data, error } = await api.from('rental_blocked_days').select('day').eq('product_id', productId);
    if (error) throw error;
    return new Set((data || []).map((entry) => entry.day));
  }

  // Meus itens: a agenda de um item, para o botão e o painel ficarem onde o cartão quiser.
  function agenda(api, productId, rentals) {
    let blocked = new Set();
    const status = node('p', 'rental-box__note');
    status.setAttribute('role', 'status');
    const days = ownerDays({ api, productId, rentals, blocked: () => blocked, status, label: 'Agenda', onOpen: async () => {
      status.textContent = '';
      try { blocked = await blockedDays(api, productId); return true; } catch (error) {
        console.warn('[KontratRental:agenda]', error);
        status.textContent = 'Não foi possível abrir a agenda. Tente novamente.';
        return false;
      }
    } });
    const panel = node('div', 'rental-box rental-box__agenda');
    panel.append(days.panel, status);
    return { toggle: days.toggle, panel, draw: days.draw };
  }

  // Aluguéis em aberto dos itens de quem vende.
  async function ownerRentals(api, ownerId) {
    await sync(api);
    const { data, error } = await api.from('rental_requests').select(FIELDS)
      .eq('owner_id', ownerId).in('status', ['requested', 'accepted']).order('starts_on', { ascending: true });
    if (error) throw error;
    return data || [];
  }

  // A situação de um item, em uma frase, e quantos pedidos esperam resposta.
  function situation(requests, productId) {
    const mine = requests.filter((request) => request.product_id === productId);
    const current = mine.find((request) => request.status === 'accepted' && !['finished', 'expired'].includes(state(request)));
    const step = current && state(current);
    const text = !current ? 'Sem aluguel no momento'
      : step === 'problem' || step === 'team' ? 'Problema em andamento'
        : step === 'returned' ? 'Devolvido: confira o item'
          : step === 'awaiting_payment' ? 'Aguardando pagamento'
            : current.received_at || current.starts_on <= today() ? 'Alugado até ' + short(current.ends_on)
              : 'Reservado a partir de ' + short(current.starts_on);
    return { text, busy: Boolean(current), waiting: mine.filter((request) => request.status === 'requested').length };
  }

  function create(api, row, viewer) {
    const box = node('div', 'rental-box');
    box.id = 'aluguel';
    const owner = viewer === row.seller_id;
    const status = node('p', 'rental-box__note');
    status.setAttribute('role', 'status');
    let busy = [];
    let requests = [];
    let blocked = new Set();
    let days = null;

    async function send(range, control) {
      status.textContent = '';
      control.disabled = true;
      if (root.KontratCpf && !(await root.KontratCpf.ensure())) { control.disabled = false; return; }
      // Envio e confirmação na mesma janela do carrinho, com o visto que se desenha.
      const orders = 'pedidos.html?tipo=alugueis';
      const sending = root.KontratSubmitDialog?.create(document.body, { href: orders, action: 'Ver em Pedidos' });
      sending?.pending('Enviando o pedido…', 'Não feche a página.');
      try {
        const { error } = await api.rpc('request_rental', { p_product_id: row.id, p_starts_on: range[0], p_ends_on: range[1] });
        if (error) throw error;
        sending?.success('Pedido enviado! 🎉', 'Agora é esperar a resposta. Avisamos quando chegar.');
        await load();
      } catch (error) {
        sending?.hide();
        console.warn('[KontratRental]', error);
        status.textContent = MESSAGES[error?.message] || 'Não foi possível concluir. Tente novamente.';
        control.disabled = false;
      }
    }

    // Os pedidos e os botões deles ficam em Pedidos; o anúncio só avisa e leva até lá.
    function shortcut(open) {
      const waiting = open.filter((request) => request.status === 'requested').length;
      const text = owner
        ? (waiting ? waiting + (waiting === 1 ? ' pedido esperando' : ' pedidos esperando') + ' a sua resposta.' : 'Este item tem aluguel em andamento.')
        : open.every((request) => state(request) === 'finished') ? 'Falta avaliar o seu aluguel.' : 'Você já pediu este item.';
      const link = node('a', 'doke-btn doke-btn--tonal doke-btn--sm', 'Ver em Pedidos');
      link.href = owner ? 'pedidos.html?aba=vendas&tipo=alugueis' : 'pedidos.html?tipo=alugueis';
      const wrap = node('div', 'rental-box__shortcut');
      wrap.append(node('p', 'rental-box__note', text), link);
      return wrap;
    }

    function form() {
      const wrap = node('div', 'rental-box__form');
      const picker = datePicker({ busy, prices: row, deposit: row.rental_deposit_cents, status });
      const ask = button('primary', 'Enviar pedido', () => {
        if (!viewer) { root.location.assign('auth/login.html?next=' + encodeURIComponent(root.location.pathname + root.location.search)); return; }
        const range = picker.range();
        if (!range) { status.textContent = 'Escolha o dia de retirar e o de devolver.'; return; }
        send(range, ask);
      });
      // O anúncio fica curto: o calendário só abre quando a pessoa quer alugar.
      const panel = node('div', 'rental-box__form');
      const show = (open) => {
        panel.hidden = !open;
        start.hidden = open;
        start.setAttribute('aria-expanded', String(open));
      };
      const start = button('primary', 'Pedir para alugar', () => show(true));
      panel.append(...picker.nodes, ask, button('tonal', 'Fechar', () => { show(false); status.textContent = ''; start.focus(); }),
        node('p', 'rental-box__note', 'O dono precisa aceitar. Depois você paga em até 24 horas (teste, nada é cobrado).'));
      show(false);
      wrap.append(start, panel);
      return wrap;
    }

    async function load() {
      if (viewer) await sync(api);
      const reserved = await api.rpc('rental_busy_dates', { p_product_id: row.id });
      busy = reserved.data || [];
      if (viewer) {
        const found = await api.from('rental_requests').select(FIELDS)
          .eq('product_id', row.id).in('status', ['requested', 'accepted']).order('starts_on', { ascending: true });
        if (found.error) throw found.error;
        // Aluguel que já terminou sai da lista.
        const all = await withRatings(api, found.data || [], viewer);
        requests = all.filter((request) => request.ends_on >= today() || (request.paid_at && !request.deposit_returned_at) || request.my_rating === 0);
      }
      // Encerrado só conta enquanto falta avaliar.
      const open = requests.filter((request) => !['finished', 'expired'].includes(state(request)) || request.my_rating === 0);
      const content = open.length ? [shortcut(open)] : [];
      if (owner) {
        blocked = await blockedDays(api, row.id);
        // O calendário é o mesmo entre atualizações: continua aberto e no mês escolhido.
        if (days) days.draw(); else days = ownerDays({ api, productId: row.id, rentals: () => requests,
          blocked: () => blocked, status, label: 'Marcar dias que não posso' });
        content.push(days.box);
      }
      // Com um pedido esperando, não há outro a fazer.
      else if (!requests.some((request) => request.status === 'requested')) content.push(form());
      const times = (await api.rpc('rental_times', { p_product_id: row.id })).data;
      if (times > 0) content.unshift(node('p', 'rental-box__note', 'Alugado ' + times + (times > 1 ? ' vezes' : ' vez')));
      box.replaceChildren(...content, status);
    }

    if (viewer) root.KontratLiveReload?.watch(box, /^rental_/, load);
    return { box, load };
  }

  root.KontratRentalBox = Object.freeze({ create, renderList, conversations, forConversation, agenda, ownerRentals, situation });
})(window);
