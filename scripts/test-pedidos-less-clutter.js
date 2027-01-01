'use strict';
// Um só lugar para filtrar, sem aviso flutuante na própria lista e sem menu vazio no cartão.
const fs = require('fs'), assert = require('node:assert/strict');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const html = read('pedidos.html'), page = read('assets/js/pages/pedidos.js');
assert.doesNotMatch(html, /data-orders-filter-toggle|data-orders-filters-popover|data-orders-active-chip/);
assert.match(html, /data-orders-quick-filters[\s\S]*?<select[^>]*data-orders-filter-select[\s\S]*?value="cancelled"/);
assert.match(html, /orders-head__actions[\s\S]*?data-kind="agenda"[\s\S]*?data-orders-wallet/);
assert.doesNotMatch(page, /data-context-action|closePopover|filterCountNodes/);
assert.match(page, /if \(secondary\) \{/);
assert.match(read('assets/js/components/operational-event-toast.js'), /dataset\.page === 'pedidos'\) return null/);
assert.match(read('assets/js/core/navigation-registry.js'), /'pedidos\.html': [^\n]*actions: \['search', 'agenda'\]/);
assert.doesNotMatch(read('assets/js/pages/pedidos/orders-action-panels.js'), /filtersPanel|openFilters/);
assert.match(read('assets/js/pages/pedidos/orders-intelligence.js'), /Aguardando o cliente pagar/);
console.log('PASS pedidos less clutter');
