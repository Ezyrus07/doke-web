// O pedido de orçamento oferece os próximos dias de atendimento e avisa quando a data cai fora.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'assets/js/patterns/budget-flow.js'), 'utf8');
const block = source.split('// agenda:início')[1].split('// agenda:fim')[0];
const api = vm.runInNewContext(`${block}; ({ nextWorkingDates, dayOffNotice, toDateValue });`, {});

const day = (name, start = '08:00', end = '18:00') => ({ day: name, start, end });
const weekdays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((name) => day(name));

// 25/12/2026 é uma sexta: os próximos dias úteis pulam o fim de semana e nunca incluem hoje.
const from = new Date(2026, 11, 25);
assert.equal(api.nextWorkingDates(weekdays, from).map(api.toDateValue).join(), '2026-12-28,2026-12-29,2026-12-30,2026-12-31');
assert.equal(api.nextWorkingDates([], from).length, 0);

assert.match(api.dayOffNotice(weekdays, '2026-12-27'), /domingo/);
assert.equal(api.dayOffNotice(weekdays, '2026-12-28'), '');
assert.equal(api.dayOffNotice([], '2026-12-27'), '');
assert.equal(api.dayOffNotice(weekdays, ''), '');

assert.match(source, /Escolha hoje ou uma data futura\./);
console.log('PASS budget working days');
