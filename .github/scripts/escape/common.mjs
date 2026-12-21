// 全自動の通し（web-play.mjs の AUTO）で3人が共通に使うもの。
// 答えと進み具合は、ホスト（1番）の「遊んだ記録」（館01.tsv）から読む。1番が枝 play-out-1 の out/log.tsv に置き、2番・3番はそれを読む。
// 画面の謎（色・印）を目で読む所は、すでに Claude Code が1手ずつ確かめた（道順.md）。ここで確かめるのは、Web版の本物で謎4つと大扉が最後まで動くこと。

// 記録の1行： 日時 回 始めから ろうそくの残り 霊力 手順 中身 正誤
export const parse = (text) => {
  const rows = String(text || '').split('\n').filter(l => l.includes('\t')).map(l => l.split('\t'));
  let i0 = -1; rows.forEach((r, i) => { if (r[5] === '始め') i0 = i; });
  const R = i0 >= 0 ? rows.slice(i0) : [];
  const st = { started: i0 >= 0, book: null, order: null, flags: null, dials: null, coffin: null, solved: new Set(), keys: 0, door: false, won: false, lost: false,
    lit: 0, lastCandle: null, plate: false, plateBy: 0, lastPull: null, lastPush: null, lastCoffin: null, allDown: false, out: 0, outIds: new Set(),
    downed: new Set(), pulls: 0, pushes: 0, candles: 0, coffins: 0, turns: 0, trunks: 0, n: R.length };
  for (const r of R) {
    const step = r[5] || '', what = r[6] || '', res = r[7] || ''; let m;
    if (step === '始め' && (m = what.match(/答え (.+?)・(\d)段目・左から(\d)冊目/))) st.book = { name: m[1], shelf: +m[2], slot: +m[3] };
    if (step === '本棚が閉じた' && (m = res.match(/答え (\d)段目の左から(\d)冊目（(.+?)）/))) st.book = { name: m[3], shelf: +m[1], slot: +m[2] };
    if (step === '館の始め') {
      if ((m = what.match(/灯す順 椅子(\d)→椅子(\d)→椅子(\d)→椅子(\d)/))) st.order = [+m[1], +m[2], +m[3], +m[4]];
      if ((m = what.match(/旗\[(.+?)\] つまみの始め\[(.+?)\]/))) { st.flags = m[1].split('・'); st.dials = m[2].split('・'); }
    }
    if (step === '謎4の始め' && (m = what.match(/鍵の棺 (\d)番目/))) st.coffin = +m[1];
    if ((m = step.match(/^謎(\d)が解けた$/))) { st.solved.add(+m[1]); const k = what.match(/鍵(\d)本目/); if (k) st.keys = +k[1]; }
    if (step === '謎1 ろうそく') {
      const c = +(what.match(/椅子(\d)/) || [0, 0])[1];
      st.candles++;
      if (res === '正しい') { st.lit = +(what.match(/（(\d)本目）/) || [0, 0])[1]; st.lastCandle = { chair: c, ok: true, n: st.lit }; }
      else { st.lit = 0; st.lastCandle = { chair: c, ok: false }; }
    }
    if (step === '謎2 つまみ' && (m = what.match(/いま\[(.+?)\]/))) st.dials = m[1].split('・');
    if (step === '謎2 踏み板') { st.plate = !/全員下りた|そろわなくなった/.test(what); if ((m = what.match(/(\d+)番が乗った/))) st.plateBy = +m[1]; }
    if (step === '謎2 つまみ') st.turns++;
    if (step === '謎2 トランク') st.trunks++;
    if (step === '捕まった' && (m = what.match(/^(\d+)番/))) st.downed.add(+m[1]);
    if (step === '復活' && (m = what.match(/^(\d+)番/))) st.downed.delete(+m[1]);
    if (step === '全員起きた') st.downed.clear();
    if (step === '扉' && /開いた|開けた/.test(what)) st.door = true;
    if (step === '外へ出た') { st.out++; st.outIds.add(+(what.match(/^(\d+)番/) || [0, 0])[1]); }
    if (step === '勝ち') st.won = true;
    if (step === '負け') st.lost = true;
    if (step === '本を抜く') { st.pulls++; }
    if (step === '本を抜く') { m = what.match(/(\d)段目の左から(\d)冊目/); st.lastPull = { shelf: m ? +m[1] : 0, slot: m ? +m[2] : 0, ok: res === '正解' }; }
    if (step === '押し出し') st.pushes++;
    if (step === '押し出し') st.lastPush = { shelf: +(what.match(/(\d)段目/) || [0, 0])[1], ok: res === '答えの段' };
    if (step === '謎4 棺を開けた') st.coffins++;
    if (step === '謎4 棺を開けた') st.lastCoffin = { no: +(what.match(/棺(\d)/) || [0, 0])[1], ok: res === '鍵' };
    if (step === '全員倒れた') st.allDown = true;
    if (step === '全員起きた') st.allDown = false;
  }
  return st;
};

