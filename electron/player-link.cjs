const http = require('node:http');
const { randomBytes } = require('node:crypto');
const { networkInterfaces } = require('node:os');
const qrCode = require('qrcode-generator');

const browserPage = `<!doctype html><html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Экран игроков · Адвентурикон</title><link rel="stylesheet" href="/screen.css">
<main><img alt="Экран игроков"><p role="status">Подключение…</p></main>
<script src="/screen.js" defer></script></html>`;
const browserCSS = `body{margin:0;background:#180f0b;color:#f3dcc0;font:16px system-ui}
main{height:100dvh;display:grid;place-items:center}img{width:100%;height:100%;object-fit:contain}img:not([src]){display:none}
p{margin:16px;text-align:center}p[hidden]{display:none}`;
const browserJS = `
const image = document.querySelector('img'), status = document.querySelector('p');
const key = location.hash.slice(1);
let frameURL, revision = '';
async function tick() {
  try {
    if (!key) throw Error('Открой ссылку, которую выдал мастер.');
    if (document.hidden) return;
    const response = await fetch('/frame', { headers: { Authorization: 'Bearer ' + key, 'If-None-Match': revision } });
    if (response.status === 401) throw Error('Ссылка больше не действует.');
    if (response.status === 304 || response.status === 204) return;
    if (!response.ok) throw Error();
    const nextURL = URL.createObjectURL(await response.blob());
    try {
      const next = new Image();
      next.src = nextURL;
      await next.decode();
      if (frameURL) URL.revokeObjectURL(frameURL);
      frameURL = nextURL;
      image.src = frameURL;
      status.hidden = true;
      revision = response.headers.get('etag') || '';
    } catch (error) { URL.revokeObjectURL(nextURL); throw error; }
  } catch (error) {
    if (frameURL) URL.revokeObjectURL(frameURL);
    frameURL = undefined;
    revision = '';
    image.removeAttribute('src');
    status.textContent = error.message || 'Показ прерван. Пробуем подключиться…';
    status.hidden = false;
  } finally { setTimeout(tick, status.hidden ? 125 : 600); }
}
tick();`;

function localAddresses() {
  return [...new Set(Object.values(networkInterfaces()).flat().filter(entry => entry && entry.family === 'IPv4' &&
    !entry.internal && /^(10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(entry.address)).map(entry => entry.address))];
}

async function startPlayerLink({ address, capture }) {
  const key = randomBytes(24).toString('hex');
  let frame, sequence = 0, capturedAt = 0, pending, closed = false;
  const server = http.createServer({ requestTimeout: 5000, headersTimeout: 5000, maxHeaderSize: 4096 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    if (req.method !== 'GET') return res.writeHead(405).end();
    if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(browserPage);
    if (req.url === '/screen.css') return res.writeHead(200, { 'Content-Type': 'text/css' }).end(browserCSS);
    if (req.url === '/screen.js') return res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(browserJS);
    if (req.url !== '/frame') return res.writeHead(404).end();
    if (req.headers.authorization !== `Bearer ${key}`) return res.writeHead(401).end();
    try {
      if (!pending && Date.now() - capturedAt >= 125) {
        pending = Promise.resolve().then(capture).then(next => {
          if (next?.length && !frame?.equals(next)) { frame = next; sequence++; }
          capturedAt = Date.now();
        }).finally(() => { pending = null; });
      }
      await pending;
      if (closed || res.destroyed) return;
      if (!frame) return res.writeHead(204).end();
      const etag = `"${sequence}"`;
      if (req.headers['if-none-match'] === etag) return res.writeHead(304, { ETag: etag }).end();
      res.writeHead(200, { 'Content-Type': 'image/jpeg', ETag: etag }).end(frame);
    } catch { if (!res.destroyed) res.writeHead(503).end(); }
  });
  server.maxConnections = 40;
  server.keepAliveTimeout = 1500;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, address, () => { server.removeListener('error', reject); resolve(); });
  });
  const url = `http://${address}:${server.address().port}/#${key}`;
  const qr = qrCode(0, 'M');
  qr.addData(url);
  qr.make();
  return {
    url, qr: qr.createDataURL(5, 20),
    stop() { closed = true; server.close(); server.closeAllConnections(); },
  };
}

module.exports = { localAddresses, startPlayerLink };
