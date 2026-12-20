// 3人（ゴースト1・ヒト2）で館に入り、そのあとは命令を1つずつ受けて動かす道具（GitHub の機械の中で使う）。
// 1台の機械に3人だと館の中で1秒に1コマしか動かないので、1人ずつ別の機械で開く（ME=1〜3。3番がゴースト）。
// 1番が部屋を作り、コードを枝 play-out-1 の out/room.txt に置く。2番→3番の順にそのコードで入る。
// 命令は枝 play-cmd の cmd/<人>/<番号>.mjs（中身は `export default async (P, H) => { … }`。P[0] が自分の画面）。0 から順に読む。
// 結果は枝 play-out-<人> の out/<番号>.txt と写真 out/<番号>_<名前>.jpg に置く（git で押す）。
// 押す場所は窓 1280x720 の時の位置（.claude/skills/yurei-web-play/references/道順.md と同じ）。
// 使い方：ME=1 node web-play.mjs <URL> <git の作業場所>
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const url = process.argv[2] || 'https://preview.ghost-signals.pages.dev/';
const repo = process.argv[3] || process.cwd();
const ME = Number(process.env.ME || 1), GHOST = ME === 3;
const IDLE_MS = Number(process.env.IDLE_MIN || 90) * 60000; // 命令が来ないまま、この時間たったら終わる
// VOICE に自分の番号が入っている人は、友達と同じふつうの URL で開く（声は機械のにせのマイク）。ほかは試し用の ?novoice
const VOICE = String(process.env.VOICE || '').split(/[ ,]+/).filter(Boolean).map(Number).includes(ME);
const open = VOICE ? url : url + (url.includes('?') ? '&' : '?') + 'novoice';
const AUTO = !!process.env.AUTO; // 1手ずつの命令を待たず、escape/role-<人>.mjs を始めから終わりまで動かす
const origin = new URL(url).origin;
const known = [/^ERROR: Shader/];
const wait = ms => new Promise(r => setTimeout(r, ms));
const race = (pr, ms, what) => Promise.race([pr, wait(ms).then(() => { throw new Error(what + ' が ' + ms / 1000 + '秒で終わらない'); })]);
const sh = (c) => execSync(c, { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
const RUN = process.env.GITHUB_RUN_ID || 'local'; // 前の回の印（枝に残った room.txt など）を読まないため、置く印にこの回の番号を入れる
const fetchFile = (branch, file) => { try { sh(`git fetch -q --depth=1 origin ${branch}`); return sh(`git show FETCH_HEAD:${file}`); } catch (e) { return null; } };

// 結果の置き場（枝 play-out-<人>）を別の作業場所に用意する
const outDir = path.join(repo, '..', 'play-out');
execSync(`git worktree add --detach "${outDir}"`, { cwd: repo });
const osh = (c) => execSync(c, { cwd: outDir, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
osh('git checkout --orphan play-out-new && git rm -rf -q . || true');
fs.mkdirSync(path.join(outDir, 'out'), { recursive: true });
let pending = 0;
const put = (name, data) => { fs.writeFileSync(path.join(outDir, 'out', name), data); pending++; };
const push = (msg) => {
  if (!pending) return;
  try {
    osh('git add --sparse -A out'); osh(`git -c user.name=web-play -c user.email=web-play@users.noreply.github.com commit -q -m "${msg}"`);
    osh(`git push -q -f origin HEAD:refs/heads/play-out-${ME}`); pending = 0;
  } catch (e) { console.log('押せない ' + String(e.stderr || e.message).slice(0, 300)); }
};
put('start.txt', new Date().toISOString()); push('start');

const browser = await chromium.launch({
  channel: 'chrome',
  args: [...(VOICE ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] : []), '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio',
         '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});
const errs = [], cons = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 0.5 });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write', ...(VOICE ? ['microphone'] : [])], { origin });
// ゲームの読み込み役（Build/*.loader.js）の後ろに2行足す：作ったゲームを window.__ui に覚え、遊んだ記録のファイルをブラウザの保管場所へすぐ写す。
// 試しの機械の中だけの足し算で、ゲームの動きは変えない（ホストの「遊んだ記録」を読んで、答えと進み具合を知るため）
await ctx.route(/\/Build\/[^/]+\.loader\.js(\?.*)?$/, async (route) => {
  const r = await route.fetch(); const body = await r.text();
  const add = '\n;(function(){var o=createUnityInstance;createUnityInstance=function(c,cfg,p){cfg=cfg||{};cfg.autoSyncPersistentDataPath=true;return o(c,cfg,p).then(function(u){window.__ui=u;return u;});};})();\n';
  const h = { ...r.headers() }; delete h['content-length']; delete h['content-encoding'];
  await route.fulfill({ status: r.status(), body: body + add, headers: h });
});
await ctx.addInitScript(() => {
  window.__copied = ''; window.__paste = '';
  if (navigator.clipboard) {
    const w = navigator.clipboard.writeText ? navigator.clipboard.writeText.bind(navigator.clipboard) : null;
    navigator.clipboard.writeText = (t) => { window.__copied = String(t); return w ? w(t).catch(() => {}) : Promise.resolve(); };
    navigator.clipboard.readText = () => Promise.resolve(window.__paste);
  }
});
const page = await ctx.newPage();
page.on('console', m => {
  const t = m.text();
  if (m.type() === 'error' && !known.some(k => k.test(t))) errs.push(t.slice(0, 200));
  if (!/User-Agent is managed|without Content-Length/.test(t)) { cons.push(`[${m.type()}] ${t.slice(0, 300)}`); if (cons.length > 400) cons.shift(); }
});
// 断られた通信（429 など）は、どこへの通信かを残す（問いの後ろは残さない）
const bad = {};
page.on('response', r => { const st = r.status(); if (st < 400) return; try { const u = new URL(r.url()); const k = `${st} ${u.host}${u.pathname.replace(/[0-9a-f-]{16,}/gi, '…').slice(0, 80)}`; bad[k] = (bad[k] || 0) + 1; } catch (e) {} });
page.on('pageerror', e => errs.push(`ページの誤り: ${String(e.message || e).slice(0, 200)}`));
const P = [page];
const cdp = await ctx.newCDPSession(page);

let cur = 'setup', logs = [];
const log = (t) => { logs.push(String(t)); console.log(t); };
const press = async (x, y, ms = 80) => { await page.mouse.move(x, y); await page.mouse.down(); await wait(ms); await page.mouse.up(); };
// 写真（png を読んだ形）。clip は窓 1280x720 の位置、scale は細かさ（1=窓の点そのまま）
const grab = async (clip = { x: 0, y: 0, width: 1280, height: 720 }, scale = 0.5) => {
  const r = await race(cdp.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale } }), 45000, '写真');
  const png = PNG.sync.read(Buffer.from(r.data, 'base64')); png.clip = clip; png.k = png.width / clip.width; return png;
};
// 写真の中の (X,Y)（窓 1280x720 の位置）の色
const px = (png, X, Y) => { const o = (Math.round((Y - png.clip.y) * png.k) * png.width + Math.round((X - png.clip.x) * png.k)) * 4; return [png.data[o], png.data[o + 1], png.data[o + 2]]; };
const area = (png, x0, y0, x1, y1) => {
  let n = 0, bright = 0, gold = 0;
  for (let Y = y0; Y < y1; Y += 1 / png.k) for (let X = x0; X < x1; X += 1 / png.k) {
    const [r, g, b] = px(png, X, Y); n++;
    if (0.3 * r + 0.59 * g + 0.11 * b > 150) bright++; if (r > 150 && g > 110 && b < 120) gold++;
  }
  return { bright: bright / n, gold: gold / n };
};
// 待合の部屋の人の行 k（1〜5）に人がいるか（web-check3.mjs と同じ見方）
const rowFilled = (png, k) => area(png, 520, 270 + 40 * (k - 1), 800, 294 + 40 * (k - 1)).bright > 0.005;

const H = {
  wait, log, press, grab, px, area, P, ME, GHOST, rowFilled, fetchFile, RUN,
  // 複数のキーを同時に ms だけ押す： hold(['w','d'], 1500)
  hold: async (keys, ms) => { for (const k of keys) await page.keyboard.down(k); await wait(ms); for (const k of [...keys].reverse()) await page.keyboard.up(k); },
  // 決めた順に押す： walk('s2600 d900 w+a500 e1900')（w+a は同時）
  walk: async (plan) => {
    for (const s of plan.trim().split(/\s+/)) {
      const m = s.match(/^([a-zA-Z0-9+]+?)(\d+)$/); if (!m) { log('読めない手 ' + s); continue; }
      await H.hold(m[1].split('+').map(k => k.length === 1 ? k.toLowerCase() : k), Number(m[2])); await wait(100);
    }
  },
  move: (x, y) => page.mouse.move(x, y),
  // 写真（jpeg）を結果に置く。clip で一部だけ細かく
  shot: async (name = 'p', quality = 60, clip) => {
    try {
      const r = await race(cdp.send('Page.captureScreenshot', clip ? { format: 'jpeg', quality, clip: { ...clip, scale: 1 } } : { format: 'jpeg', quality }), 45000, '写真');
      put(`${cur}_${name}.jpg`, Buffer.from(r.data, 'base64'));
    } catch (e) { log(`写真を撮れない ${e.message}`); }
  },
  fps: () => page.evaluate(() => new Promise(r => { let n = 0; const s = performance.now(); (function g() { n++; performance.now() - s > 2000 ? r(n / 2) : requestAnimationFrame(g); })(); })),
  console: (n = 40, re) => cons.filter(t => !re || re.test(t)).slice(-n).join('\n'),
  errs: () => errs.splice(0).join('\n'),
  bad: () => Object.entries(bad).map(([k, n]) => `${k} ×${n}`).join('\n'),
  put: (name, data) => put(name, data), push: (msg) => push(msg),
  // ホストの「遊んだ記録」（館01.tsv）の中身。ゲームの中のファイル置き場から読み、だめならブラウザの保管場所から読む
  gameLog: () => race(page.evaluate(async () => {
    const out = { how: '', text: '' };
    try {
      const FS = window.__ui && window.__ui.Module && window.__ui.Module.FS;
      if (FS) {
        const walk = (d, depth) => { for (const n of FS.readdir(d)) { if (n === '.' || n === '..') continue; const p = d + '/' + n; let st; try { st = FS.stat(p); } catch (e) { continue; }
          if (FS.isDir(st.mode)) { if (depth < 4) { const t = walk(p, depth + 1); if (t) return t; } } else if (/館01\.tsv$/.test(p)) return p; } return null; };
        const f = walk('/idbfs', 0); if (f) { out.how = 'FS ' + f; out.text = FS.readFile(f, { encoding: 'utf8' }); return out; }
        out.how = 'FS（ファイル無し）';
      } else out.how = 'FS無し';
    } catch (e) { out.how = 'FS誤り ' + e.message; }
    try {
      const db = await new Promise((res, rej) => { const q = indexedDB.open('/idbfs'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
      const st = db.transaction('FILE_DATA', 'readonly').objectStore('FILE_DATA');
      const keys = await new Promise(r => { const q = st.getAllKeys(); q.onsuccess = () => r(q.result); });
      const k = keys.find(k => /館01\.tsv$/.test(k));
      if (k) { const v = await new Promise(r => { const q = st.get(k); q.onsuccess = () => r(q.result); }); out.how += ' / IDB ' + k; out.text = new TextDecoder().decode(v.contents); }
      else out.how += ' / IDB（ファイル無し） ' + keys.length + '件';
    } catch (e) { out.how += ' / IDB誤り ' + e.message; }
    return out;
  }), 30000, '記録を読む').catch(e => ({ how: e.message, text: '' })),
  flush: (t) => { if (t) log(t); put(`${cur}_途中.txt`, logs.join('\n')); push(`cmd ${cur} 途中`); },
};

// ---------- 館の図で自分の場所を読む・図を見ながら歩く ----------
const MAP = { x: 140, y: 60, width: 870, height: 600 }; // 館の図のあたり（寝室の東まで）
H.grabMap = () => grab(MAP, 0.5);
// 図が開いているか：右の「いまいる所」の印の上の端（ヒト=橙、ゴースト=白）
H.mapIsOpen = (png) => { const [r, g, b] = px(png, 817, 369); return (r > 180 && g < 170 && b < 140) || (r > 200 && g > 200 && b > 200); };
// 印を探さない所：右下の説明と、上の「出口」の赤い印
const skip = (X, Y) => (X > 780 && Y > 300) || (X > 518 && X < 572 && Y > 95 && Y < 140);
const ringOffs = (k) => { const c0 = 6 * k, a0 = 10 * k, a1 = 16 * k, r1 = 20 * k, r2 = 24 * k, R = Math.ceil(r2), C = [], I = [], O = [];
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const d = Math.hypot(dx, dy); if (d <= c0) C.push([dx, dy]); else if (d >= a0 && d <= a1) I.push([dx, dy]); else if (d >= r1 && d <= r2) O.push([dx, dy]); }
  return { C, I, O, R, top: Math.round(13 * k) }; };
H.findMe = (png, ghost = GHOST) => {
  const k = png.k, W = png.width, Hh = png.height, Y0 = Math.floor(10 * k), Y1 = Hh - 1;
  if (!ghost) { // ヒト：橙の丸
    let sx = 0, sy = 0, n = 0;
    for (let y = Y0; y < Y1; y++) for (let x = 0; x < W; x++) {
      if (skip(x / k + 140, y / k + 60)) continue;
      const o = (y * W + x) * 4, r = png.data[o], g = png.data[o + 1], b = png.data[o + 2];
      if (r > 190 && g > 70 && g < 150 && b < 120 && r - g > 70) { sx += x; sy += y; n++; }
    }
    return n > 6 ? { x: Math.round(sx / n / k + 140), y: Math.round(sy / n / k + 60) } : null;
  }
  // ゴースト：白い輪（中は暗い頭の形）。前に見つけた所のそば（H.hint）だけ探す
  const Z = ringOffs(k);
  const wh = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= Hh) return 0; const o = (y * W + x) * 4; return png.data[o] > 200 && png.data[o + 1] > 200 && png.data[o + 2] > 200 ? 1 : 0; };
  const hx = H.hint ? (H.hint.x - 140) * k : -1, hy = H.hint ? (H.hint.y - 60) * k : -1, hw = 160 * k;
  let best = -9, bx = 0, by = 0;
  for (let y = Y0 + Z.R; y < Y1 - Z.R; y++) for (let x = Z.R; x < W - Z.R; x++) {
    if (hx >= 0 && (Math.abs(x - hx) > hw || Math.abs(y - hy) > hw)) continue;
    if (skip(x / k + 140, y / k + 60)) continue;
    if (!wh(x, y - Z.top) || !wh(x, y + Z.top) || wh(x, y)) continue;
    let a = 0, b = 0, c = 0; for (const [dx, dy] of Z.I) a += wh(x + dx, y + dy); for (const [dx, dy] of Z.O) b += wh(x + dx, y + dy); for (const [dx, dy] of Z.C) c += wh(x + dx, y + dy);
    const sc = a / Z.I.length - b / Z.O.length - c / Z.C.length; if (sc > best) { best = sc; bx = x; by = y; }
  }
  const res = best > 0.3 ? { x: Math.round(bx / k + 140), y: Math.round(by / k + 60) } : null;
  if (!res && H.hint) { H.hint = null; return H.findMe(png, ghost); }
  H.hint = res; return res;
};
// 図を開ける・閉じる（右上のボタン）。開けたままでも歩ける
H.setMap = async (want) => {
  for (let t = 0; t < 3; t++) { if (H.mapIsOpen(await H.grabMap()) === want) return true; await press(1188, 60); await wait(1200); }
  return false;
};
// 自分の場所（図は開けたままにする）
H.where = async () => {
  for (let t = 0; t < 2; t++) {
    let png = await H.grabMap();
    if (!H.mapIsOpen(png)) { await H.setMap(true); png = await H.grabMap(); }
    const p = H.mapIsOpen(png) ? H.findMe(png) : null;
    if (p) return p;
    await wait(1500); // 札が一時かぶっている時がある
  }
  return null;
};
H.SPD = GHOST ? 22 : 17.5; // 図の上で1秒に進む点（機械の上で測った値）
// 図の点へ歩く。pts は経由点 [[x,y],…]。着いた所の記録を返す
H.goTo = async (pts, tol = 9) => {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const [tx, ty] = pts[i], last = i === pts.length - 1, tl = last ? tol : Math.max(tol, 14); // 通り道の点はゆるく
    let p = await H.where(), stuck = 0, flips = { x: 0, y: 0 }, prev = { x: 0, y: 0 };
    for (let t = 0; t < 12 && p; t++) {
      const dx = tx - p.x, dy = ty - p.y;
      // 1回の押しで行き過ぎて行ったり来たりする時（機械が遅い）は、2回折り返したら近い所で止める
      const okx = Math.abs(dx) <= tl || (flips.x >= 2 && Math.abs(dx) <= 2 * tl), oky = Math.abs(dy) <= tl || (flips.y >= 2 && Math.abs(dy) <= 2 * tl);
      if (okx && oky) break;
      const horiz = !okx && (oky || Math.abs(dx) >= Math.abs(dy));
      const key = horiz ? (dx > 0 ? 'd' : 'a') : (dy > 0 ? 's' : 'w'), d = horiz ? Math.abs(dx) : Math.abs(dy);
      const ax = horiz ? 'x' : 'y', sg = Math.sign(horiz ? dx : dy); if (prev[ax] && prev[ax] !== sg) flips[ax]++; prev[ax] = sg;
      if (stuck) await H.hold([horiz ? (dy >= 0 ? 's' : 'w') : (dx >= 0 ? 'd' : 'a')], 350);
      const ms = Math.max(120, Math.min(3000, d / H.SPD * 1000));
      await H.hold([key], ms);
      const q = await H.where();
      // 機械の重さで歩く速さが変わるので、いま動いた量から速さを見直す（行き過ぎを減らす）
      if (q && ms >= 300) { const mv = horiz ? Math.abs(q.x - p.x) : Math.abs(q.y - p.y); if (mv > 4) H.SPD = Math.max(6, Math.min(90, 0.5 * H.SPD + 0.5 * mv / ms * 1000)); }
      stuck = q && Math.abs(q.x - p.x) + Math.abs(q.y - p.y) < 2 ? stuck + 1 : 0;
      p = q; out.push(`${key}${Math.round(d)}→${p ? p.x + ',' + p.y : '?'}`);
    }
    out.push(`[${tx},${ty}]着${p ? p.x + ',' + p.y : '?'}`);
  }
  return out.join(' ');
};