// つまみの印は 丸→三角→四角→星→丸 の順に回る
export const MARKS = ['丸', '三角', '四角', '星'];
export const turnsFor = (dials, flags) => dials.map((d, i) => (MARKS.indexOf(flags[i]) - MARKS.indexOf(d) + 4) % 4);

// 記録を読む：1番は自分の画面から、ほかは 1番が置いた out/log.tsv から
export const makeState = (H) => async () => {
  if (H.ME === 1) { const g = await H.gameLog(); return parse(g.text); }
  const t = H.fetchFile('play-out-1', 'out/log.tsv');
  return parse(t && t.startsWith('run=' + H.RUN + '\n') ? t : ''); // 前の回の記録は読まない
};

// cond が真になるまで待つ（記録を読み直しながら）。返すのは最後の状態
export const until = async (H, state, cond, min, every = 10000) => {
  const t0 = Date.now(); let s = await state();
  while (!cond(s)) { if (Date.now() - t0 > min * 60000) return s; await H.wait(every); s = await state(); }
  return s;
};

// 館の図の点（窓 1280x720 の位置）。図の印は世界の x,z から 546.6+13.05x, 253.5-13.06z（ゲームの絵は窓の中で 0.94 倍）
export const MAPX = (x) => Math.round(546.6 + 13.05 * x);
export const MAPY = (z) => Math.round(253.5 - 13.06 * z);
export const R = {
  hub: [545, 205],
  toShelf: [[545, 330], [545, 420], [492, 407]],
  shelfToHub: [[545, 420], [545, 330], [545, 205]],
  toPlate: [[600, 205], [648, 205], [648, 140], [680, 125]],
  plateToHub: [[648, 140], [648, 205], [560, 205]],
  toTrunk: [[700, 205], [962, 205], [962, 140], [935, 150]],
  trunkToHub: [[962, 140], [962, 205], [700, 205], [560, 205]],
  toBasement: [[520, 250], [500, 340], [400, 340], [300, 400]],
  basementToHub: [[400, 340], [500, 340], [520, 250], [545, 220]],
  door: [[545, 220], [545, 160]],
  ghostShelf: [[545, 330], [545, 400], [506, 410]],
  ghostWall: [[545, 330], [506, 330], [470, 270], [395, 255]],
  ghostStorage: [[470, 260], [560, 205], [650, 170]],
  ghostBasement: [[560, 205], [500, 300], [400, 340], [300, 400]],
};
// 椅子N の真裏のろうそく（壁の中）。椅子の x は -14.4, -12.8, -11.2, -9.6
export const CANDLE_X = [-14.4, -12.8, -11.2, -9.6].map(MAPX);
// 地下の棺N（西から）。x は -27, -24, -21, -18、z は -7.5。ヒトは棺の南に立つ
export const COFFIN_X = [-27, -24, -21, -18].map(MAPX);
export const COFFIN_STAND_Y = MAPY(-7.5) + 22;

