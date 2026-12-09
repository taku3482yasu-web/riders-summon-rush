// キーボードとマウスの入力
// ふつうはマウスを固定（ポインターロック）して遊ぶ。固定できない環境では、
// 右ボタンを押しながらマウスを動かすと視点が回る「予備モード」になる。
export function createInput(canvas) {
  const keys = new Set();
  const pressed = new Set(); // このフレームで押されたキー
  const state = { mouseDX: 0, mouseDY: 0, attack: false, attackHeld: false, wheel: 0, locked: false, fallback: false, active: false };

  const setActive = (v) => { state.active = v; state.onActiveChange?.(v); };

  addEventListener('keydown', (e) => {
    if (!keys.has(e.code)) pressed.add(e.code);
    keys.add(e.code);
    if (['Space', 'Tab'].includes(e.code) && state.active) e.preventDefault();
    if (e.code === 'Escape' && state.fallback && state.active) setActive(false);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); state.attackHeld = false; });

  addEventListener('mousemove', (e) => {
    const look = state.locked || (state.fallback && state.active && (e.buttons & 2));
    if (!look) return;
    state.mouseDX += e.movementX;
    state.mouseDY += e.movementY;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('mousedown', (e) => {
    if (state.active && e.button === 0) { state.attack = true; state.attackHeld = true; }
  });
  addEventListener('mouseup', (e) => { if (e.button === 0) state.attackHeld = false; });
  addEventListener('wheel', (e) => { if (state.active) state.wheel += Math.sign(e.deltaY); }, { passive: true });
  document.addEventListener('pointerlockchange', () => {
    state.locked = document.pointerLockElement === canvas;
    if (state.locked) { state.fallback = false; setActive(true); }
    else if (!state.fallback) setActive(false);
  });

  function start() {
    // マウスの固定を試し、だめなら予備モードで始める
    let settled = false;
    const useFallback = () => { if (settled) return; settled = true; state.fallback = true; setActive(true); };
    try {
      const r = canvas.requestPointerLock();
      if (r && typeof r.then === 'function') r.then(() => { settled = true; }).catch(useFallback);
    } catch (err) { useFallback(); }
    setTimeout(() => { if (!state.locked) useFallback(); else settled = true; }, 400);
  }

  return {
    state,
    down: (code) => keys.has(code),
    wasPressed: (code) => pressed.has(code),
    start,
    // 1フレームの最後に呼ぶ
    endFrame() { pressed.clear(); state.mouseDX = 0; state.mouseDY = 0; state.attack = false; state.wheel = 0; }
  };
}
