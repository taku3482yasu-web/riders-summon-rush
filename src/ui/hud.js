// 画面の表示（HP・ゲージ・ミニマップ・お知らせ・ダメージの数字）
import * as THREE from 'three';

export function createHud(stage) {
  const $ = (id) => document.getElementById(id);
  const hpFill = $('hp-fill'), hpText = $('hp-text'), gaugeFill = $('gauge-fill');
  const status = $('status-text'), noticeEl = $('hud-notice'), formName = $('form-name');
  const layer = $('damage-layer');
  const map = $('minimap'), ctx = map.getContext('2d');
  let noticeTimer = 0;

  // ミニマップの背景（エリアと建物）は最初に1回だけ描く
  const bg = document.createElement('canvas');
  bg.width = map.width; bg.height = map.height;
  const sx = map.width / (stage.halfW * 2), sz = map.height / (stage.halfD * 2);
  const toMap = (x, z) => [(x + stage.halfW) * sx, (z + stage.halfD) * sz];
  {
    const b = bg.getContext('2d');
    b.fillStyle = '#3a4150'; b.fillRect(0, 0, bg.width, bg.height);
    b.font = '9px sans-serif'; b.textAlign = 'center';
    for (const a of stage.areaRects) {
      const [x0, z0] = toMap(a.x0 + 6, a.z0 + 6), [x1, z1] = toMap(a.x1 - 6, a.z1 - 6);
      b.fillStyle = 'rgba(255,255,255,0.08)'; b.fillRect(x0, z0, x1 - x0, z1 - z0);
    }
    b.fillStyle = 'rgba(200,210,230,0.55)';
    for (const f of stage.footprints) {
      const [x0, z0] = toMap(f.minX, f.minZ), [x1, z1] = toMap(f.maxX, f.maxZ);
      b.fillRect(x0, z0, Math.max(1, x1 - x0), Math.max(1, z1 - z0));
    }
    b.fillStyle = '#d04dff';
    for (const g of stage.gates) { const [x, z] = toMap(g.x, g.z); b.beginPath(); b.arc(x, z, 3, 0, Math.PI * 2); b.fill(); }
    b.fillStyle = 'rgba(255,255,255,0.85)';
    for (const a of stage.areaRects) { const [x, z] = toMap((a.x0 + a.x1) / 2, a.z0 + 10); b.fillText(a.name, x, z); }
  }

  function drawMinimap(player, dummies) {
    ctx.drawImage(bg, 0, 0);
    ctx.fillStyle = '#ff5252';
    for (const d of dummies) { if (d.dead) continue; const [x, z] = toMap(d.pos.x, d.pos.z); ctx.fillRect(x - 1.5, z - 1.5, 3, 3); }
    const [px, pz] = toMap(player.pos.x, player.pos.z);
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(-player.facing + Math.PI);
    ctx.fillStyle = '#ffd54f';
    ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(4, 4); ctx.lineTo(-4, 4); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  const v = new THREE.Vector3();
  function damageNumber(worldPos, amount, camera, hurt) {
    v.copy(worldPos).project(camera);
    if (v.z > 1) return; // カメラの後ろ
    const el = document.createElement('div');
    el.className = 'dmg' + (hurt ? ' hurt' : '');
    el.textContent = Math.round(amount);
    el.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`;
    el.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
    layer.appendChild(el);
    setTimeout(() => el.remove(), 800);
  }

  return {
    update(dt, player, dummies, areaName) {
      hpFill.style.width = `${(player.hp / player.maxHp) * 100}%`;
      hpText.textContent = player.dead ? '倒された… まもなく復活' : `${Math.ceil(player.hp)} / ${player.maxHp}`;
      gaugeFill.style.width = `${player.gauge}%`;
      formName.textContent = `生身　${areaName ?? ''}`;
      drawMinimap(player, dummies);
      if (noticeTimer > 0) { noticeTimer -= dt; if (noticeTimer <= 0) noticeEl.style.opacity = 0; }
    },
    notice(text) { noticeEl.textContent = text; noticeEl.style.opacity = 1; noticeTimer = 2; },
    setStatus(text) { status.textContent = text; },
    damageNumber
  };
}
