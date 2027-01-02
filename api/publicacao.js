'use strict';
// Prévia do link: o WhatsApp e afins não esperam o site carregar, então o endereço
// /p/<código> já responde com foto, autor e texto, e leva a pessoa à publicação.
const fs = require('node:fs');
const path = require('node:path');

// O mesmo endereço e a mesma chave pública do site: só se lê o que um visitante já vê.
const config = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'core', 'supabase-config.js'), 'utf8');
const SUPABASE_URL = /\burl:\s*"(https:\/\/[a-z0-9]+\.supabase\.co)"/.exec(config)[1];
const KEY = /\bpublishableKey:\s*"(sb_publishable_[\w-]+)"/.exec(config)[1];
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const escape = (value) => String(value).replace(/[&<>"]/g,
  (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);

function page(target, tags) {
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<meta name="robots" content="noindex">'
    + '<meta http-equiv="refresh" content="0;url=' + target + '">'
    + tags.map(([key, value]) => '<meta property="' + key + '" content="' + escape(value) + '">').join('')
    + '<title>Kontrat</title></head><body><a href="' + target + '">Abrir na Kontrat</a></body></html>';
}

function createHandler({ fetchImpl = globalThis.fetch } = {}) {
  async function ask(resource, body) {
    const response = await fetchImpl(SUPABASE_URL + resource, {
      method: body ? 'POST' : 'GET',
      headers: { apikey: KEY, authorization: 'Bearer ' + KEY, 'content-type': 'application/json' },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error('consulta recusada');
    return response.json();
  }

  async function preview(id) {
    const [post] = await ask('/rest/v1/professional_portfolio_posts?select=professional_id,description,has_video&id=eq.' + id);
    if (!post) return null;
    const [[author], photo] = await Promise.all([
      ask('/rest/v1/user_profiles?select=username,display_name&user_id=eq.' + post.professional_id),
      // Sem a foto a prévia ainda sai com o texto.
      ask('/storage/v1/object/sign/professional-portfolio/' + post.professional_id + '/' + id, { expiresIn: 3600 })
        .catch(() => null)
    ]);
    const who = author?.username ? '@' + author.username : author?.display_name || 'Profissional';
    const text = String(post.description || '').replace(/\s+/g, ' ').trim();
    return [
      ['og:site_name', 'Kontrat'],
      ['og:type', 'article'],
      ['og:title', who + ' na Kontrat'],
      ['og:description', (text.length > 160 ? text.slice(0, 159) + '…' : text)
        || (post.has_video ? 'Veja este vídeo na Kontrat.' : 'Veja esta publicação na Kontrat.')],
      ...(photo?.signedURL ? [['og:image', SUPABASE_URL + '/storage/v1' + photo.signedURL]] : [])
    ];
  }

  return async function publicationPreview(req, res) {
    const send = (status, html, cache = 'no-store') => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', cache);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.end(html);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, '');
    const asked = new URL(req.url, 'http://local');
    const id = asked.searchParams.get('id') || asked.pathname.split('/p/')[1] || '';
    if (!UUID.test(id)) return send(404, page('/inicio.html', []));
    const target = '/inicio.html?publicacao=' + id;
    try {
      const tags = await preview(id);
      return tags ? send(200, page(target, tags), 'public, max-age=0, s-maxage=300') : send(404, page(target, []));
    } catch {
      return send(503, page(target, []));
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
