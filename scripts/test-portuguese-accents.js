// Texto que chega à pessoa (na tela ou lido em voz alta) vai com acento.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const words = 'catégorias?|categoría|staté|daté|servicos?|nao|acao|acoes|usuarios?|voce|historico|endereco|orcamentos?|anuncios?|avaliacao|avaliacoes|informacao|informacoes|conclusao|solicitacao|notificacao|publicacao|publicacoes|disponivel|possivel|proxim[oa]|ultim[oa]|codigo|numero|periodo|horarios?|comentarios?|conteudo|paginas?|obrigatori[oa]|valid[oa]s?|invalid[oa]s?|minimo|maximo|tambem|comunicacao|configuracoes|localizacao|verificacao|confirmacao|contestacao|cartao|descricao|titulo|audio|necessari[oa]|responsavel|apos|sao|sera|estao|credito|debito|politica|seguranca|precos?|duvidas?|opcao|opcoes|permissao|sessao|conexao|areas?|unic[oa]|urgencia|emergencia|so|gratis|facil|rapido|experiencia|transferencia|preferencias?|cobranca|mudancas?|alteracao|alteracoes|atencao|devolucao|redefinicao|excluido|concluid[oa]';
const missing = new RegExp('(?:^|[\\s"\'(>])(' + words + ')(?=[\\s.,;:!?)<"\']|$)', 'i');
const blank = (text) => text.replace(/[^\n]/g, ' ');

const files = fs.readdirSync(root).filter((name) => name.endsWith('.html') && name !== 'index.html');
(function walk(folder) {
  for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const name = folder + '/' + entry.name;
    if (entry.isDirectory()) { if (entry.name !== 'mocks') walk(name); } else if (name.endsWith('.js')) files.push(name);
  }
})('assets/js');

const wrong = [];
const twoWays = [];
const internal = [];
for (const file of files) {
  const page = file.endsWith('.html');
  let source = fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, blank);
  if (page) source = source.replace(/<(script|style)[\s\S]*?<\/\1>/g, blank);
  source.split('\n').forEach((line, index) => {
    if (/^\s*\/\//.test(line)) return;
    const texts = page
      ? [...line.matchAll(/(?:aria-label|title|placeholder|alt|data-action-loading-label)="([^"]*)"|>([^<]+)</g)].map((found) => found[1] || found[2])
      : [...line.matchAll(/(['"`])((?:\\.|(?!\1).)*)\1/g)].map((found) => found[2]).filter((text) => /\s/.test(text.trim()));
    // "1 arquivo(s)" não se lê: ou um, ou vários. A operação de pedidos é ferramenta da equipe.
    if (!file.endsWith('admin-order-operations.js')) texts.filter((text) => /[a-zç]\((s|ns|is|es)\)(?![\w(])/.test(text || '')).forEach((text) => twoWays.push(file + ':' + (index + 1) + ' ' + text.trim().slice(0, 90)));
    texts.filter((text) => /^\s*[A-ZÀ-Ú]/.test(text || '') && /projeção|sincronização d|catálogo compartilhado|confirmação remota|autoridade ativa/i.test(text || '')).forEach((text) => internal.push(file + ':' + (index + 1) + ' ' + text.trim().slice(0, 90)));
    // Frase para a pessoa começa com maiúscula; listas de busca e seletores, não.
    texts.filter((text) => text && /^\s*[A-ZÀ-Ú]/.test(text) && missing.test(text)).forEach((text) => wrong.push(file + ':' + (index + 1) + ' ' + text.trim().slice(0, 90)));
  });
}
assert.ok(files.length > 200, 'leu poucos arquivos');
assert.deepStrictEqual(wrong, [], 'falta acento');
assert.deepStrictEqual(twoWays, [], 'singular ou plural, nunca os dois');
assert.deepStrictEqual(internal, [], 'palavra de dentro do sistema');
console.log('Portuguese accents: PASS (' + files.length + ')');
