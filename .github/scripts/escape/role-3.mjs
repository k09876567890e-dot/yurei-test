// 3番（ゴースト）：書斎の手形の段を押し出して知らせる → 食堂の壁の中のろうそくを順に灯す（謎1）→ 物置の明かり → 地下で待つ
import { makeState, until, nextEvent, note, R, CANDLE_X, candleSig, sigDist } from './common.mjs';

export default async (P, H) => {
  const state = makeState(H);
  let s = await until(H, state, x => x.started && x.order, 5, 8000);
  if (!s.started) return '止まった（1番の記録が来ない）';
  await H.hold(['e'], 300); await H.wait(1500);

  // ---- 書斎：手形の白い光の段を押し出す（知らせるだけ。解くのはヒト） ----
  note(H, '本棚へ ' + await H.goTo(R.ghostShelf, 10));
  await H.setMap(false); await H.move(300, 300); await H.wait(1500);
  const png = await H.grab({ x: 480, y: 240, width: 300, height: 180 }, 0.5);
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) { const o = (y * png.width + x) * 4; if (png.data[o] > 235 && png.data[o + 1] > 235 && png.data[o + 2] > 235) { sx += x; sy += y; n++; } }
  let aim = n > 10 ? { x: Math.round(480 + sx / n / png.k), y: Math.round(240 + sy / n / png.k) } : { x: 535, y: 305 };
  for (let t = 0; t < 3; t++) {
    s = await state(); const before = s.pushes;
    await H.move(aim.x, aim.y); await H.wait(1500);
    if (t === 0) await H.shot('手形', 55);
    await H.press(aim.x, aim.y, 150); await H.wait(3000);
    const r = await nextEvent(H, state, 'pushes', before, 1);
    if (!r) { note(H, `押し出せない（${aim.x},${aim.y}）`); break; }
    note(H, `押し出した（${aim.x},${aim.y}）→ ${r.lastPush.shelf}段目 ${r.lastPush.ok ? '答えの段' : '違う段'}（答え ${r.book.shelf}段目）`);
    if (r.lastPush.ok) break;
    aim = { x: aim.x, y: aim.y - (r.book.shelf - r.lastPush.shelf) * 25 };
  }

  // ---- 謎1 食堂の壁の中のろうそく ----
  // 狙っているろうそくは、手の札の「壁の中のろうそくN」で見る。N の形は、灯した後の記録（どの椅子の裏が灯ったか）で覚える
  note(H, '壁の中へ ' + await H.goTo(R.ghostWall, 10));
  const off = [0, 0, 0, 14], tpl = {}; let miss = 0;
  const readAim = async () => {
    const sig = candleSig(await H.grab({ x: 40, y: 160, width: 900, height: 520 }, 1));
    if (!sig) return { sig: null, k: 0, d: 1 };
    let k = 0, d = 1; for (const [c, t] of Object.entries(tpl)) { const e = sigDist(sig.bits, t); if (e < d) { d = e; k = +c; } }
    const n = Object.keys(tpl).length;
    return { sig, k: n === 4 || d <= (n >= 3 ? 0.03 : 0.015) ? k : 0, d }; // 4つとも覚えたら、いちばん近い形で決める。覚えた数が少ない間は、よく似ている時だけ同じと見る
  };
  for (let t = 0; t < 24; t++) {
    s = await state(); if (s.solved.has(1)) break;
    const c = s.order[s.lit];
    const x = CANDLE_X[c - 1] + off[c - 1];
    let r0 = await H.goTo([[x, 255]], 4);
    await H.setMap(false); await H.wait(1500);
    // 札で狙いを確かめ、違うろうそくなら左右へ少しずつ動く（左=番号が小さい）
    let aim = await readAim();
    for (let j = 0; j < 8 && !(aim.k === c || (aim.sig && !aim.k && Object.keys(tpl).length < 4)); j++) {
      // 札が無い時は図の上で狙いの x へ寄せる。違うろうそくなら左右へ少し動く（左=番号が小さい）
      let key;
      if (aim.k) key = c > aim.k ? 'd' : 'a';
      else { const p = await H.where(); await H.setMap(false); key = p && p.x > x ? 'a' : 'd'; }
      await H.hold([key], 120); await H.wait(2000); aim = await readAim();
    }
    if (!(aim.k === c || (aim.sig && !aim.k))) {
      // 4つとも覚えていない間は、札があれば押して形を覚える（間違えても4本消えるだけ）
      if (!(aim.sig && Object.keys(tpl).length < 4)) { note(H, `椅子${c}に狙いが合わない（札 ${aim.sig ? aim.k : 'なし'}）。歩き直す`); continue; }
    }
    if (t < 2) await H.shot('ろうそく' + t, 55);
    const before = s.candles;
    note(H, `椅子${c}を狙って押す（図 ${x}、札 ${aim.sig ? (aim.k || '?') : 'なし'} ${aim.d.toFixed(2)}） ${r0}`);
    await H.press(300, 300, 150); await H.wait(3000);
    const r = await nextEvent(H, state, 'candles', before, 1);
    if (!r) { miss++; note(H, '灯らない'); await H.wait(miss > 2 ? 30000 : 5000); continue; } // 霊力が足りない時は戻るのを待つ
    const lit = r.lastCandle.chair;
    if (aim.sig) tpl[lit] = aim.sig.bits; // この札の形は椅子 lit のろうそく（新しく見た形で覚え直す）
    note(H, `椅子${lit}の裏を灯した ${r.lastCandle.ok ? '正しい' : '違う'}（ねらい 椅子${c}、覚えた札 ${Object.keys(tpl).join(',')}）`);
    if (!r.lastCandle.ok && !aim.k) off[c - 1] += (c - lit) * 21;
  }
  s = await state();
  note(H, s.solved.has(1) ? `謎1 解けた（鍵${s.keys}本）` : '謎1 解けない');

  // ---- 物置の明かり（旗を読めるように。知らせるだけ） ----
  note(H, '物置へ ' + await H.goTo(R.ghostStorage, 10));
  await H.setMap(false); await H.move(690, 200); await H.wait(1500); await H.press(690, 200, 150); await H.wait(3000);

  // ---- 地下で待つ ----
  s = await until(H, state, x => x.solved.has(2), 40, 15000);
  note(H, '地下へ ' + await H.goTo(R.ghostBasement, 10));
  s = await until(H, state, x => x.won || x.lost, 90, 20000);
  return s.won ? '勝ち' : s.lost ? '負け' : '止まった（終わらない）';
};
