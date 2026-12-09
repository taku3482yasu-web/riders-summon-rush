// セーブデータ（キャラクリ・ライダーごとの設定・怪人の系統ごとの設定・オプション）
// 画面に関係しない計算だけ。形は設計書「データの形」に合わせる。キーは customize.saveKey
// セーブにはIDだけを入れる。データにないIDや変な値は初期値に直す
export const SAVE_VERSION = 1;

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const isColor = (c) => typeof c === 'string' && COLOR_RE.test(c);
const color = (c, def) => (isColor(c) ? c.toLowerCase() : def);
// 文字：制御文字と < > を除き、n 文字まで
export const cleanText = (s, n) => (typeof s === 'string' ? [...s.replace(/[\u0000-\u001f\u007f<>]/g, '')].slice(0, n).join('') : '');
const idIn = (list, id, def) => ((list ?? []).some(x => x.id === id) ? id : def);
const first = (list) => list?.[0]?.id;

// 解放条件（unlock）があるもの。4-11（ソロ限定モード）を作るまでは全部使える
export function isUnlocked(item, save) {
  if (!item?.unlock) return true;
  return true; // 4-11 で save.unlocks.includes(item.unlock) にする
}

// ── 生身 ──
export function defaultCharacter(data, i = 0) {
  const C = data.customize.character;
  return {
    name: '', body: 'normal', skin: C.skinColors[1] ?? C.skinColors[0], face: first(C.face), eyes: first(C.eyes), eyesColor: '#212121',
    hair: first(C.hair), hairColor: '#3e2723', top: first(C.top), topColor: C.palette[(6 + i * 3) % C.palette.length], bottom: first(C.bottom), bottomColor: '#212121',
    shoes: first(C.shoes), shoesColor: '#ffffff', accessory: first(C.accessory), accessoryColor: '#e53935'
  };
}
// rand：0〜1 を返す関数（試合中は試合の乱数、画面では Math.random）
export function randomCharacter(data, rand = Math.random, name = '') {
  const C = data.customize.character;
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const id = (list) => pick(list.filter(x => isUnlocked(x))).id;
  return {
    name, body: id(C.body), skin: pick(C.skinColors), face: id(C.face), eyes: id(C.eyes), eyesColor: pick(['#212121', '#4e342e', '#1565c0', '#2e7d32']),
    hair: id(C.hair), hairColor: pick(['#212121', '#3e2723', '#5d4037', '#8d6e63', '#fdd835', '#e53935', '#1e88e5', '#ffffff']),
    top: id(C.top), topColor: pick(C.palette), bottom: id(C.bottom), bottomColor: pick(C.palette),
    shoes: id(C.shoes), shoesColor: pick(C.palette), accessory: id(C.accessory), accessoryColor: pick(C.palette)
  };
}
export function cleanCharacter(c, data, i = 0) {
  const C = data.customize.character, d = defaultCharacter(data, i);
  if (!c || typeof c !== 'object') return d;
  return {
    name: cleanText(c.name, C.nameMax ?? 10), body: idIn(C.body, c.body, d.body), skin: color(c.skin, d.skin),
    face: idIn(C.face, c.face, d.face), eyes: idIn(C.eyes, c.eyes, d.eyes), eyesColor: color(c.eyesColor, d.eyesColor),
    hair: idIn(C.hair, c.hair, d.hair), hairColor: color(c.hairColor, d.hairColor),
    top: idIn(C.top, c.top, d.top), topColor: color(c.topColor, d.topColor),
    bottom: idIn(C.bottom, c.bottom, d.bottom), bottomColor: color(c.bottomColor, d.bottomColor),
    shoes: idIn(C.shoes, c.shoes, d.shoes), shoesColor: color(c.shoesColor, d.shoesColor),
    accessory: idIn(C.accessory, c.accessory, d.accessory), accessoryColor: color(c.accessoryColor, d.accessoryColor)
  };
}

