// 提案 B1（入口の整理）の試作のスクショを撮る（2026-12-12）。
// 本番のメイン画面を GET だけで開き（GET 以外の通信は止める）、ブラウザの中でタブの部分を variants.json の並びへ差し替えて撮る。
// static/index.html は変えない。撮った PNG だけを static/ai-idle-work/b1/ に置く。
// 使い方: node shoot.mjs <メイン画面のURL> <出力PNG> <幅> <高さ> <current|A|A-open|B|C|hub> <Chromeの一時プロフィールを置くフォルダ>
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [url, out, w = '1280', h = '900', mode = 'current', profileBase] = process.argv.slice(2);
if (!url || !out || !profileBase) {
  console.error('usage: node shoot.mjs URL OUT.png WIDTH HEIGHT MODE PROFILE_BASE_DIR');
  process.exit(2);
}
const spec = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'variants.json'), 'utf8'));
const port = 9347;
const profile = mkdtempSync(join(profileBase, 'b1-chrome-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch {}
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0; const pending = new Map(); const blocked = []; const errors = [];
  const send = (method, params = {}) => new Promise((r) => { id += 1; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result || m.error); pending.delete(m.id); return; }
    if (m.method === 'Fetch.requestPaused') {
      const q = m.params.request;
      if (['GET', 'HEAD', 'OPTIONS'].includes(q.method)) send('Fetch.continueRequest', { requestId: m.params.requestId });
      else { blocked.push(q.method + ' ' + q.url); send('Fetch.failRequest', { requestId: m.params.requestId, errorReason: 'BlockedByClient' }); }
    }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
  });
  await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: +w < 600 });
  await send('Page.navigate', { url });
  await sleep(5000);

  const inject = (specJson, modeName) => {
    const spec = JSON.parse(specJson);
    const style = document.createElement('style');
    style.textContent = spec.style + ((spec.variants[modeName.replace('-open', '')] || {}).css || '');
    document.head.appendChild(style);
    const nav = document.querySelector('nav.app-tabs');
    const pool = new Map();
    nav.querySelectorAll('.tab-button').forEach((el) => pool.set(el.dataset.tab ? 'tab:' + el.dataset.tab : el.getAttribute('href'), el));
    const make = (key) => {
      if (pool.has(key)) return pool.get(key).cloneNode(true);
      const n = spec.newItems[key];
      if (!n) throw new Error('unknown key ' + key);
      const a = document.createElement('a');
      a.className = 'tab-button architecture-link b1-new';
      a.href = n.href || key;
      a.innerHTML = '<span></span><small></small>';
      a.querySelector('span').textContent = n.title;
      a.querySelector('small').textContent = n.sub;
      return a;
    };
    const makeDropdown = (d, open) => {
      const dd = document.createElement('details');
      dd.className = 'tab-button b1-dd';
      dd.innerHTML = '<summary><span></span><small></small></summary><div class="b1-dd-menu"></div>';
      dd.querySelector('summary span').textContent = d.title;
      dd.querySelector('summary small').textContent = d.sub;
      d.items.forEach((k) => dd.querySelector('.b1-dd-menu').appendChild(make(k)));
      dd.open = open;
      return dd;
    };
    const fill = (target, items, open) => items.forEach((k) => target.appendChild(typeof k === 'string' ? make(k) : makeDropdown(k.dropdown, open)));
    if (modeName === 'hub') {
      const main = document.querySelector('main#main-content');
      const box = document.createElement('div');
      box.className = 'b1-hub';
      box.innerHTML = '<div class="section-heading"><div><p class="kicker">ALL PAGES</p><h2></h2></div><p></p></div>';
      box.querySelector('h2').textContent = spec.hub.title;
      box.querySelector('.section-heading > p').textContent = spec.hub.lead;
      spec.hub.sections.forEach((s) => {
        const sec = document.createElement('section');
        sec.className = 'b1-hub-section';
        sec.innerHTML = '<h3></h3><nav class="app-tabs"></nav>';
        sec.querySelector('h3').textContent = s.label;
        fill(sec.querySelector('nav'), s.items, false);
        sec.querySelectorAll('.active').forEach((el) => el.classList.remove('active'));
        box.appendChild(sec);
      });
      main.replaceChildren(box);
      window.scrollTo(0, Math.max(0, main.offsetTop - 8));
      return { tabs: box.querySelectorAll('.tab-button').length, newTabs: box.querySelectorAll('.b1-new').length };
    }
    if (modeName !== 'current') {
      const v = spec.variants[modeName.replace('-open', '')];
      const wrap = document.createElement('div');
      wrap.className = 'b1-groups';
      v.groups.forEach((g) => {
        if (g.label) {
          const p = document.createElement('p');
          p.className = 'b1-group-label';
          p.textContent = g.label;
          wrap.appendChild(p);
        }
        const n = document.createElement('nav');
        n.className = 'app-tabs';
        fill(n, g.items, modeName.endsWith('-open'));
        wrap.appendChild(n);
      });
      nav.replaceWith(wrap);
    }
    // タブより下（○×学習などの画面）は、回答の集計が写るので仮の枠に置き換える（公開リポジトリに置く画像のため）
    document.querySelectorAll('.tab-panel').forEach((panel) => { panel.hidden = true; });
    const holder = document.createElement('div');
    holder.className = 'b1-placeholder';
    holder.textContent = 'ここから下に、選んだ画面（○×学習など）が出ます';
    (document.querySelector('.b1-groups') || document.querySelector('nav.app-tabs')).after(holder);
    const top = document.querySelector('.b1-groups, nav.app-tabs');
    window.scrollTo(0, Math.max(0, top.getBoundingClientRect().top + window.scrollY - 8));
    const scope = document.querySelector('.b1-groups') || document.querySelector('nav.app-tabs');
    return {
      tabs: [...(scope.matches('nav') ? [scope] : scope.querySelectorAll('nav.app-tabs'))].reduce((n, x) => n + x.children.length, 0),
      newTabs: scope.querySelectorAll('.b1-new').length,
      loadingLeft: (scope.innerText.match(/読込中/g) || []).length,
    };
  };
  const res = await send('Runtime.evaluate', {
    expression: `(${inject.toString()})(${JSON.stringify(JSON.stringify(spec))}, ${JSON.stringify(mode)})`,
    returnByValue: true,
  });
  await sleep(800);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(out, Buffer.from(shot.data, 'base64'));
  console.log(JSON.stringify({ mode, size: `${w}x${h}`, result: res.result ? res.result.value : res, exception: res.exceptionDetails ? res.exceptionDetails.text : null, blocked, errors }));
  ws.close();
} finally {
  chrome.kill();
}
