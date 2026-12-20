// 2番（ヒト）：物置の踏み板に乗る（謎2）→ 鍵3本そろったら地下の棺を開ける（謎4）→ 大扉から外へ
import { makeState, until, nextEvent, note, escape, R, COFFIN_X, COFFIN_STAND_Y } from './common.mjs';

export default async (P, H) => {
  const state = makeState(H);
  let s = await until(H, state, x => x.started && x.coffin, 5, 8000);
  if (!s.started) return '止まった（1番の記録が来ない）';
  await H.press(884, 537); await H.wait(1500);

  // ---- 謎2 踏み板 ----
  note(H, '踏み板へ ' + await H.goTo([R.hub, ...R.toPlate], 9));
  await H.setMap(false);
  s = await until(H, state, x => x.plate, 0.6, 6000);
  // 乗れていなければ、少しずつ押して記録の「乗った」を待つ（12/20 は図の 684,130 で乗れた）
  for (const [k, ms] of [['d', 150], ['w', 150], ['a', 300], ['s', 300], ['d', 450], ['w', 300]]) {
    if (s.plate) break;
    await H.hold([k], ms); await H.wait(1500); note(H, `踏み板を探す ${k}${ms}`);
    s = await until(H, state, x => x.plate, 0.6, 6000);
  }
  if (!s.plate) { note(H, '踏み板へ寄り直す ' + await H.goTo([[684, 130]], 6)); await H.setMap(false); s = await until(H, state, x => x.plate, 0.6, 6000); }
  const me = s.plate ? s.plateBy : 2;
  note(H, s.plate ? `踏み板に乗った（${me}番）` : '踏み板に乗れない');
  // トランクが開くまで踏み板に居続ける。下りた記録が続いたら乗り直す
  const tw = Date.now(); let offN = 0;
  while (Date.now() - tw < 45 * 60000) {
    await H.wait(12000); s = await state();
    if (s.solved.has(2)) break;
    offN = s.plate ? 0 : offN + 1;
    if (offN >= 2) {
      note(H, '踏み板から下りている。乗り直す');
      for (const [k, ms] of [['w', 150], ['d', 150], ['s', 150], ['a', 300], ['w', 300]]) {
        await H.hold([k], ms); await H.wait(1500); s = await until(H, state, x => x.plate, 0.5, 6000); if (s.plate) break;
      }
      if (!s.plate) { note(H, '踏み板へ寄り直す ' + await H.goTo([[680, 125]], 5)); await H.setMap(false); }
      offN = 0;
    }
  }
  note(H, s.solved.has(2) ? 'トランクが開いた' : 'トランクが開かないまま先へ');

  // ---- 謎4 地下の棺（ほかの謎が解けてから。開けると骸骨が起きる） ----
  s = await until(H, state, x => x.solved.has(1) && x.solved.has(3), 45, 10000);
  note(H, `地下へ（鍵${s.keys}本） ` + await H.goTo([...R.plateToHub, ...R.toBasement]));
  let off = 0;
  for (let t = 0; t < 6 && !s.solved.has(4); t++) {
    const x = COFFIN_X[s.coffin - 1] + off;
    note(H, `棺${s.coffin}の前へ ` + await H.goTo([[x, COFFIN_STAND_Y + 25], [x, COFFIN_STAND_Y]], 5));
    await H.setMap(false); await H.wait(1500);
    if (t < 2) await H.shot('棺' + t, 55);
    const before = s.coffins;
    await H.hold(['e'], 10000); await H.wait(2500);
    const n = await nextEvent(H, state, 'coffins', before, 0.7);
    if (!n) { note(H, '棺が開かない。北へ寄る'); await H.hold(['w'], 300); s = await state(); continue; }
    s = n; note(H, `棺${n.lastCoffin.no}を開けた ${n.lastCoffin.ok ? '鍵' : '違う棺'}`);
    if (!n.lastCoffin.ok) off += (s.coffin - n.lastCoffin.no) * 39;
  }
  s = await state();
  note(H, s.solved.has(4) ? `謎4 解けた（鍵${s.keys}本）` : '謎4 解けない');

  // ---- 大扉 ----
  await H.goTo(R.basementToHub);
  const end = await escape(H, state, me, 1);
  return `${end}（${me}番）`;
};