// ── ライダー（ライダーごと）──
export function defaultRiderSettings(data, rider) {
  const R = data.customize.rider, base = rider.forms[0]?.look ?? {};
  return {
    accent: [color(base.accent, '#ffffff'), '#212121'], pose: first(R.poses), effect: first(R.effects), crest: first(R.crestStyles),
    standbySound: first(R.standbySounds), henshinSound: first(R.henshinSounds), henshinLine: '', finisherLine: '',
    skills: [...rider.defaultSkills], finisher: rider.defaultFinisher
  };
}
export function cleanRiderSettings(s, data, rider) {
  const R = data.customize.rider, d = defaultRiderSettings(data, rider);
  if (!s || typeof s !== 'object') return d;
  const acc = Array.isArray(s.accent) ? s.accent : [];
  const skills = Array.isArray(s.skills) && s.skills.length === 3 && new Set(s.skills).size === 3 && s.skills.every(id => rider.skills.includes(id)) ? [...s.skills] : d.skills;
  return {
    accent: [color(acc[0], d.accent[0]), color(acc[1], d.accent[1])],
    pose: idIn(R.poses, s.pose, d.pose), effect: idIn(R.effects, s.effect, d.effect), crest: idIn(R.crestStyles, s.crest, d.crest),
    standbySound: idIn(R.standbySounds, s.standbySound, d.standbySound), henshinSound: idIn(R.henshinSounds, s.henshinSound, d.henshinSound),
    henshinLine: cleanText(s.henshinLine, R.lineMax ?? 20), finisherLine: cleanText(s.finisherLine, R.lineMax ?? 20),
    skills, finisher: rider.finishers.includes(s.finisher) ? s.finisher : d.finisher
  };
}

// ── 怪人（系統ごと）──
export function defaultKaijinSettings(data, k) {
  const K = data.customize.kaijin;
  return {
    colors: [color(k.color, '#c62828'), color(k.accent, '#ffeb3b')], pattern: first(K.patterns), eyeColor: '#ffeb3b',
    evolveEffect: first(K.evolveEffects), henshinLine: '', finisherLine: '', finisher: k.defaultFinisher
  };
}
export function cleanKaijinSettings(s, data, k) {
  const K = data.customize.kaijin, d = defaultKaijinSettings(data, k);
  if (!s || typeof s !== 'object') return d;
  const cs = Array.isArray(s.colors) ? s.colors : [];
  const max = data.customize.rider?.lineMax ?? 20;
  return {
    colors: [color(cs[0], d.colors[0]), color(cs[1], d.colors[1])], pattern: idIn(K.patterns, s.pattern, d.pattern),
    eyeColor: color(s.eyeColor, d.eyeColor), evolveEffect: idIn(K.evolveEffects, s.evolveEffect, d.evolveEffect),
    henshinLine: cleanText(s.henshinLine, max), finisherLine: cleanText(s.finisherLine, max),
    finisher: k.finishers.some(f => f.base === s.finisher) ? s.finisher : d.finisher
  };
}

const DEFAULT_SETTINGS = { volume: { bgm: 0.5, se: 0.8, voice: 0.8 }, transformCamera: true, sensitivity: 1.0, invertY: false, quality: 'mid', damageNumbers: true, killFeed: true };

// 全体を直す。raw：読み込んだもの（壊れていてもよい）。legacy：前のロビーの保存（名前・技・模様を引きつぐ）
export function normalizeSave(raw, data, legacy = null) {
  let s = raw && typeof raw === 'object' ? raw : {};
  if ((s.version ?? 0) < SAVE_VERSION) s = migrate(s, data, legacy);
  const max = data.customize.character.maxSaved ?? 3;
  const chars = (Array.isArray(s.characters) ? s.characters : []).slice(0, max).map((c, i) => cleanCharacter(c, data, i));
  if (!chars.length) chars.push(defaultCharacter(data));
  const riderSettings = {}, kaijinSettings = {};
  for (const r of data.riders) if (s.riderSettings?.[r.id]) riderSettings[r.id] = cleanRiderSettings(s.riderSettings[r.id], data, r);
  for (const k of data.kaijin) if (s.kaijinSettings?.[k.id]) kaijinSettings[k.id] = cleanKaijinSettings(s.kaijinSettings[k.id], data, k);
  const st = s.settings && typeof s.settings === 'object' ? s.settings : {};
  const num = (v, d, lo, hi) => (typeof v === 'number' && v >= lo && v <= hi ? v : d);
  const vol = st.volume ?? {};
  return {
    version: SAVE_VERSION, characters: chars,
    current: Number.isInteger(s.current) && s.current >= 0 && s.current < chars.length ? s.current : 0,
    riderSettings, kaijinSettings,
    unlocks: Array.isArray(s.unlocks) ? s.unlocks.filter(x => typeof x === 'string').slice(0, 100) : [],
    titles: Array.isArray(s.titles) ? s.titles.filter(x => typeof x === 'string').slice(0, 100) : [],
    currentTitle: typeof s.currentTitle === 'string' ? s.currentTitle : null,
    settings: {
      volume: { bgm: num(vol.bgm, 0.5, 0, 1), se: num(vol.se, 0.8, 0, 1), voice: num(vol.voice, 0.8, 0, 1) },
      transformCamera: typeof st.transformCamera === 'boolean' ? st.transformCamera : DEFAULT_SETTINGS.transformCamera,
      sensitivity: num(st.sensitivity, 1, 0.2, 3), invertY: !!st.invertY,
      quality: ['low', 'mid', 'high'].includes(st.quality) ? st.quality : 'mid',
      damageNumbers: st.damageNumbers !== false, killFeed: st.killFeed !== false
    },
    records: {
      bossRushBest: typeof s.records?.bossRushBest === 'number' ? s.records.bossRushBest : null,
      survivalBestWave: num(s.records?.survivalBestWave, 0, 0, 9999),
      challengeStars: s.records?.challengeStars && typeof s.records.challengeStars === 'object' ? s.records.challengeStars : {}
    }
  };
}

