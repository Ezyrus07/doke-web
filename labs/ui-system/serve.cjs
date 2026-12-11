'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = fs.realpathSync(path.resolve(__dirname, '../..'));
const port = Number(process.argv[2] || 4175);
const catalogPath = '/labs/ui-system/';
const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.avif': 'image/avif'
};

http.createServer((request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }
  if (urlPath === '/' || urlPath === catalogPath.slice(0, -1)) {
    response.writeHead(302, { Location: catalogPath }).end();
    return;
  }
  if (urlPath === catalogPath) urlPath += 'index.html';
  const isCatalog = /^\/labs\/ui-system\/(?:index\.html|catalog\.(?:css|js)|fonts\/poppins-(?:400|600|700)\.woff2)$/.test(urlPath);
  const isAsset = /^\/assets\/(?:css|js|img)\/[\w./-]+$/.test(urlPath) && !urlPath.endsWith('.html');
  const type = contentTypes[path.extname(urlPath)];
  if ((!isCatalog && !isAsset) || !type || urlPath.split('/').includes('..')) {
    response.writeHead(404).end();
    return;
  }

  try {
    const file = fs.realpathSync(path.join(root, urlPath));
    if (!file.startsWith(root + path.sep) || !fs.statSync(file).isFile()) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow'
    });
    if (request.method === 'HEAD') response.end();
    else fs.createReadStream(file).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => {
  console.log('Catálogo local em http://127.0.0.1:' + port + catalogPath);
});
