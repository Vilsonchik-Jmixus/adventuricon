const http = require('node:http');
const { randomBytes } = require('node:crypto');
const { networkInterfaces } = require('node:os');
const qrCode = require('qrcode-generator');

const browserPage = `<!doctype html><html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Экран игроков · Адвентурикон</title><link rel="stylesheet" href="/screen.css">
<main><img alt="Экран игроков" draggable="false"><p role="status">Подключение…</p></main>
<button id="fullscreen" type="button" aria-label="На весь экран" title="На весь экран" hidden>
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
<path d="M3 9V3H9 M15 3H21V9 M21 15V21H15 M9 21H3V15"/>
<path d="M9 3V9H3 M15 3V9H21 M21 15H15V21 M3 15H9V21"/></svg></button>
<script src="/screen.js" defer></script></html>`;
const browserCSS = `body{margin:0;background:#180f0b;color:#f3dcc0;font:16px system-ui}
main{height:100vh;height:100dvh;display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr);place-items:center}
img{display:block;width:100%;height:100%;object-fit:contain;min-width:0;min-height:0}img:not([src]){display:none}
p{margin:16px;text-align:center}
button{position:fixed;right:max(12px,env(safe-area-inset-right));bottom:max(12px,env(safe-area-inset-bottom));width:46px;height:46px;
  background:#101923da;color:#fff;border:1px solid #fff8;border-radius:12px;padding:10px;opacity:0;pointer-events:none}
button.active,button:focus-visible{opacity:1;pointer-events:auto}
button:focus-visible{outline:3px solid #ffd881;outline-offset:3px}
svg{display:block;width:100%;height:100%}
:fullscreen path:first-child,:root:not(:fullscreen) path:last-child{display:none}
@media (prefers-reduced-motion:no-preference){button{transition:opacity .2s}}`;
const browserJS = `
const image = document.querySelector('img'), status = document.querySelector('p');
const key = location.hash.slice(1);
let frameURL, revision = '', slow = 0, fast = 0, idle = 0, timer, loading = false;
let limit = 2;
const expand = document.getElementById('fullscreen');
let fade;
function reveal() {
  if (expand.hidden) return;
  expand.classList.add('active');
  clearTimeout(fade);
  fade = setTimeout(() => expand.classList.remove('active'), 3000);
}
function updateFullscreen() {
  const title = document.fullscreenElement ? 'Выйти из полноэкранного режима' : 'На весь экран';
  expand.title = title;
  expand.setAttribute('aria-label', title);
  expand.hidden = !document.fullscreenElement && (!frameURL || !document.fullscreenEnabled);
  reveal();
}
expand.onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { expand.hidden = !document.fullscreenElement; }
};
document.addEventListener('fullscreenchange', updateFullscreen);
document.addEventListener('pointermove', reveal, { passive: true });
document.addEventListener('pointerdown', reveal, { passive: true });
async function tick() {
  if (loading) return;
  loading = true;
  try {
    if (!key) throw Error('Открой ссылку, которую выдал мастер.');
    if (document.hidden) return;
    const desired = innerWidth * Math.min(devicePixelRatio, 2);
    const size = Math.min(limit, desired < 670 ? 0 : desired < 1000 ? 1 : 2);
    const started = performance.now();
    const response = await fetch('/frame', { headers: { Authorization: 'Bearer ' + key, 'If-None-Match': revision, 'X-Screen-Quality': size } });
    if (response.status === 401) throw Error('Ссылка больше не действует.');
    if (response.status === 304 || response.status === 204) { idle++; return; }
    if (!response.ok) throw Error();
    const contents = await response.blob();
    const received = performance.now() - started;
    slow = received > 430 ? slow + 1 : 0;
    fast = received < 150 ? fast + 1 : 0;
    if (slow >= 2 && size > 0) { limit = size - 1; slow = fast = 0; }
    if (fast >= 12 && limit < 2) { limit++; fast = slow = 0; }
    idle = 0;
    const nextURL = URL.createObjectURL(contents);
    try {
      const next = new Image();
      next.src = nextURL;
      await next.decode();
      const firstFrame = !frameURL;
      if (frameURL) URL.revokeObjectURL(frameURL);
      frameURL = nextURL;
      image.src = frameURL;
      status.hidden = true;
      if (firstFrame) updateFullscreen();
      revision = response.headers.get('etag') || '';
    } catch (error) { URL.revokeObjectURL(nextURL); throw error; }
  } catch (error) {
    if (frameURL) {
      URL.revokeObjectURL(frameURL);
      frameURL = undefined;
      updateFullscreen();
    }
    revision = '';
    image.removeAttribute('src');
    status.textContent = error.message || 'Показ прерван. Пробуем подключиться…';
    status.hidden = false;
  } finally {
    loading = false;
    timer = setTimeout(tick, document.hidden ? 900 : status.hidden ? Math.min(420, 125 + idle * 35) : 600);
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && !loading) { clearTimeout(timer); tick(); } });
tick();`;

function localAddresses() {
  return [...new Set(Object.values(networkInterfaces()).flat().filter(entry => entry && entry.family === 'IPv4' &&
    !entry.internal && /^(10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(entry.address)).map(entry => entry.address))];
}

async function startPlayerLink({ address, getFrame }) {
  const key = randomBytes(24).toString('hex');
  const tiers = [{ width: 640, quality: 62 }, { width: 960, quality: 73 }, { width: 1280, quality: 82 }];
  const versions = tiers.map(() => ({ sequence: 0 }));
  const server = http.createServer({ requestTimeout: 5000, headersTimeout: 5000, maxHeaderSize: 4096 }, (req, res) => {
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
      const tier = ['0', '1', '2'].includes(req.headers['x-screen-quality']) ? Number(req.headers['x-screen-quality']) : 2;
      const frame = versions[tier], { width, quality } = tiers[tier];
      const paint = getFrame();
      if (paint && paint.id !== frame.lastPaint) {
        const { image } = paint;
        const next = (image.getSize().width > width ? image.resize({ width }) : image).toJPEG(quality);
        if (next.length && !frame.body?.equals(next)) { frame.body = next; frame.sequence++; }
        frame.lastPaint = paint.id;
      }
      if (!frame.body) return res.writeHead(204).end();
      const etag = `"${tier}-${frame.sequence}"`;
      if (req.headers['if-none-match'] === etag) return res.writeHead(304, { ETag: etag }).end();
      res.writeHead(200, { 'Content-Type': 'image/jpeg', ETag: etag }).end(frame.body);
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
    stop() { server.close(); server.closeAllConnections(); },
  };
}

module.exports = { localAddresses, startPlayerLink };
