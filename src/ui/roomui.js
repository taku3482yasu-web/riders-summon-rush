// オンライン部屋の画面：部屋コード・参加者・ホストの設定・開始
export function createRoomUI(data, { onStart, onSettings, onLeave, onChar }) {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let current = null;

  $('room-start').onclick = () => onStart();
  $('room-leave').onclick = () => onLeave();
  $('room-char').onclick = () => onChar();

  function charText(p) {
    if (p.side === 'kaijin') return data.kaijinById[p.kaijinId]?.name ?? '怪人';
    const r = data.riderById[p.riderId];
    const fin = data.moveById[p.finisher]?.name;
    return r ? `${r.name}${fin ? `（${fin}）` : ''}` : 'ライダー';
  }

  function seg(id, options, value, set, enabled) {
    const box = $(id);
    box.innerHTML = '';
    for (const [v, label] of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.className = value === v ? 'on' : '';
      b.disabled = !enabled;
      b.onclick = () => set(v);
      box.appendChild(b);
    }
  }

  function render(room, myId) {
    current = room;
    const host = room.role === 'host';
    const s = room.settings ?? {};
    $('room-code').textContent = room.code;
    $('room-sub').textContent = host
      ? 'この部屋コードを友だちに伝えてね。そろったら「試合開始！」'
      : 'ホストが試合を始めるのを待っているぜ';
    $('room-members').innerHTML = room.members.map(m => `
      <div class="member${m.id === myId ? ' me' : ''}">
        <span>${m.host ? '👑 ' : ''}${esc(m.profile.name || (m.host ? 'ホスト' : 'プレイヤー'))}${m.id === myId ? ' <small>（あなた）</small>' : ''}</span>
        <small>${esc(charText(m.profile))}</small>
      </div>`).join('');
    const humans = room.members.length;
    const total = Math.max(s.players ?? 8, humans);
    seg('room-stage', [...data.stages.map(st => [st.id, st.name]), ['random', 'ランダム']], s.stageId ?? data.stages[0].id, v => onSettings({ stageId: v }), host);
    seg('room-players', [[4, '4人'], [8, '8人'], [12, '12人']], s.players, v => onSettings({ players: v }), host);
    seg('room-diff', [['easy', 'よわい'], ['normal', 'ふつう'], ['hard', 'つよい']], s.difficulty, v => onSettings({ difficulty: v }), host);
    seg('room-length', [[false, '標準'], [true, '短め']], !!s.short, v => onSettings({ short: v }), host);
    $('room-settings').textContent = `プレイヤー ${humans}人 ＋ NPC ${total - humans}人 ＝ ${total}人で対戦`;
    $('room-start').classList.toggle('hidden', !host);
  }

  return {
    render,
    show(v) { $('room').classList.toggle('hidden', !v); },
    get room() { return current; }
  };
}
