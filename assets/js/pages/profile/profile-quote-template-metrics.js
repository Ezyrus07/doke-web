(function (root) {
  'use strict';

  var panels = new WeakMap();

  function mount(services) {
    var panel = document.querySelector('[data-quote-template-metrics]');
    if (!panel) return;
    var setServices = panels.get(panel);
    if (!setServices && Array.isArray(services) && services.length) {
      setServices = bindPanel(panel);
      panels.set(panel, setServices);
    }
    if (setServices) setServices(services);
  }

  function bindPanel(panel) {
    var eligible = false;
    var request = null;

    var loading = panel.querySelector('[data-quote-metrics-loading]');
    var error = panel.querySelector('[data-quote-metrics-error]');
    var empty = panel.querySelector('[data-quote-metrics-empty]');
    var ready = panel.querySelector('[data-quote-metrics-ready]');
    var refresh = panel.querySelector('[data-quote-metrics-refresh]');
    var rows = panel.querySelector('[data-quote-metrics-list]');
    var sample = panel.querySelector('[data-quote-metrics-sample]');
    var smartHost = panel.querySelector('[data-quote-smart-insights]');
    var smartList = panel.querySelector('[data-quote-smart-insights-list]');

    var summaryNodes = {
      applications: panel.querySelector('[data-quote-metrics-summary="applications"]'),
      started: panel.querySelector('[data-quote-metrics-summary="started"]'),
      completed: panel.querySelector('[data-quote-metrics-summary="completed"]'),
      submitted: panel.querySelector('[data-quote-metrics-summary="submitted"]'),
      conversion: panel.querySelector('[data-quote-metrics-summary="conversion"]')
    };

    function setState(state, message) {
      if (state === 'hidden') {
        delete panel.dataset.metricsState;
        return;
      }
      if (loading) loading.hidden = state !== 'loading';
      if (error) {
        error.hidden = state !== 'error';
        var copy = error.querySelector('[data-quote-metrics-error-copy]');
        if (copy) copy.textContent = message || 'Não foi possível carregar as métricas agora.';
      }
      if (empty) empty.hidden = state !== 'empty';
      if (ready) ready.hidden = state !== 'ready';
      panel.dataset.metricsState = state;
    }

    function number(value) {
      return new Intl.NumberFormat('pt-BR').format(Number(value || 0));
    }

    function percent(value) {
      return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(Number(value || 0)) + '%';
    }

    function duration(seconds) {
      var value = Number(seconds || 0);
      if (!value) return '—';
      if (value < 60) return value + ' s';
      var minutes = Math.round(value / 60);
      return minutes + ' min';
    }

    function sourceLabel(metric) {
      var map = {
        preset: 'Modelo da Kontrat',
        preset_customized: 'Modelo Kontrat personalizado',
        preset_ai_customized: 'Modelo Kontrat otimizado com IA',
        personal_template: 'Modelo pessoal',
        personal_template_customized: 'Modelo pessoal personalizado',
        personal_template_ai_customized: 'Modelo pessoal otimizado com IA',
        custom: 'Criado do zero',
        custom_ai_optimized: 'Criado do zero e otimizado com IA',
        default: 'Formulário padrão'
      };
      return map[metric.templateSource] || 'Formulário';
    }

    function confidenceLabel(value) {
      return value === 'high' ? 'Alta confiança' : value === 'medium' ? 'Confiança média' : 'Amostra inicial';
    }

    function recommendationCopy(item) {
      var values = {
        investigate_dropoff_question: {
          title: 'Revise uma pergunta com saídas concentradas',
          body: 'A pergunta “' + (item.topDropoffQuestionLabel || 'não identificada') + '” foi onde o cliente parou ' + number(item.topDropoffCount) + (Number(item.topDropoffCount) === 1 ? ' vez.' : ' vezes.'),
          evidence: percent(item.topDropoffShare) + ' dos abandonos deste formulário terminaram nesse ponto. Simplifique o texto, torne-a opcional ou mova-a para o final.'
        },
        reduce_question_count: {
          title: 'Encurte o formulário',
          body: 'Este formulário possui ' + number(item.questionCount) + ' perguntas. Seus formulários mais eficientes desta categoria usam cerca de ' + number(item.recommendedQuestionCount) + '.',
          evidence: 'Conversão atual: ' + percent(item.submissionRate) + ' · referência da categoria: ' + percent(item.benchmarkSubmissionRate) + '.'
        },
        improve_completion: {
          title: 'Facilite a conclusão',
          body: 'A taxa de conclusão está abaixo da referência dos seus outros formulários da mesma categoria.',
          evidence: 'Conclusão atual: ' + percent(item.completionRate) + ' · referência: ' + percent(item.benchmarkCompletionRate) + '. Reduza campos obrigatórios e perguntas que repetem informações.'
        },
        improve_review_to_submit: {
          title: 'Reduza a hesitação antes do envio',
          body: 'Parte dos clientes chega à revisão, mas não envia o pedido.',
          evidence: percent(item.completedToSubmissionRate) + ' de quem concluiu efetivamente enviou. Deixe perguntas e expectativas mais claras antes da etapa final.'
        }
      };
      return values[item.code] || {
        title: 'Continue acompanhando',
        body: 'Os dados ainda não apontam uma mudança específica.',
        evidence: 'Atualize o painel quando houver mais preenchimentos.'
      };
    }

    function createMetricCell(label, value) {
      var cell = document.createElement('div');
      cell.className = 'quote-template-metric-row__metric';
      var title = document.createElement('span');
      title.textContent = label;
      var strong = document.createElement('strong');
      strong.textContent = value;
      cell.append(title, strong);
      return cell;
    }

    function createRow(metric, dropoff, hasSuggestion, showBreakdown) {
      var article = document.createElement('article');
      article.className = 'quote-template-metric-row';

      var identity = document.createElement('header');
      identity.className = 'quote-template-metric-row__identity';
      var copy = document.createElement('div');
      var eyebrow = document.createElement('span');
      eyebrow.className = 'quote-template-metric-row__eyebrow';
      eyebrow.textContent = [metric.templateCategory, sourceLabel(metric)].filter(Boolean).join(' · ');
      var title = document.createElement('h4');
      title.textContent = metric.templateLabel;
      copy.append(eyebrow, title);
      identity.appendChild(copy);
      if (showBreakdown) {
        var rate = document.createElement('span');
        rate.className = 'quote-template-metric-row__rate';
        rate.textContent = percent(metric.submissionRate);
        rate.title = 'Pedidos enviados entre os formulários iniciados';
        identity.appendChild(rate);
      }

      var grid = document.createElement('div');
      grid.className = 'quote-template-metric-row__grid';
      grid.appendChild(createMetricCell('Perguntas', number(metric.questionCount)));
      if (showBreakdown) {
        grid.append(
          createMetricCell('Iniciados', number(metric.formsStarted)),
          createMetricCell('Concluídos', number(metric.formsCompleted)),
          createMetricCell('Pedidos', number(metric.requestsSubmitted))
        );
      }
      grid.append(
        createMetricCell('Abandonos', number(metric.abandonedCount)),
        createMetricCell('Tempo médio', duration(metric.avgCompletionSeconds))
      );

      article.append(identity, grid);
      if (dropoff && !hasSuggestion && metric.formsStarted >= 5) {
        var insight = document.createElement('p');
        insight.className = 'quote-template-metric-row__insight';
        insight.textContent = number(dropoff.abandonmentCount) + (Number(dropoff.abandonmentCount) === 1 ? ' cliente parou' : ' clientes pararam') + ' na pergunta “' + dropoff.lastQuestionLabel + '”. Não dá para saber o motivo.';
        article.appendChild(insight);
      }
      return article;
    }

    function createRecommendationCard(item) {
      var card = document.createElement('article');
      card.className = 'quote-template-insight-card';

      var top = document.createElement('div');
      top.className = 'quote-template-insight-card__top';
      var model = document.createElement('span');
      model.textContent = [item.templateCategory, item.templateLabel].filter(Boolean).join(' · ');
      var confidence = document.createElement('span');
      confidence.className = 'quote-template-insight-card__confidence';
      confidence.textContent = confidenceLabel(item.confidence);
      top.append(model, confidence);

      var copy = recommendationCopy(item);
      var title = document.createElement('h5');
      title.textContent = copy.title;
      var body = document.createElement('p');
      body.textContent = copy.body;
      var evidence = document.createElement('small');
      evidence.textContent = copy.evidence;

      card.append(top, title, body, evidence);
      if (item.sampleServiceExternalId) {
        var action = document.createElement('a');
        action.className = 'doke-btn doke-btn--soft doke-btn--sm quote-template-insight-card__action';
        action.href = 'anunciar-servico.html?edit=' + encodeURIComponent(item.sampleServiceExternalId) + '#quote-template-builder';
        action.textContent = 'Revisar formulário';
        card.appendChild(action);
      }
      return card;
    }

    function renderRecommendations(items) {
      var visible = [];
      if (!smartHost || !smartList) return visible;
      var byTemplate = new Set();
      items.filter(function (item) { return item.priority <= 2; }).sort(function (a, b) {
        return a.priority - b.priority || b.formsStarted - a.formsStarted;
      }).some(function (item) {
        if (!byTemplate.has(item.templateIdentity)) {
          byTemplate.add(item.templateIdentity);
          visible.push(item);
        }
        return visible.length === 3;
      });
      smartHost.hidden = !visible.length;
      smartList.replaceChildren.apply(smartList, visible.map(createRecommendationCard));
      return visible;
    }

    function render(data) {
      var metrics = Array.isArray(data && data.metrics) ? data.metrics : [];
      var dropoffs = Array.isArray(data && data.dropoff) ? data.dropoff : [];
      var recommendations = Array.isArray(data && data.recommendations) ? data.recommendations : [];
      var meaningful = metrics.filter(function (item) {
        return item.applicationsCount || item.formsStarted || item.formsCompleted || item.requestsSubmitted;
      });
      if (!meaningful.length) {
        setState('empty');
        return;
      }

      var totals = meaningful.reduce(function (acc, item) {
        acc.applications += item.applicationsCount;
        acc.started += item.formsStarted;
        acc.completed += item.formsCompleted;
        acc.submitted += item.requestsSubmitted;
        return acc;
      }, { applications: 0, started: 0, completed: 0, submitted: 0 });
      var conversion = totals.started ? (totals.submitted / totals.started) * 100 : 0;

      if (summaryNodes.applications) summaryNodes.applications.textContent = number(totals.applications);
      if (summaryNodes.started) summaryNodes.started.textContent = number(totals.started);
      if (summaryNodes.completed) summaryNodes.completed.textContent = number(totals.completed);
      if (summaryNodes.submitted) summaryNodes.submitted.textContent = number(totals.submitted);
      if (summaryNodes.conversion) summaryNodes.conversion.textContent = percent(conversion);
      if (sample) {
        sample.hidden = totals.started >= 20;
        sample.textContent = 'Amostra inicial. A taxa fica mais representativa com mais formulários iniciados.';
      }

      var dropoffByIdentity = dropoffs.reduce(function (map, item) {
        if (!map[item.templateIdentity] || item.abandonmentCount > map[item.templateIdentity].abandonmentCount) {
          map[item.templateIdentity] = item;
        }
        return map;
      }, Object.create(null));
      var suggestedTemplates = new Set(renderRecommendations(recommendations).map(function (item) {
        return item.templateIdentity;
      }));
      rows.replaceChildren.apply(rows, meaningful.map(function (metric) {
        return createRow(metric, dropoffByIdentity[metric.templateIdentity] || null, suggestedTemplates.has(metric.templateIdentity), meaningful.length > 1);
      }));
      setState('ready');
    }

    function load(options) {
      if (!eligible || panel.hidden || !panel.isConnected) return Promise.resolve();
      if (request) return request;
      var service = root.Doke && root.Doke.services && root.Doke.services.quoteTemplateMetrics;
      if (!service || typeof service.getOwnerDashboard !== 'function') {
        setState('error');
        return Promise.resolve();
      }

      setState('loading');
      if (refresh) refresh.disabled = true;
      var pending = Promise.resolve().then(function () {
        return service.getOwnerDashboard(options || {});
      }).then(function (data) {
        if (eligible && panel.isConnected && request === pending) render(data);
      }).catch(function () {
        if (eligible && panel.isConnected && request === pending) setState('error');
      }).finally(function () {
        if (request !== pending) return;
        request = null;
        if (refresh) refresh.disabled = false;
      });
      request = pending;
      return request;
    }

    function setExpanded(expanded) {
      panel.hidden = !expanded;
    }

    refresh && refresh.addEventListener('click', function () { load({ force: true }); });

    function update(services) {
      var hasAds = Array.isArray(services) && services.length > 0;
      if (hasAds === eligible) return;
      eligible = hasAds;
      if (!eligible) {
        setExpanded(false);
        request = null;
        setState('hidden');
      }
    }
    update.refresh = function () { return load({ force: true }); };
    update.show = function (open) {
      if (open && !eligible) return;
      setExpanded(open);
      if (!open) return;
      panel.scrollIntoView({ block: 'nearest' });
      if (!panel.dataset.metricsState) load();
    };
    return update;
  }

  root.addEventListener('doke:quote-template-metric-recorded', function () {
    var panel = document.querySelector('[data-quote-template-metrics]');
    var update = panel && panels.get(panel);
    if (update) update.refresh();
  });
  // Abre pelos três pontinhos de cada anúncio; fecha pelo botão do próprio quadro.
  document.addEventListener('click', function (event) {
    var button = event.target.closest && event.target.closest('[data-quote-metrics-toggle], [data-quote-metrics-close]');
    var panel = button && document.querySelector('[data-quote-template-metrics]');
    var update = panel && panels.get(panel);
    if (update) update.show(!button.matches('[data-quote-metrics-close]'));
  });
  root.DokeInitProfileQuoteTemplateMetrics = mount;
})(window);
