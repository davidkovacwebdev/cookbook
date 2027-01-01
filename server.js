// Serves the app and keeps every dish in data/dishes.json. No dependencies.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFile } = require('node:child_process');

const PORT = 4747; // also in app.js
const URL_ = `http://localhost:${PORT}/`;
const ROOT = __dirname;
const FILE = path.join(ROOT, 'data', 'dishes.json');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const PUBLIC = /^\/(index\.html|(app|config|store|seed|sw)\.js|style\.css|manifest\.webmanifest|(icons|fonts)\/[\w-]+\.(svg|png|woff2))$/;

const read = () => (fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf8') : null);
const tag = body => (body === null ? '"none"' : `"${createHash('sha1').update(body).digest('hex')}"`);

function send(res, status, body = '', headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-cache', ...headers });
  res.end(body);
}

function saveDishes(req, res) {
  const chunks = [];
  req.on('data', c => chunks.push(c));
  req.on('end', () => {
    try {
      const dishes = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!Array.isArray(dishes)) return send(res, 400);
      // The file changed since this page read it (another tab, or edited by hand).
      if (req.headers['if-match'] !== tag(read())) return send(res, 412);
      const body = JSON.stringify(dishes, null, 2) + '\n';
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      fs.writeFileSync(FILE + '.tmp', body);
      fs.renameSync(FILE + '.tmp', FILE); // never leaves a half-written file
      send(res, 204, '', { ETag: tag(body) });
    } catch (err) {
      console.error(err.message);
      send(res, err instanceof SyntaxError ? 400 : 500);
    }
  });
}

const server = http.createServer((req, res) => {
  // Only answer to localhost, so other websites can't reach the file through a fake domain.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return send(res, 403);
  const url = req.url.split('?')[0];
  try {
    if (url === '/api/dishes') {
      if (req.method === 'PUT') return saveDishes(req, res);
      if (req.method !== 'GET') return send(res, 405);
      const body = read();
      return send(res, 200, body ?? 'null', { 'Content-Type': 'application/json; charset=utf-8', ETag: tag(body) });
    }
    const file = url === '/' ? '/index.html' : url;
    if (!PUBLIC.test(file)) return send(res, 404);
    send(res, 200, fs.readFileSync(path.join(ROOT, file)), { 'Content-Type': TYPES[path.extname(file)] });
  } catch (err) {
    console.error(err.message);
    send(res, err.code === 'ENOENT' ? 404 : 500);
  }
});

function openApp() {
  if (process.argv.includes('--open') && process.platform === 'darwin') {
    execFile('open', [URL_]);
  }
}

server.on('error', err => {
  if (err.code !== 'EADDRINUSE') throw err;
  console.log(`Port ${PORT} is taken. If the cookbook is already running, open ${URL_}`);
  process.exitCode = 1;
});
server.listen(PORT, 'localhost', () => {
  console.log(`Cookbook: ${URL_}\nDishes:   ${FILE}`);
  openApp();
});
