// Função da IA do guia: sucesso, erro e quem não pode usar, sem chamar a IA de verdade.
import assert from 'node:assert/strict';
import { respond, readReply, buildRequest, readInput, SERVICES } from '../supabase/functions/search-guide-ai/guide.mjs';

const reply = (data, stop = 'end_turn') => ({ stop_reason: stop, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(data) }] });
const asked = [], actors = [];
const run = (extra = {}) => respond({
  userId: 'u1', body: { text: 'meu chuveiro parou' },
  limited: async (rule) => { actors.push(rule.actorId); return null; },
  ask: async (request) => { asked.push(request); return reply({ service: 'Eletricista', question: '', options: [] }); },
  ...extra
});

// Sucesso: o serviço da lista volta, com o modelo barato e o esforço baixo.
assert.deepEqual(await run(), { status: 200, body: { kind: 'service', service: 'Eletricista' } });
assert.equal(asked[0].model, 'claude-haiku-5-5');
assert.equal(asked[0].output_config.effort, 'low');
assert.ok(!('temperature' in asked[0]) && !('thinking' in asked[0]));
assert.equal(actors.length, 3, 'limite por minuto, por dia e de todos juntos');
assert.equal(actors[2], '00000000-0000-0000-0000-000000000000');
assert.equal(buildRequest(readInput({ text: 'oi ajuda' }), 'claude-opus-5-6').model, 'claude-opus-5-6');

// Pergunta: até duas; depois disso só vale o serviço.
const question = { service: '', question: 'O que acontece?', options: ['Não esquenta', 'Dá choque'] };
assert.deepEqual(readReply(reply(question), 0), { kind: 'question', question: 'O que acontece?', options: ['Não esquenta', 'Dá choque'] });
assert.deepEqual(readReply(reply(question), 2), { kind: 'unknown' });
const full = readInput({ text: 'chuveiro', answers: [{ question: 'a?', answer: '1' }, { question: 'b?', answer: '2' }, { question: 'c?', answer: '3' }] });
assert.equal(full.answers.length, 2);
assert.match(buildRequest(full).messages[0].content, /Não faça mais perguntas/);
assert.equal(readInput({ text: 'x'.repeat(900) }).text.length, 500);

// Quem não pode: sem login não chama a IA; limite estourado também não.
asked.length = 0;
assert.equal((await run({ userId: '' })).status, 401);
assert.equal((await run({ limited: async () => 'recusa-429' })).refused, 'recusa-429');
assert.equal(asked.length, 0);

// Erros: texto vazio, sem chave, IA fora do ar, resposta cortada, recusada ou inventada.
assert.equal((await run({ body: { text: ' ' } })).status, 400);
assert.equal((await run({ ask: null })).body.error, 'AI_NOT_CONFIGURED');
console.error = () => {};
assert.equal((await run({ ask: async () => { throw new Error('fora do ar'); } })).body.error, 'AI_PROVIDER_FAILED');
assert.equal((await run({ ask: async () => reply(question, 'max_tokens') })).body.error, 'AI_NO_ANSWER');
assert.equal((await run({ ask: async () => ({ stop_reason: 'refusal', content: [] }) })).status, 502);
assert.deepEqual(readReply(reply({ service: 'Advogado', question: '', options: [] }), 0), { kind: 'unknown' });
assert.equal(SERVICES.includes('Montagem'), true);

// Modo busca: devolve serviço e lugar; serviço inventado não passa.
const search = await run({ body: { mode: 'search', text: 'pintor na pituba hoje' },
  ask: async (request) => { asked.push(request); return reply({ service: 'Pintura', neighborhood: 'Pituba', city: '', availableToday: true }); } });
assert.deepEqual(search.body, { kind: 'search', service: 'Pintura', neighborhood: 'Pituba', city: '', availableToday: true });
assert.ok(asked.at(-1).output_config.format.schema.properties.neighborhood);
assert.equal((await run({ body: { mode: 'search', text: 'pintor' }, userId: '' })).status, 401);
assert.equal((await run({ body: { mode: 'search', text: 'x y z' }, ask: async () => reply({ service: 'Advogado', neighborhood: '', city: '', availableToday: false }) })).body.service, '');

// Loja: categoria da lista e o nome a procurar; categoria inventada não passa.
const loja = (data) => run({ body: { mode: 'products', text: 'preciso furar a parede' }, ask: async (request) => { asked.push(request); return reply(data); } });
assert.deepEqual(await loja({ category: 'ferramentas', term: 'furadeira' }), { status: 200, body: { kind: 'products', category: 'ferramentas', term: 'furadeira' } });
assert.match(asked.at(-1).system, /loja/);
assert.deepEqual((await loja({ category: 'armas', term: '' })).body, { kind: 'products', category: '', term: '' });

console.log('search guide ai: ok');
