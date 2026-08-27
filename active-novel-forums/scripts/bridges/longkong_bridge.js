'use strict';

const http = require('http');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 4318);
const PROFILE_DIR = process.env.PROFILE_DIR || path.join(os.homedir(), '.local', 'share', 'active-novel-forums', 'longkong-profile');
const START_URL = 'https://www.lkong.com/member/login';
const HOME_URL = 'https://www.lkong.com/forums';
const VIEWPORT = { width: 1280, height: 800 };
const BRIDGE_TOKEN = process.env.LONGKONG_BRIDGE_TOKEN || '';
const SESSION_FILE = path.join(PROFILE_DIR, 'session-storage.json');

let context;
let page;
let operation = Promise.resolve();

function isLongkongUrl(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && (url.hostname === 'lkong.com' || url.hostname.endsWith('.lkong.com'));
  } catch {
    return false;
  }
}

function serialize(task) {
  operation = operation.then(task, task);
  return operation;
}

async function initializeBrowser() {
  context = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless: true,
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
    viewport: VIEWPORT,
    locale: 'zh-CN',
    acceptDownloads: false,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  page = context.pages()[0] || await context.newPage();
  if (fs.existsSync(SESSION_FILE)) {
    try {
      const saved = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
      await page.addInitScript(entries => {
        if (location.hostname === 'www.lkong.com') {
          for (const [key, value] of entries) sessionStorage.setItem(key, value);
        }
      }, saved);
    } catch {}
  }
  page.on('framenavigated', async frame => {
    if (frame === page.mainFrame() && !isLongkongUrl(frame.url()) && frame.url() !== 'about:blank') {
      await page.goto(START_URL, { waitUntil: 'domcontentloaded' }).catch(() => {});
    }
  });
  if (!isLongkongUrl(page.url())) {
    await page.goto(START_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  }
}

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store, private',
    'Pragma': 'no-cache',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 16384) reject(new Error('request too large'));
    });
    req.on('end', () => {
      try { resolve(JSON.parse(body || '{}')); } catch (error) { reject(error); }
    });
    req.on('error', reject);
  });
}

async function getSessionState() {
  if (page.url().includes('/member/login')) return false;
  const loginLinks = await page.locator('a[href*="/member/login"]').count().catch(() => 1);
  const cookies = await context.cookies('https://www.lkong.com');
  const loggedIn = loginLinks === 0 && cookies.length > 0;
  if (loggedIn) {
    const entries = await page.evaluate(() => Object.entries(sessionStorage)).catch(() => []);
    if (entries.length) fs.writeFileSync(SESSION_FILE, JSON.stringify(entries), { mode: 0o600 });
  }
  return loggedIn;
}

