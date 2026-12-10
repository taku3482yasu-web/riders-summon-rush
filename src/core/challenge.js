// チャレンジ（challenges.json）の判定。画面に関係しない計算だけ（Three.js を使わない）
// 試合の「できごと」は src/game/solo.js が、判定に使う形（fact）に直してから渡す
//
// fact の形
//  kill      { target: { kind, id, mode }, finisher, kick, source, airborne, distance, stunned, sealed }
//            target.kind：mob / fighter / boss / gate / dummy / box、id：敵のID（gaton など）、mode：キャラクターの今の形（rider / kaijin / human）
//  damage    { amount, target }   status { status }   castHit { count, cast }
//  backstab / rescue / absorb / transform / formChange / detransform / perfect   （中身なし）
//  evolve    { step }   area { id }（いるエリアが変わった）

export const GOAL_TYPES = ['kill', 'evolve', 'perfect', 'destroy', 'rescue', 'damage', 'status', 'backstab', 'multiHit', 'route', 'absorb'];
export const REQUIRE_KEYS = ['formChanges', 'finisher', 'source', 'noTransform', 'noDetransform', 'airborne', 'minDistance', 'targetStunned', 'targetSealed', 'vehicleOnly'];
export const STAR_TYPES = ['clear', 'time', 'damage'];
// 倒した数に「どの倒し方なら数えるか」の条件
const KILL_FILTERS = ['finisher', 'source', 'airborne', 'minDistance', 'targetStunned', 'targetSealed'];

// 目標の相手か。enemy：敵（ゲートン・ゲートナイト・ボス・ほかのキャラクター）、kaijin：怪人のキャラクター
export function targetMatches(want, t) {
  if (!t) return false;
  if (!want || want === 'any') return t.kind !== 'box';
  if (want === 'enemy') return t.kind === 'mob' || t.kind === 'boss' || t.kind === 'fighter';
  if (want === 'kaijin') return t.kind === 'fighter' && t.mode === 'kaijin';
  if (want === 'rider') return t.kind === 'fighter' && t.mode !== 'kaijin';
  if (want === 'boss') return t.kind === 'boss';
  if (want === 'gate') return t.kind === 'gate';
  if (want === 'dummy') return t.kind === 'dummy';
  return t.id === want;
}

// 倒し方の条件を満たしているか
export function killCounts(req, k) {
  if (!req) return true;
  if (req.finisher && !(k.finisher && (req.finisher === 'kick' ? k.kick : req.finisher === 'any' || k.move === req.finisher))) return false;
  if (req.source && k.source !== req.source) return false;
  if (req.airborne && !k.airborne) return false;
  if (req.minDistance && !(k.distance >= req.minDistance)) return false;
  if (req.targetStunned && !k.stunned) return false;
  if (req.targetSealed && !k.sealed) return false;
  return true;
}

// 判定する人を作る。ch：challenges.json の1つ
export function createChallengeJudge(ch) {
  const goal = ch.goal ?? {};
  const req = goal.require ?? {};
  const s = {
    count: 0, damage: 0, step: 0, formChanges: 0, route: 0, perfect: false,
    cleared: false, failed: null, done: false, time: 0, clearTime: null
  };
  const need = () => goal.count ?? 1;

  function goalMet() {
    switch (goal.type) {
      case 'kill': case 'destroy': case 'rescue': case 'status': case 'backstab': case 'multiHit': case 'absorb':
        return s.count >= need();
      case 'evolve': return s.step >= (goal.step ?? 3);
      case 'perfect': return s.perfect;
      case 'damage': return s.damage >= (goal.amount ?? 0);
      case 'route': return s.route >= (goal.checkpoints?.length ?? 0);
      default: return false;
    }
  }
  const requireMet = () => !req.formChanges || s.formChanges >= req.formChanges;
  const fail = (why) => { if (!s.done) { s.failed = why; s.done = true; } };
  // ダメージのお題は時間いっぱいまで続ける（星がダメージの量で決まるので）。星を全部とったら終わる
  const damageMax = () => Math.max(goal.amount ?? 0, ...(ch.stars ?? []).filter(x => x.type === 'damage').map(x => x.over));

  function check() {
    if (s.done) return;
    if (goal.type === 'damage') {
      if (s.damage >= damageMax()) { s.cleared = true; s.clearTime = s.time; s.done = true; }
      return;
    }
    if (goalMet() && requireMet()) { s.cleared = true; s.clearTime = s.time; s.done = true; }
  }

  // できごと（fact）を1つ受け取る
  function event(type, e = {}) {
    if (s.done) return;
    switch (type) {
      case 'kill':
        if (goal.type === 'kill' && targetMatches(goal.target, e.target) && killCounts(req, e)) s.count++;
        if (goal.type === 'destroy' && targetMatches(goal.target ?? 'gate', e.target)) s.count++;
        break;
      case 'damage':
        if (goal.type === 'damage' && targetMatches(goal.target, e.target)) s.damage += e.amount;
        break;
      case 'status': if (goal.type === 'status' && e.status === goal.status) s.count++; break;
      case 'backstab': if (goal.type === 'backstab') s.count++; break;
      case 'rescue': if (goal.type === 'rescue') s.count++; break;
      case 'absorb': if (goal.type === 'absorb') s.count++; break;
      case 'castHit':
        // 1回の技で goal.targets 体に当たったら1回（同じ技を2回は数えない）
        if (goal.type === 'multiHit' && e.count >= (goal.targets ?? 3) && e.cast && !e.cast.counted) { e.cast.counted = true; s.count++; }
        break;
      case 'evolve': s.step = Math.max(s.step, e.step ?? 0); break;
      case 'perfect': s.perfect = true; s.step = Math.max(s.step, 4); break;
      case 'formChange': s.formChanges++; break;
      case 'transform': if (req.noTransform) fail('変身してしまった'); break;
      case 'detransform': if (req.noDetransform) fail('変身が解けてしまった'); break;
      case 'area': {
        const cps = goal.checkpoints ?? [];
        if (goal.type === 'route' && cps[s.route] === e.id) s.route++;
        break;
      }
    }
    check();
  }

  // 時間を進める（お題が始まってからの秒数）
  function tick(time) {
    if (s.done) return;
    s.time = time;
    if (ch.timeLimit && time >= ch.timeLimit) {
      if (goal.type === 'damage' && goalMet()) { s.cleared = true; s.clearTime = ch.timeLimit; s.done = true; }
      else fail('時間切れ');
    }
  }

  // 星の数（クリアしていなければ0）
  function stars() {
    if (!s.cleared) return 0;
    let n = 0;
    for (const st of ch.stars ?? []) {
      if (st.type === 'clear') n++;
      else if (st.type === 'time' && s.clearTime !== null && s.clearTime <= st.under) n++;
      else if (st.type === 'damage' && s.damage >= st.over) n++;
    }
    return n;
  }

  return { state: s, event, tick, stars, fail: (why) => fail(why), goalMet, requireMet };
}

