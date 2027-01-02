'use strict';
// Detalhe: valor e situação no topo, etapas numa linha e a pessoa com foto; sem títulos repetidos.
const fs = require('fs'), assert = require('node:assert/strict');
const detail = fs.readFileSync('assets/js/pages/pedidos/orders-details.js', 'utf8');
for (const gone of ['>Próxima ação<', '>Visão geral<', '>Etapas do pedido<', 'data-detail-action-note']) assert.ok(!detail.includes(gone), gone);
for (const kept of ['orders-detail-glance__value', 'class="orders-detail-path"', 'data-detail-peer-avatar', '>O que fazer<']) assert.ok(detail.includes(kept), kept);
console.log('PASS pedidos detail summary');
