// O preço do anúncio, escrito do mesmo jeito em todas as telas: centavos só quando há.
(function (root) {
  'use strict';
  if (root.KontratServicePrice) return;

  const QUOTE = ['budget', 'quote', 'sob_orcamento', 'sob orçamento'];
  const digits = (value, cents) => value.toLocaleString('pt-BR', { minimumFractionDigits: cents, maximumFractionDigits: cents });

  // "1.200,00", "R$ 49,90" e "49.90" viram número; ponto seguido de três dígitos separa o milhar.
  function toNumber(value) {
    if (typeof value === 'number') return value;
    const text = String(value ?? '').replace(/R\$|\s/g, '');
    if (!/^[\d.,]+$/.test(text)) return NaN;
    return Number(text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text.replace(/\.(?=\d{3}(\D|$))/g, ''));
  }

  function isQuote(service) {
    return !service || QUOTE.includes(String(service.priceMode || service.pricingMode || service.pricingType || service.priceType || '').trim().toLowerCase());
  }

  function amount(service) {
    if (isQuote(service)) return 0;
    return [service.priceValue, service.price, service.startingPrice, service.priceLabel].map(toNumber).find((value) => value > 0) || 0;
  }

  function label(service) {
    const value = amount(service), text = String(service?.priceLabel || '').trim();
    if (value) return 'R$ ' + digits(value, Number.isInteger(value) ? 0 : 2);
    // "A partir de R$ 100" já é uma frase pronta.
    return !isQuote(service) && /\d/.test(text) && Number.isNaN(toNumber(text)) ? text : 'Sob orçamento';
  }

  // O valor como a pessoa digita no campo, ao editar o anúncio.
  label.field = (service) => { const value = amount(service); return value ? digits(value, 2) : ''; };
  root.KontratServicePrice = label;
})(window);
