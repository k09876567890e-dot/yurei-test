// 1番（ホスト・ヒト）：記録を2番・3番に配る。書斎の本（謎3）→ 寝室のトランク（謎2）→ 大扉から外へ
import { makeState, until, nextEvent, turnsFor, note, escape, findBooks, R } from './common.mjs';

export default async (P, H) => {
  const state = makeState(H);
  // 記録を15秒ごとに枝 play-out-1 の out/log.tsv に置く
  let stop = false;
  (async () => { while (!stop) { try { const g = await H.gameLog(); if (g.text) { H.put('log.tsv', 'run=' + H.RUN + '\n' + g.text); H.push('log'); } } catch (e) { } await H.wait(12000); } })();
  try {
    let s = await until(H, state, x => x.started && x.book && x.order, 3);
    if (!s.started) return '止まった（記録が読めない）';
    note(H, `答え 本${s.book.shelf}段目${s.book.slot}冊目 ろうそく${s.order.join('→')} 旗${s.flags} つまみ${s.dials} 棺${s.coffin}`);
    await H.press(884, 537); await H.wait(1500);

    // ---- 謎3 書斎の本 ----
    note(H, '本棚へ ' + await H.goTo([R.hub, ...R.toShelf], 4));
    await H.setMap(false); await H.wait(1500);
    // 本棚の前で寄った画面（本が大きく4段見える）になってから、写真で本の白い印を見つけて押す。1段目=いちばん下
    const look = async () => {
      for (let t = 0; t < 6; t++) {
        await H.move(1150, 660); await H.wait(2500);
        const bk = findBooks(await H.grab({ x: 300, y: 30, width: 700, height: 640 }, 0.5));
        if (bk.rows.length === 4) return bk;
        note(H, `本棚が寄った画面にならない（段 ${bk.rows.join(',') || 'なし'}）。寄り直す`);
        if (t % 2 === 0) { await H.goTo([[492, 407]], 3); await H.setMap(false); } else await H.hold([['w', 'a', 'd', 's'][(t >> 1) % 4]], 150);
        await H.wait(4000);
      }
      return null;
    };
    let miss = 0;
    for (let t = 0; t < 8; t++) {
      s = await state(); if (s.solved.has(3)) break;
      const want = s.book, bk = await look();
      const m = bk && bk.at(want.shelf, want.slot);
      if (!m) { note(H, '本の場所が分からない'); miss++; continue; }
      await H.move(300, 300); await H.wait(800); await H.move(m.x, m.y); await H.wait(1500);
      if (t < 3) await H.shot('本' + t, 55);
      const before = s.pulls;
      await H.hold(['e'], miss ? 20000 : 14000); await H.wait(2500);
      const n = await nextEvent(H, state, 'pulls', before, 1);
      if (!n) { // 手が届かない所に立っている（12/20 は 498,420 で左の列と上の段に届かなかった）
        note(H, `本が抜けない（${m.x},${m.y}）。本棚へ寄り直す ` + await H.goTo([[492, 407]], 3)); miss++; await H.setMap(false); await H.wait(3000); continue;
      }
      const p = n.lastPull;
      note(H, `本を抜いた（${m.x},${m.y}）→ ${p.shelf}段目${p.slot}冊目 ${p.ok ? '正解' : '違う'}（答え ${want.shelf}段目${want.slot}冊目）`);
      if (p.ok) break;
      await H.wait(30000); // 違う本で本棚が10秒閉じる（機械ではゲームの時間が遅い）
    }
    s = await state();
    note(H, s.solved.has(3) ? `謎3 解けた（鍵${s.keys}本）` : '謎3 解けないまま先へ');

    // ---- 謎2 寝室のトランク ----
    note(H, 'トランクへ ' + await H.goTo([...R.shelfToHub, ...R.toTrunk], 6));
    await H.setMap(false); await H.wait(2000); await H.shot('トランク', 55);
    s = await until(H, state, x => x.plate || x.solved.has(2), 40, 5000);
    note(H, s.plate ? `踏み板に${s.plateBy}番が乗った` : '踏み板に誰も乗らない');
    for (let t = 0; t < 5 && !s.solved.has(2); t++) {
      const turns = turnsFor(s.dials, s.flags);
      if (turns.some(x => x)) {
        const before = s.turns;
        for (let i = 0; i < 4; i++) for (let k = 0; k < turns[i]; k++) { await H.hold([String(i + 1)], 600); await H.wait(2000); }
        await H.wait(3000); s = await state();
        if (s.turns === before) { note(H, 'つまみが回らない。トランクへ寄り直す'); await H.goTo([[935, 150]], 4); await H.setMap(false); await H.hold(['w'], 250); await H.wait(2000); continue; }
        note(H, `つまみ いま[${s.dials}] 旗[${s.flags}]`);
        if (turnsFor(s.dials, s.flags).some(x => x)) continue;
      }
      const before = s.trunks;
      await H.hold(['e'], 900 + t * 600); await H.wait(3000);
      s = (await nextEvent(H, state, 'trunks', before, 0.7)) || await state();
      note(H, s.solved.has(2) ? `謎2 解けた（鍵${s.keys}本）` : 'トランクが開かない');
    }

    // ---- 待つ → 大扉 ----
    note(H, '玄関へ ' + await H.goTo(R.trunkToHub));
    s = await until(H, state, x => x.door || x.lost, 60, 10000);
    note(H, s.door ? '大扉が開いた' : '大扉が開かない');
    const other = s.plateBy && s.plateBy !== 1 ? s.plateBy : 2;
    const end = await escape(H, state, 1, other);
    await H.shot('おわり前', 60);
    s = await state();
    return `${end}　鍵${s.keys}本・解けた謎[${[...s.solved].sort()}]・外へ出た${s.out}人`;
  } finally { stop = true; try { const g = await H.gameLog(); H.put('log.tsv', 'run=' + H.RUN + '\n' + g.text); H.push('log'); } catch (e) { } }
};
