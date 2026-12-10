// 試合の「できごと」を知らせる仕組み（画面に関係しない。Three.js を使わない）
// W.emit(type, e) で知らせ、W.on(type, fn) で受け取る。チャレンジの判定・記録などが使う
//
// できごとの一覧（e の中身）
//  damage      { from, to, amount, hit }          ダメージを与えた（0 より大きいときだけ）
//  kill        { by, target, hit }                 キャラクター・敵・ボスを倒した（by：倒した人。いないこともある）
//  status      { from, to, status }                状態異常をかけた（freeze / stun / burn / slow / knockup / blind / healBlock / invert / weaken）
//  backstab    { from, to, hit }                   背後から攻撃を当てた
//  castHit     { from, cast, count }               1回の技で当たった相手が増えた（count：その技で当たった数）
//  transform   { f, form }   formChange { f, form }   detransform { f }
//  ultimate    { f, form }   perfect    { f }        evolve      { f, step }
//  finisher    { f, move }                         必殺技を使った
//  rescue      { f }         absorb     { f, what }  一般人を救助した・吸収した（what：npc / weapon / capsule / heal / support）
export function createEvents() {
  const listeners = new Map();
  return {
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
      return () => { const l = listeners.get(type); const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); };
    },
    emit(type, e) {
      const l = listeners.get(type);
      if (!l) return;
      for (const fn of [...l]) fn(e);
    }
  };
}
