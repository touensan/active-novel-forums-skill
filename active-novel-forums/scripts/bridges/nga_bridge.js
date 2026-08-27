'use strict';

const http = require('http');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { chromium } = require('playwright');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 4317);
const PROFILE_DIR = process.env.PROFILE_DIR || path.join(os.homedir(), '.local', 'share', 'active-novel-forums', 'nga-profile');
const START_URL = 'https://bbs.nga.cn/nuke.php?__lib=login&__act=account&login';
const VIEWPORT = { width: 1280, height: 800 };
const BRIDGE_TOKEN = process.env.NGA_BRIDGE_TOKEN || '';

let context;
let page;
let operation = Promise.resolve();

function isNgaUrl(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && (url.hostname === 'nga.cn' || url.hostname.endsWith('.nga.cn'));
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
  page.on('framenavigated', async frame => {
    if (frame === page.mainFrame() && !isNgaUrl(frame.url()) && frame.url() !== 'about:blank') {
      await page.goto(START_URL, { waitUntil: 'domcontentloaded' }).catch(() => {});
    }
  });

  if (!isNgaUrl(page.url())) {
    await page.goto(START_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  }

  // NGA may present a one-time JavaScript/Cookie guest check before the login page.
  if ((await page.title().catch(() => '')) === '访客不能直接访问') {
    const retry = page.getByText('如不能自动跳转 可点此链接');
    if (await retry.count()) {
      await retry.click().catch(() => {});
      await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
    }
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

function readJson(req, maxBytes = 16384) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      body += chunk;
      if (size > maxBytes) reject(new Error('request too large'));
    });
    req.on('end', () => {
      try { resolve(JSON.parse(body || '{}')); } catch (error) { reject(error); }
    });
    req.on('error', reject);
  });
}

function postPayloadHash(title, content) {
  return crypto.createHash('sha256').update(title).update('\0').update(content).digest('hex');
}

async function getSessionState() {
  const cookies = await context.cookies('https://bbs.nga.cn');
  const passport = cookies.find(cookie => cookie.name === 'ngaPassportUid');
  return Boolean(passport && passport.value && !passport.value.startsWith('guest'));
}