function validBridgeToken(req) {
  const supplied = Buffer.from(String(req.headers['x-longkong-bridge-token'] || ''));
  const expected = Buffer.from(BRIDGE_TOKEN);
  return expected.length >= 32 && supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

async function fetchLongkongPage(targetUrl, mode = 'html') {
  if (!isLongkongUrl(targetUrl)) throw new Error('Only HTTPS lkong.com URLs are allowed');
  const sessionEntries = await page.evaluate(() => Object.entries(sessionStorage)).catch(() => []);
  const worker = await context.newPage();
  try {
    await worker.addInitScript(entries => {
      if (location.hostname === 'www.lkong.com') {
        for (const [key, value] of entries) sessionStorage.setItem(key, value);
      }
    }, sessionEntries);
    await worker.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await worker.waitForTimeout(1000);
    const meta = { title: await worker.title(), url: worker.url() };
    if (mode === 'html') return { ...meta, html: await worker.content() };
    throw new Error('Extraction mode is not configured yet');
  } finally {
    await worker.close().catch(() => {});
  }
}

async function handleEvent(event) {
  switch (event.type) {
    case 'click': {
      const x = Math.max(0, Math.min(VIEWPORT.width, Number(event.x)));
      const y = Math.max(0, Math.min(VIEWPORT.height, Number(event.y)));
      await page.mouse.click(x, y);
      break;
    }
    case 'text':
      if (typeof event.text !== 'string' || event.text.length > 256) throw new Error('invalid text');
      await page.keyboard.insertText(event.text);
      break;
    case 'key': {
      const allowed = new Set(['Tab', 'Enter', 'Backspace', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
      if (!allowed.has(event.key)) throw new Error('invalid key');
      await page.keyboard.press(event.key);
      break;
    }
    case 'scroll':
      await page.mouse.wheel(0, Math.max(-1200, Math.min(1200, Number(event.dy) || 0)));
      break;
    case 'reload':
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      break;
    case 'login':
      await page.goto(START_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
      break;
    case 'forum':
      await page.goto(HOME_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
      break;
    default:
      throw new Error('unknown event');
  }
}

const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <title>龙空安全登录窗口</title>
  <style>
    :root{color-scheme:dark;--bg:#101418;--panel:#1b252d;--line:#34434e;--accent:#6fb4dc;--text:#eef5f8;--muted:#a5b2ba}
    *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
    header{position:sticky;top:0;z-index:2;display:flex;gap:10px;align-items:center;padding:10px 12px;background:rgba(16,20,24,.96);border-bottom:1px solid var(--line)}
    .brand{font-weight:750;color:var(--accent);white-space:nowrap}.status{min-width:0;flex:1;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    button,.send{border:1px solid var(--line);border-radius:9px;background:var(--panel);color:var(--text);padding:9px 12px;cursor:pointer}button:active,.send:active{transform:translateY(1px)}
    main{max-width:1280px;margin:auto;padding:12px 12px 88px}.notice{margin:0 0 10px;color:var(--muted)}
    .screen{position:relative;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:#fff;box-shadow:0 12px 32px #0007}
    #screen{display:block;width:100%;height:auto;touch-action:manipulation;cursor:crosshair}.loading{position:absolute;inset:0;display:grid;place-items:center;color:#333;background:#eee}
    .dock{position:fixed;z-index:3;left:0;right:0;bottom:0;display:flex;gap:7px;padding:10px max(10px,env(safe-area-inset-right)) max(10px,env(safe-area-inset-bottom)) max(10px,env(safe-area-inset-left));background:rgba(16,20,24,.97);border-top:1px solid var(--line)}
    #text{min-width:0;flex:1;border:1px solid var(--line);border-radius:9px;background:#fff;color:#111;padding:10px 12px;font-size:16px}.send{background:#256187;border-color:#579bc4;font-weight:700}.keys{display:flex;gap:6px}.keys button{padding-inline:10px}
    @media(max-width:700px){header{flex-wrap:wrap}.status{order:3;flex-basis:100%}main{padding:8px 6px 104px}.notice{font-size:12px}.dock{flex-wrap:wrap}.keys{width:100%}.keys button{flex:1}.brand{font-size:13px}}
  </style>
</head>
<body>
  <header><div class="brand">龙空安全登录</div><div id="status" class="status">正在连接…</div><button onclick="sendEvent({type:'login'})">登录页</button><button onclick="sendEvent({type:'forum'})">论坛</button></header>
  <main><p class="notice">请点击下方龙空画面中的输入框，再用底部输入栏发送文字。密码仅转发到当前龙空页面，本工具不记录。</p><div class="screen"><div id="loading" class="loading">正在读取浏览器画面…</div><img id="screen" alt="龙空远程浏览器画面"></div></main>
  <div class="dock"><input id="text" type="password" maxlength="256" autocomplete="off" placeholder="输入账号或密码（默认隐藏）"><button class="send" onclick="sendText()">发送</button><div class="keys"><button onclick="sendEvent({type:'key',key:'Tab'})">Tab</button><button onclick="sendEvent({type:'key',key:'Backspace'})">退格</button><button onclick="sendEvent({type:'key',key:'Enter'})">回车</button><button onclick="sendEvent({type:'scroll',dy:650})">下滚</button><button onclick="sendEvent({type:'reload'})">刷新</button></div></div>
  <script>
    const screen=document.getElementById('screen'),loading=document.getElementById('loading'),statusEl=document.getElementById('status'),textEl=document.getElementById('text');let polling=false;
    async function sendEvent(event){try{await fetch('event',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(event),cache:'no-store'});await refresh();}catch(e){statusEl.textContent='操作失败，请重试';}}
    async function sendText(){const text=textEl.value;if(!text)return;textEl.value='';await sendEvent({type:'text',text});textEl.focus();}
    textEl.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();sendText();}});screen.addEventListener('click',e=>{const r=screen.getBoundingClientRect();sendEvent({type:'click',x:(e.clientX-r.left)*1280/r.width,y:(e.clientY-r.top)*800/r.height});});
    async function refresh(){if(polling)return;polling=true;try{const[shot,state]=await Promise.all([fetch('screen?t='+Date.now(),{cache:'no-store'}),fetch('status?t='+Date.now(),{cache:'no-store'})]);if(!shot.ok)throw new Error();const blob=await shot.blob(),old=screen.src;screen.src=URL.createObjectURL(blob);if(old.startsWith('blob:'))URL.revokeObjectURL(old);const data=await state.json();statusEl.textContent=(data.loggedIn?'已检测到登录会话 · ':'未登录 · ')+data.title;loading.style.display='none';}catch(e){statusEl.textContent='连接中断，正在重试…';}finally{polling=false;}}
    refresh();setInterval(refresh,900);
  </script>
</body></html>`;

const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && pathname === '/') return send(res, 200, html, 'text/html; charset=utf-8');
    if (req.method === 'GET' && pathname === '/screen') return send(res, 200, await serialize(() => page.screenshot({ type: 'jpeg', quality: 72 })), 'image/jpeg');
    if (req.method === 'GET' && pathname === '/status') {
      const state = await serialize(async () => ({ title: await page.title(), url: page.url(), loggedIn: await getSessionState() }));
      return send(res, 200, JSON.stringify(state), 'application/json; charset=utf-8');
    }
    if (req.method === 'POST' && pathname === '/event') {
      const event = await readJson(req);
      await serialize(() => handleEvent(event));
      return send(res, 204, '');
    }
    if (req.method === 'POST' && pathname === '/internal/fetch') {
      if (!validBridgeToken(req)) return send(res, 403, 'Forbidden');
      const input = await readJson(req);
      return send(res, 200, JSON.stringify(await serialize(() => fetchLongkongPage(input.url, input.mode))), 'application/json; charset=utf-8');
    }
    return send(res, 404, 'Not found');
  } catch {
    return send(res, 400, 'Request failed');
  }
});

(async () => {
  await initializeBrowser();
  server.listen(PORT, HOST, () => console.log(`Longkong remote browser listening on http://${HOST}:${PORT}`));
})();

async function shutdown() {
  server.close();
  if (context) await context.close().catch(() => {});
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