// 星の条件の文（画面用）
export function starText(st) {
  if (st.type === 'clear') return 'クリア';
  if (st.type === 'time') return `${st.under}秒以内`;
  if (st.type === 'damage') return `${st.over}ダメージ以上`;
  return '?';
}

// 今の進みぐあいの文（HUD 用）。names：ID → 名前（敵・エリア）
export function progressText(ch, s, names = {}) {
  const g = ch.goal ?? {}, req = g.require ?? {};
  const label = { enemy: '敵', kaijin: '怪人', gate: 'ゲート', dummy: 'ダミー', boss: 'ボス' };
  const what = label[g.target] ?? names[g.target] ?? g.target ?? '';
  let t;
  switch (g.type) {
    case 'kill': t = `撃破（${what}） ${s.count} / ${g.count}`; break;
    case 'destroy': t = `破壊（${what || 'ゲート'}） ${s.count} / ${g.count}`; break;
    case 'rescue': t = `救助 ${s.count} / ${g.count}`; break;
    case 'absorb': t = `吸収 ${s.count} / ${g.count}`; break;
    case 'status': t = `${g.status === 'freeze' ? '凍らせた' : g.status} ${s.count} / ${g.count}`; break;
    case 'backstab': t = `背後から ${s.count} / ${g.count}`; break;
    case 'multiHit': t = `${g.targets}体以上に当てた ${s.count} / ${g.count}`; break;
    case 'evolve': t = `進化 ${Math.max(1, s.step)} / ${g.step}段階`; break;
    case 'perfect': t = s.perfect ? '完全体になった！' : '完全体になれ'; break;
    case 'damage': t = `ダメージ ${Math.floor(s.damage)} / ${g.amount}`; break;
    case 'route': {
      const cps = g.checkpoints ?? [];
      t = s.route >= cps.length ? 'ゴール！' : `次：${names[cps[s.route]] ?? cps[s.route]}（${s.route} / ${cps.length}）`;
      break;
    }
    default: t = '';
  }
  if (req.formChanges) t += `　フォームチェンジ ${Math.min(s.formChanges, req.formChanges)} / ${req.formChanges}`;
  return t;
}

// 追加条件の文（画面用）
export function requireText(req = {}) {
  const out = [];
  if (req.formChanges) out.push(`フォームチェンジ${req.formChanges}回`);
  if (req.finisher === 'kick') out.push('キックの必殺技で倒す');
  else if (req.finisher) out.push('必殺技で倒す');
  if (req.source === 'explosive_drum') out.push('爆発ドラム缶で倒す');
  else if (req.source === 'turret') out.push('タレットで倒す');
  else if (req.source) out.push(`${req.source}で倒す`);
  if (req.noTransform) out.push('変身しない');
  if (req.noDetransform) out.push('変身が解けない');
  if (req.airborne) out.push('空中で倒す');
  if (req.minDistance) out.push(`${req.minDistance}m以上離れて倒す`);
  if (req.targetStunned) out.push('止めている相手を倒す');
  if (req.targetSealed) out.push('封印装置で弱らせた相手を倒す');
  if (req.vehicleOnly) out.push('乗り物で（乗り物ができるまでは走ってよい）');
  return out;
}