// 自分の進みを結果に書き足して、すぐ押す（途中で止まっても、どこまで行ったか分かる）
export const note = (H, t) => { H.log(`${new Date().toISOString().slice(11, 19)} ${t}`); H.flush(); };

// 記録が新しくなるまで待つ（key は数える物の名前。例 'pulls'）。新しくならなければ null
export const nextEvent = async (H, state, key, before, min = 1.5) => {
  if (H.ME !== 1) min = Math.max(min, 2); // 1番の記録が届くまで少しかかる
  const s = await until(H, state, x => x[key] > before, min, H.ME === 1 ? 3000 : 8000);
  return s[key] > before ? s : null;
};

// 人の出口まで：倒れていたら待つ。もう1人だけ倒れて自分が立っているなら、骸骨のいる地下へ行って一緒に倒れる（3人なら全員倒れても30秒で長椅子で起きる）
export const escape = async (H, state, myId, otherId) => {
  for (let t = 0; t < 14; t++) {
    let s = await state();
    if (s.won) return '勝ち';
    if (s.lost) return '負け';
    if (s.outIds.has(myId)) { await H.wait(20000); continue; }
    if (s.downed.has(myId)) { note(H, '倒れている。待つ'); await H.wait(30000); continue; }
    if (!s.door) { await H.wait(15000); continue; }
    if (otherId && s.downed.has(otherId) && !s.outIds.has(otherId)) {
      note(H, `${otherId}番だけ倒れている。地下へ行く`);
      await H.goTo([[545, 220], ...R.toBasement]); await H.wait(30000); continue;
    }
    // 地下や部屋の奥にいる時は、玄関を通ってから大扉へ（まっすぐだと壁に当たる）
    const p = await H.where();
    const via = !p ? [] : p.y > 300 && p.x < 520 ? R.basementToHub : p.x > 620 ? [[p.x, 205], [560, 205]] : p.y > 330 ? [[545, 330]] : [];
    const r = await H.goTo([...via, ...R.door], 7); note(H, '大扉へ ' + r);
    await H.setMap(false); await H.wait(1200);
    await H.hold(['e'], 600); await H.wait(2000);
    await H.hold(['w'], 4000); await H.wait(4000);
    s = await state();
    if (s.outIds.has(myId) || s.won) { note(H, '外へ出た'); continue; }
  }
  const s = await state(); return s.won ? '勝ち' : '止まった（出られない）';
};

