/* Filtro do Início no celular: abre a janela na própria tela; Aplicar leva a Resultados já filtrado. */
(() => {
  if (window.KontratHomeFilterWindow) return;

  const pairs = (list) => list.map((value) => [value, value]);

  function open() {
    const data = window.DokeSearchData;
    const parent = document.querySelector('main');
    if (!window.KontratFilterSheet || !data || !parent) return false;
    const { locationOptions } = data;
    const empty = (label) => [['', label]];
    window.KontratFilterSheet.open({
      parent,
      multi: true,
      chips: (data.categories || data.catégories || []).map((name) => ({ id: name, name: data.categoryLabel?.(name) || name })),
      selects: [
        { name: 'state', label: 'Estado', options: [...empty('Qualquer estado'), ...pairs(locationOptions.statés || [])] },
        { name: 'city', label: 'Cidade', options: empty('Qualquer cidade') },
        { name: 'neighborhood', label: 'Bairro', options: empty('Qualquer bairro') },
        { name: 'minRating', label: 'Avaliação mínima', options: [['', 'Qualquer nota'], ['4.5', '4,5 ou mais'], ['4', '4 ou mais']] }
      ],
      checks: [
        { name: 'guaranteed', label: 'Com garantia' },
        { name: 'emergency', label: 'Atendimento emergencial' },
        { name: 'online', label: 'Online ou remoto' },
        { name: 'availableToday', label: 'Disponível hoje' }
      ],
      // Cidade depende do estado, e bairro depende da cidade; a resposta atrasada de outra escolha é ignorada.
      onSelect: async (name, sheet) => {
        const { state, city } = sheet.values();
        if (name === 'state') {
          sheet.options('city', []);
          sheet.options('neighborhood', []);
          const cities = state ? await data.loadCities(state) : [];
          if (sheet.values().state === state) sheet.options('city', pairs(cities));
        } else if (name === 'city') {
          sheet.options('neighborhood', []);
          const districts = city ? await data.loadNeighborhoods(state, city) : [];
          if (sheet.values().city === city) sheet.options('neighborhood', pairs(districts));
        }
      },
      onClear: (sheet) => { sheet.options('city', []); sheet.options('neighborhood', []); },
      onApply: ({ chips, values, checks }) => {
        const params = new URLSearchParams();
        chips.forEach((name) => params.append('categories', name));
        Object.entries(values).forEach(([name, value]) => { if (value) params.set(name, value); });
        checks.forEach((name) => params.set(name, '1'));
        const url = 'resultados.html' + (params.size ? '?' + params : '');
        if (window.DokeNavigate) window.DokeNavigate(url);
        else window.location.assign(url);
      }
    });
    return true;
  }

  window.KontratHomeFilterWindow = Object.freeze({ open });
})();