// ---------- 待合から始めるまで ----------
const openPage = async () => {
  await page.goto(open, { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction(() => !!window.__yureiReady, null, { timeout: 300000, polling: 1000 });
};
const waitFile = async (branch, file, min) => { const t = Date.now(); while (Date.now() - t < min * 60000) { const s = fetchFile(branch, file); if (s != null && s.includes('run=' + RUN)) return s.replace(/\nrun=.*$/s, ''); await wait(5000); } return null; };
try {
  await openPage(); log(`${ME}番の最初の画面が出た`); await wait(4000);
  if (process.env.SOLO) { log('1人で開くだけ'); }
  else if (ME === 1) {
    // 部屋を作るのが遅い時があるので、写せるまで待って押し直す
    await press(243, 456); await wait(12000);
    let copied = '';
    for (let t = 0; t < 5 && !/コード[\s　]*[0-9A-Za-z]+/.test(copied || ''); t++) {
      if (t === 2) { await press(243, 456); await wait(15000); }
      await press(920, 141); await wait(1500);
      copied = await page.evaluate(() => window.__copied);
      if (!copied) { log(`部屋のコードを写せない（${t + 1}回目）`); await wait(6000); }
    }
    if (!/コード[\s　]*[0-9A-Za-z]+/.test(copied || '')) throw new Error('部屋のコードを写せなかった');
    put('room.txt', copied + '\nrun=' + RUN); push('room'); log('部屋を作った');
    // 3人そろうまで待つ（最大15分）
    const t0 = Date.now();
    for (;;) { const png = await grab(); if ([1, 2, 3].every(k => rowFilled(png, k))) break; if (Date.now() - t0 > 15 * 60000) throw new Error('3人そろわない'); await wait(5000); }
    log('3人そろった'); await wait(5000);
    await press(920, 356); await wait(1500);
    await press(730, 560); await wait(20000);
    log('始めた（3番がゴースト）'); put('started.txt', new Date().toISOString() + '\nrun=' + RUN); push('started');
  } else {
    const room = await waitFile('play-out-1', 'out/room.txt', 15); if (!room) throw new Error('部屋のコードが来ない');
    const LATE = !!process.env.LATE;
    if (ME === 3 && !LATE && await waitFile('play-out-2', 'out/joined.txt', 15) == null) throw new Error('2番が入らない');
    await page.evaluate((t) => { window.__paste = t; }, room);
    if (LATE) { await press(243, 582); await wait(2500); await press(356, 520); await wait(40000); log(`${ME}番が途中から入った（つもり）`); }
    for (let t = 0; t < 4 && !LATE; t++) {
      if (t === 0) { await press(243, 582); await wait(2500); }
      await press(356, 520); await wait(15000);
      const png = await grab();
      if (rowFilled(png, ME)) { log(`${ME}番が入った（${t + 1}回目）`); break; }
      log(`${ME}番が入れていない（${t + 1}回目）`); await H.shot(`入れない${t + 1}`);
    }
    put('joined.txt', new Date().toISOString() + '\nrun=' + RUN); push('joined');
    // 1番が始めるまで待つ
    if (!LATE) { if (await waitFile('play-out-1', 'out/started.txt', 20) == null) throw new Error('1番が始めない'); await wait(10000); log('始まった'); }
  }
} catch (e) { log('始めるまでで止まった: ' + e.message); }
await H.shot('始め');
put('setup.txt', logs.join('\n') + '\n\n誤り:\n' + H.errs());
push('setup');

// ---------- 全自動：escape/role-<人>.mjs を1回動かして終わる ----------
let n = 0, last = Date.now(), done = false;
if (AUTO) {
  cur = 'auto'; logs = [];
  let res;
  try {
    const fn = (await import('file://' + path.join(repo, '.github/scripts/escape', `role-${ME}.mjs`))).default;
    res = await race(fn(P, H), 140 * 60000, '全自動');
  } catch (e) { res = 'ERR ' + (e.stack || e.message); }
  await H.shot('おわり');
  put('auto.txt', `${typeof res === 'string' ? res : JSON.stringify(res ?? '')}\n\n${logs.join('\n')}\n\n断られた通信:\n${H.bad()}\n\n誤り:\n${H.errs()}`);
  push('auto'); done = true;
  if (String(res).startsWith('ERR') || /^負け|^止まった/.test(String(res))) process.exitCode = 1;
}

// ---------- 命令を1つずつ受ける ----------
while (!done && Date.now() - last < IDLE_MS) {
  const code = fetchFile('play-cmd', `cmd/${ME}/${n}.mjs`);
  if (code == null) { await wait(4000); continue; }
  cur = String(n); logs = []; last = Date.now();
  const f = path.join(repo, '..', `cmd_${n}.mjs`); fs.writeFileSync(f, code);
  let res;
  try {
    const fn = (await import('file://' + f)).default;
    res = await race(fn(P, H), 15 * 60000, '命令');
    if (res === 'quit') done = true;
  } catch (e) { res = 'ERR ' + (e.stack || e.message); }
  put(`${n}.txt`, `${typeof res === 'string' ? res : JSON.stringify(res ?? '')}\n\n${logs.join('\n')}\n\n誤り:\n${H.errs()}`);
  push(`cmd ${n}`);
  log(`命令 ${n} おわり`);
  n++;
}
await browser.close();
log(done ? '終わりの命令で閉じた' : '命令が来ないので閉じた');