// 本棚の本の白い印（丸・三角・四角・星）を写真から見つけて、段と左から何冊目かを決める（1段目=いちばん下）。
// png は H.grab({ x: 300, y: 30, width: 700, height: 640 }, 0.5)。返すのは { '段-冊': {x,y} }（窓 1280x720 の位置）
export const findBooks = (png) => {
  const W = png.width, Hh = png.height, k = png.k, seen = new Uint8Array(W * Hh), blobs = [];
  const white = (i) => png.data[i * 4] > 215 && png.data[i * 4 + 1] > 215 && png.data[i * 4 + 2] > 215;
  for (let i = 0; i < W * Hh; i++) {
    if (seen[i] || !white(i)) continue;
    const q = [i]; seen[i] = 1; let n = 0, x0 = W, x1 = 0, y0 = Hh, y1 = 0, sx = 0, sy = 0;
    while (q.length) { const j = q.pop(), x = j % W, y = (j - x) / W; n++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const d of [1, -1, W, -W]) { const t = j + d; if (t < 0 || t >= W * Hh || seen[t] || (d === 1 && x === W - 1) || (d === -1 && x === 0)) continue; if (white(t)) { seen[t] = 1; q.push(t); } } }
    const bw = (x1 - x0 + 1) / k, bh = (y1 - y0 + 1) / k, fill = n / ((x1 - x0 + 1) * (y1 - y0 + 1));
    if (bw >= 22 && bw <= 70 && bh >= 14 && bh <= 70 && fill > 0.3) blobs.push({ x: png.clip.x + sx / n / k, y: png.clip.y + sy / n / k, w: bw, h: bh });
  }
  // 行に分ける（上下 45 点以内を同じ段）。下の行から 1段目
  blobs.sort((a, b) => b.y - a.y);
  const rows = [];
  for (const b of blobs) { const r = rows.find(r => Math.abs(r.y - b.y) < 45); if (r) { r.items.push(b); r.y = r.items.reduce((s, t) => s + t.y, 0) / r.items.length; } else rows.push({ y: b.y, items: [b] }); }
  const good = rows.filter(r => r.items.length >= 2).sort((a, b) => b.y - a.y);
  const out = {};
  out.rows = good.map(r => r.items.length);
  // 列（左から1〜4冊目）の x：全部の段の印を x で分ける。どの冊目かは、いちばん近い列で決める（隠れた本があっても数えがずれない）
  const xs = good.flatMap(r => r.items.map(b => b.x)).sort((a, b) => a - b), cols = [];
  for (const x of xs) { const c = cols.find(c => Math.abs(c.x - x) < 50); if (c) { c.n++; c.x += (x - c.x) / c.n; } else cols.push({ x, n: 1 }); }
  out.cols = cols.sort((a, b) => a.x - b.x).map(c => Math.round(c.x));
  out.rowY = good.map(r => Math.round(r.y));
  good.forEach((r, i) => r.items.forEach(b => {
    let j = 0; out.cols.forEach((cx, q) => { if (Math.abs(cx - b.x) < Math.abs(out.cols[j] - b.x)) j = q; });
    out[`${i + 1}-${j + 1}`] = { x: Math.round(b.x), y: Math.round(b.y) };
  }));
  out.at = (shelf, slot) => out[`${shelf}-${slot}`] || (out.cols.length === 4 && out.rowY[shelf - 1] ? { x: out.cols[slot - 1], y: out.rowY[shelf - 1] } : null);
  return out;
};

// ゴーストの手の札（「ろうそくを灯す」など）を写真から探し、札の中の「壁の中のろうそくN」の N の所を白黒の並びにして返す（無ければ null）
// png は H.grab({ x: 40, y: 160, width: 900, height: 520 }, 1)。札の上の枠は長い白い横線（左上の鍵の札は写さない）
export const candleSig = (png) => {
  const W = png.width, k = png.k, br = (x, y, t) => { const o = (y * W + x) * 4; return png.data[o] > t && png.data[o + 1] > t && png.data[o + 2] > t; };
  let card = null;
  for (let y = 0; y < png.height && !card; y++) { let run = 0, st = 0; for (let x = 0; x < W; x++) { if (br(x, y, 150)) { if (!run) st = x; if (++run >= 280 * k) { card = { x: st, y }; break; } } else run = 0; } }
  if (!card) return null;
  const x0 = card.x + Math.round(128 * k), y0 = card.y + Math.round(82 * k), n = Math.round(24 * k), bits = [];
  if (x0 + n >= W || y0 + n >= png.height) return null;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) bits.push(br(x0 + x, y0 + y, 140) ? 1 : 0);
  const on = bits.reduce((a, b) => a + b, 0);
  return on < 8 ? null : { bits, at: { x: png.clip.x + card.x / k, y: png.clip.y + card.y / k } };
};
// 2つの並びの違い（0〜1）。少しの位置ずれは1点まで許す
export const sigDist = (a, b) => {
  const n = Math.round(Math.sqrt(a.length)); let best = 1;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    let d = 0, c = 0;
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) { c++; if (a[y * n + x] !== b[(y + dy) * n + x + dx]) d++; }
    best = Math.min(best, d / c);
  }
  return best;
};
