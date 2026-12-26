(() => {
  'use strict';

  // Consulta de CEP (ViaCEP), usada pelo primeiro acesso e pela verificação.
  const lookup = async (value, { timeout = 5000 } = {}) => {
    const cep = String(value || '').replace(/\D/g, '');
    if (cep.length !== 8) throw new Error('Digite um CEP válido com 8 números.');
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), timeout);
    try {
      const response = await window.fetch(`https://viacep.com.br/ws/${cep}/json/`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) throw new Error('Não foi possível consultar o CEP.');
      const result = await response.json();
      if (result?.erro || !result?.localidade || !result?.uf) throw new Error('CEP não encontrado. Revise os números.');
      return {
        street: result.logradouro || '',
        neighborhood: result.bairro || '',
        city: result.localidade,
        state: result.uf
      };
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('A consulta demorou mais que o esperado. Tente novamente.');
      throw error;
    } finally {
      window.clearTimeout(timeoutId);
    }
  };

  // Endereço que a pessoa já informou no menu ou no primeiro acesso.
  const read = (key) => {
    try { return window.localStorage.getItem(key) || ''; } catch { return ''; }
  };
  const rememberCep = (value) => {
    const cep = String(value || '').replace(/\D/g, '');
    try { if (cep.length === 8) window.localStorage.setItem('doke.profileCep', cep); } catch {}
  };
  const savedAddress = () => {
    let saved = null;
    try { saved = JSON.parse(read('doke.defaultServiceLocation') || 'null'); } catch {}
    if (saved?.cidade) {
      return {
        postalCode: saved.cep || '', street: saved.rua || '', number: saved.numero || '',
        district: saved.bairro || '', complement: saved.complemento || '',
        city: saved.cidade, state: saved.uf || ''
      };
    }
    const [city = '', state = ''] = read('doke.profileLocation').split(',').map((part) => part.trim());
    return { postalCode: read('doke.profileCep'), city, state };
  };

  window.Doke = window.Doke || {};
  window.Doke.services = window.Doke.services || {};
  window.Doke.services.postalCode = Object.freeze({ lookup, rememberCep, savedAddress });
})();