// 古い形（version なし）から。前のロビーに保存していた名前・技・必殺技・模様を引きつぐ
function migrate(s, data, legacy) {
  const out = { ...s, version: SAVE_VERSION };
  if (!legacy) return out;
  if (!Array.isArray(out.characters) || !out.characters.length) out.characters = [{ ...defaultCharacter(data), name: legacy.name ?? '' }];
  const r = data.riderById[legacy.riderId];
  if (r && (legacy.skills || legacy.finisher)) out.riderSettings = { ...(out.riderSettings ?? {}), [r.id]: { ...defaultRiderSettings(data, r), skills: legacy.skills, finisher: legacy.finisher } };
  const k = data.kaijinById[legacy.kaijinId];
  if (k && (legacy.kaijinFinisher || legacy.kaijinPattern)) out.kaijinSettings = { ...(out.kaijinSettings ?? {}), [k.id]: { ...defaultKaijinSettings(data, k), finisher: legacy.kaijinFinisher, pattern: legacy.kaijinPattern } };
  return out;
}

export const currentCharacter = (save) => save.characters[save.current] ?? save.characters[0];
export const riderSettingsOf = (save, data, riderId) => save.riderSettings[riderId] ?? defaultRiderSettings(data, data.riderById[riderId] ?? data.riders[0]);
export const kaijinSettingsOf = (save, data, kaijinId) => save.kaijinSettings[kaijinId] ?? defaultKaijinSettings(data, data.kaijinById[kaijinId] ?? data.kaijin[0]);

// 試合で使う見た目と演出（オンラインでは部屋に入るときに送る）
export function lookOf(save, data, riderId, kaijinId) {
  return { character: currentCharacter(save), rider: riderSettingsOf(save, data, riderId), kaijin: kaijinSettingsOf(save, data, kaijinId) };
}
// 届いた見た目を直す（オンライン。文字は20文字まで、色は #rrggbb だけ）。null の部分（使わない側）は null のまま
export function cleanLook(look, data, riderId, kaijinId) {
  const r = data.riderById[riderId] ?? data.riders[0], k = data.kaijinById[kaijinId] ?? data.kaijin[0];
  return {
    character: cleanCharacter(look?.character, data),
    rider: look && look.rider === null ? null : cleanRiderSettings(look?.rider, data, r),
    kaijin: look && look.kaijin === null ? null : cleanKaijinSettings(look?.kaijin, data, k)
  };
}
// NPC の見た目（試合の乱数で）
export function randomLook(data, rand, riderId, kaijinId, name = '') {
  const r = data.riderById[riderId] ?? data.riders[0], k = data.kaijinById[kaijinId] ?? data.kaijin[0];
  const R = data.customize.rider, K = data.customize.kaijin, pal = data.customize.character.palette;
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const rs = defaultRiderSettings(data, r);
  rs.pose = pick(R.poses).id; rs.effect = pick(R.effects).id; rs.crest = pick(R.crestStyles).id;
  const ks = defaultKaijinSettings(data, k);
  ks.pattern = pick(K.patterns.filter(p => isUnlocked(p))).id; ks.evolveEffect = pick(K.evolveEffects).id;
  if (rand() < 0.3) rs.accent[1] = pick(pal);
  return { character: randomCharacter(data, rand, name), rider: rs, kaijin: ks };
}

// ── ブラウザの保存場所（localStorage）との読み書き ──
export function loadSave(storage, data, legacyKey = 'rsr-lobby-v2') {
  const key = data.customize.saveKey;
  let raw = null, legacy = null;
  try { raw = JSON.parse(storage.getItem(key) || 'null'); } catch { raw = null; }
  if (!raw) { try { legacy = JSON.parse(storage.getItem(legacyKey) || 'null'); } catch { legacy = null; } }
  return normalizeSave(raw, data, legacy);
}
export function writeSave(storage, data, save) {
  try { storage.setItem(data.customize.saveKey, JSON.stringify(save)); return true; } catch { return false; }
}