function validBridgeToken(req) {
  const supplied = Buffer.from(String(req.headers['x-nga-bridge-token'] || ''));
  const expected = Buffer.from(BRIDGE_TOKEN);
  return expected.length >= 32 && supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

async function fetchNgaPage(targetUrl, mode = 'html') {
  if (!isNgaUrl(targetUrl)) throw new Error('Only HTTPS nga.cn URLs are allowed');
  const worker = await context.newPage();
  try {
    await worker.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    if (worker.url().includes('/misc/adpage_insert_')) {
      const skip = worker.getByText(/跳过广告/).first();
      if (await skip.count()) {
        await skip.click().catch(() => {});
        await worker.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
      }
    }
    const meta = { title: await worker.title(), url: worker.url() };
    if (mode === 'html') return { ...meta, html: await worker.content() };
    if (mode === 'listing') {
      const extracted = await worker.evaluate(() => {
        const threads = [...document.querySelectorAll('#topicrows tr.topicrow')].map(row => {
          const topic = row.querySelector('a.topic,a[id^="t_tt"]');
          if (!topic) return null;
          const url = new URL(topic.getAttribute('href'), location.href).href;
          const tid = (url.match(/[?&]tid=(\d+)/) || [])[1];
          const author = row.querySelector('a.author');
          const authorUrl = author ? new URL(author.getAttribute('href'), location.href).href : '';
          return {
            tid,
            title: (topic.textContent || '').replace(/\s+/g, ' ').trim(),
            url,
            replies: Number((row.querySelector('a.replies')?.textContent || '').trim()) || 0,
            author: (author?.textContent || '').replace(/\s+/g, ' ').trim() || null,
            author_uid: (authorUrl.match(/[?&]uid=(\d+)/) || [])[1] || null,
            posted_at: row.querySelector('.postdate')?.getAttribute('title') || row.querySelector('.postdate')?.textContent?.trim() || null,
            last_reply_at: row.querySelector('.replydate')?.getAttribute('title') || row.querySelector('.replydate')?.textContent?.trim() || null,
            last_reply_by: (row.querySelector('.replyer')?.textContent || '').replace(/\s+/g, ' ').trim() || null,
          };
        }).filter(item => item?.tid && item.title);
        const pages = [...document.querySelectorAll('a[href*="page="]')].map(link => Number((link.href.match(/[?&]page=(\d+)/) || [])[1])).filter(Number.isFinite);
        return { threads, page_count: Math.max(1, ...pages) };
      });
      return { ...meta, ...extracted };
    }
    if (mode === 'thread') {
      const extracted = await worker.evaluate(() => {
        const posts = [...document.querySelectorAll('tr.postrow')].map((row, index) => {
          const content = row.querySelector('p.postcontent[id^="postcontent"],.postcontent.ubbcode');
          if (!content) return null;
          const author = row.querySelector('a[id^="postauthor"],a.author');
          const authorUrl = author ? new URL(author.getAttribute('href'), location.href).href : '';
          const floorText = row.querySelector('.posterinfo a[name^="l"]')?.textContent || '';
          const floor = Number((floorText.match(/#(\d+)/) || [])[1]);
          return {
            floor: Number.isFinite(floor) ? floor : index,
            author: (author?.textContent || '').replace(/\s+/g, ' ').trim() || null,
            author_uid: (authorUrl.match(/[?&]uid=(\d+)/) || [])[1] || null,
            posted_at: row.querySelector('[id^="postdate"]')?.textContent?.trim() || null,
            subject: (row.querySelector('[id^="postsubject"]')?.textContent || '').replace(/\s+/g, ' ').trim() || null,
            text: (content.innerText || '').replace(/\n{3,}/g, '\n\n').trim(),
            links: [...content.querySelectorAll('a[href]')].map(link => ({ text: (link.textContent || '').trim(), url: new URL(link.getAttribute('href'), location.href).href })),
            images: [...content.querySelectorAll('img[src]')].map(image => image.currentSrc || image.src).filter(url => url && url !== 'about:blank'),
          };
        }).filter(item => item?.text);
        const pages = [...document.querySelectorAll('a[href*="page="]')].map(link => Number((link.href.match(/[?&]page=(\d+)/) || [])[1])).filter(Number.isFinite);
        const threadTitle = document.querySelector('#postsubject0')?.textContent?.replace(/\s+/g, ' ').trim() || document.title;
        return { thread_title: threadTitle, posts, page_count: Math.max(1, ...pages) };
      });
      return { ...meta, ...extracted };
    }
    throw new Error('Unknown extraction mode');
  } finally {
    await worker.close().catch(() => {});
  }
}

async function createNgaThread(input) {
  if (!await getSessionState()) throw new Error('NGA session is not logged in');

  const fid = Number(input.fid);
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const content = typeof input.content === 'string' ? input.content : '';
  const publish = input.publish === true;
  const payloadHash = postPayloadHash(title, content);

  if (!Number.isSafeInteger(fid) || fid < 1) throw new Error('invalid fid');
  if (!title || title.length > 100) throw new Error('title must contain 1-100 characters');
  if (content.length < 3 || Buffer.byteLength(content, 'utf8') > 512 * 1024) throw new Error('invalid content length');
  if (publish && input.confirm_hash !== payloadHash) throw new Error('publish confirmation hash mismatch');

  const worker = await context.newPage();
  const dialogs = [];
  worker.on('dialog', async dialog => {
    dialogs.push({ type: dialog.type(), message: dialog.message() });
    await dialog.accept().catch(() => {});
  });

  try {
    const editorUrl = `https://bbs.nga.cn/post.php?action=new&fid=${fid}`;
    await worker.goto(editorUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    if (worker.url().includes('/misc/adpage_insert_')) {
      const skip = worker.getByText(/跳过广告/).first();
      if (await skip.count()) {
        await skip.click().catch(() => {});
        await worker.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
      }
    }

    const subject = worker.locator('input[name="post_subject"]');
    const body = worker.locator('textarea[name="post_content"]');
    await subject.waitFor({ state: 'visible', timeout: 20000 });
    await body.waitFor({ state: 'visible', timeout: 20000 });
    await subject.fill(title);
    await body.fill(content);

    const editorState = await worker.evaluate(() => ({
      title: document.querySelector('input[name="post_subject"]')?.value || '',
      content_length: document.querySelector('textarea[name="post_content"]')?.value.length || 0,
      has_post_button: Boolean(window.postfunc && window.postfunc.o_postBtn),
    }));

    const result = {
      status: publish ? 'unknown' : 'ready',
      published: false,
      fid,
      title,
      character_count: content.length,
      byte_count: Buffer.byteLength(content, 'utf8'),
      confirmation_ready: true,
      editor_url: worker.url(),
      editor_state: editorState,
      dialogs,
    };
    if (!publish) return result;
    if (!editorState.has_post_button) throw new Error('NGA post button is unavailable');

    const responsePromise = worker.waitForResponse(response => {
      try {
        const url = new URL(response.url());
        return url.hostname.endsWith('.nga.cn') && url.pathname === '/post.php' && response.request().method() === 'POST';
      } catch {
        return false;
      }
    }, { timeout: 45000 }).catch(() => null);

    await worker.evaluate(() => window.postfunc.o_postBtn.click());
    const response = await responsePromise;
    await worker.waitForTimeout(2500);

    let responseText = '';
    if (response) responseText = await response.text().catch(() => '');
    const pageState = await worker.evaluate(() => ({
      url: location.href,
      title: document.title,
      text: (document.body?.innerText || '').slice(-8000),
      thread_links: [...document.querySelectorAll('a[href*="read.php?tid="]')].map(link => new URL(link.getAttribute('href'), location.href).href),
    }));

    const evidence = [pageState.url, ...pageState.thread_links, responseText].join('\n');
    const tidMatch = evidence.match(/[?&]tid=(\d+)/);
    const tid = tidMatch ? tidMatch[1] : null;
    result.dialogs = dialogs;
    result.response_status = response ? response.status() : null;
    result.result_page = pageState;
    result.tid = tid;
    result.thread_url = tid ? `https://bbs.nga.cn/read.php?tid=${tid}` : null;
    result.published = Boolean(tid);
    result.status = tid ? 'published' : 'unknown';
    return result;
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
      await page.goto('https://bbs.nga.cn/thread.php?fid=524', { waitUntil: 'domcontentloaded', timeout: 30000 });
      break;
    case 'searchtest':
      await page.goto('https://bbs.nga.cn/thread.php?fid=524&key=%E5%B0%8F%E8%AF%B4', { waitUntil: 'domcontentloaded', timeout: 30000 });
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
  <title>NGA 安全登录窗口</title>
  <style>
    :root{color-scheme:dark;--bg:#11100e;--panel:#211f1b;--line:#3c3830;--gold:#d8b36a;--text:#f3eee4;--muted:#aaa397;--ok:#64ca8d}
    *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
    header{position:sticky;top:0;z-index:2;display:flex;gap:10px;align-items:center;padding:10px 12px;background:rgba(17,16,14,.96);border-bottom:1px solid var(--line)}
    .brand{font-weight:750;color:var(--gold);white-space:nowrap}.status{min-width:0;flex:1;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    button,.send{border:1px solid var(--line);border-radius:9px;background:var(--panel);color:var(--text);padding:9px 12px;cursor:pointer}button:active,.send:active{transform:translateY(1px)}
    main{max-width:1280px;margin:auto;padding:12px 12px 88px}.notice{margin:0 0 10px;color:var(--muted)}
    .screen{position:relative;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:#fff;box-shadow:0 12px 32px #0007}
    #screen{display:block;width:100%;height:auto;touch-action:manipulation;cursor:crosshair}.loading{position:absolute;inset:0;display:grid;place-items:center;color:#333;background:#eee}
    .dock{position:fixed;z-index:3;left:0;right:0;bottom:0;display:flex;gap:7px;padding:10px max(10px,env(safe-area-inset-right)) max(10px,env(safe-area-inset-bottom)) max(10px,env(safe-area-inset-left));background:rgba(17,16,14,.97);border-top:1px solid var(--line)}
    #text{min-width:0;flex:1;border:1px solid var(--line);border-radius:9px;background:#fff;color:#111;padding:10px 12px;font-size:16px}.send{background:#7d5725;border-color:#b48b4b;font-weight:700}
    .keys{display:flex;gap:6px}.keys button{padding-inline:10px}
    @media(max-width:700px){header{flex-wrap:wrap}.status{order:3;flex-basis:100%}main{padding:8px 6px 104px}.notice{font-size:12px}.dock{flex-wrap:wrap}.keys{width:100%}.keys button{flex:1}.brand{font-size:13px}}
  </style>
</head>
<body>
  <header><div class="brand">NGA 安全登录</div><div id="status" class="status">正在连接…</div><button onclick="sendEvent({type:'login'})">登录页</button><button onclick="sendEvent({type:'forum'})">版块</button></header>
  <main>
    <p class="notice">请点击下方 NGA 画面中的输入框，再用底部输入栏发送文字。密码仅会转发到当前 NGA 页面，本工具不记录。</p>
    <div class="screen"><div id="loading" class="loading">正在读取浏览器画面…</div><img id="screen" alt="NGA 远程浏览器画面"></div>
  </main>
  <div class="dock">
    <input id="text" type="password" maxlength="256" autocomplete="off" placeholder="输入账号或密码（默认隐藏）">
    <button class="send" onclick="sendText()">发送</button>
    <div class="keys"><button onclick="sendEvent({type:'key',key:'Tab'})">Tab</button><button onclick="sendEvent({type:'key',key:'Backspace'})">退格</button><button onclick="sendEvent({type:'key',key:'Enter'})">回车</button><button onclick="sendEvent({type:'scroll',dy:650})">下滚</button><button onclick="sendEvent({type:'reload'})">刷新</button></div>
  </div>
  <script>
    const screen=document.getElementById('screen'), loading=document.getElementById('loading'), statusEl=document.getElementById('status'), textEl=document.getElementById('text');
    let polling=false;
    async function sendEvent(event){
      try{await fetch('event',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(event),cache:'no-store'});await refresh();}catch(e){statusEl.textContent='操作失败，请重试';}
    }
    async function sendText(){const text=textEl.value;if(!text)return;textEl.value='';await sendEvent({type:'text',text});textEl.focus();}
    textEl.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();sendText();}});
    screen.addEventListener('click',e=>{const r=screen.getBoundingClientRect();sendEvent({type:'click',x:(e.clientX-r.left)*1280/r.width,y:(e.clientY-r.top)*800/r.height});});
    async function refresh(){
      if(polling)return;polling=true;
      try{
        const [shot,state]=await Promise.all([fetch('screen?t='+Date.now(),{cache:'no-store'}),fetch('status?t='+Date.now(),{cache:'no-store'})]);
        if(!shot.ok)throw new Error();const blob=await shot.blob();const old=screen.src;screen.src=URL.createObjectURL(blob);if(old.startsWith('blob:'))URL.revokeObjectURL(old);
        const data=await state.json();statusEl.textContent=(data.loggedIn?'已检测到登录会话 · ':'未登录 · ')+data.title;loading.style.display='none';
      }catch(e){statusEl.textContent='连接中断，正在重试…';}finally{polling=false;}
    }
    refresh();setInterval(refresh,900);
  </script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && pathname === '/') return send(res, 200, html, 'text/html; charset=utf-8');
    if (req.method === 'GET' && pathname === '/screen') {
      const image = await serialize(() => page.screenshot({ type: 'jpeg', quality: 72 }));
      return send(res, 200, image, 'image/jpeg');
    }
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
      const result = await serialize(() => fetchNgaPage(input.url, input.mode));
      return send(res, 200, JSON.stringify(result), 'application/json; charset=utf-8');
    }
    if (req.method === 'POST' && pathname === '/internal/post-new') {
      if (!validBridgeToken(req)) return send(res, 403, 'Forbidden');
      const input = await readJson(req, 768 * 1024);
      const result = await serialize(() => createNgaThread(input));
      return send(res, 200, JSON.stringify(result), 'application/json; charset=utf-8');
    }
    return send(res, 404, 'Not found');
  } catch (error) {
    return send(res, 400, 'Request failed');
  }
});

(async () => {
  await initializeBrowser();
  server.listen(PORT, HOST, () => console.log(`NGA remote browser listening on http://${HOST}:${PORT}`));
})();

async function shutdown() {
  server.close();
  if (context) await context.close().catch(() => {});
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
