// 頭の上に出す文字（名前・決め台詞）。ブラウザのときだけ作る（Node のテストでは null）
import * as THREE from 'three';

export function textSprite(text, { color = '#ffffff', bg = 'rgba(0,0,0,0.55)', size = 44, height = 0.45 } = {}) {
  if (typeof document === 'undefined' || !text) return null;
  const c = document.createElement('canvas');
  const ctx = c.getContext?.('2d');
  if (!ctx) return null;
  const font = `bold ${size}px "Hiragino Sans", "Yu Gothic", "Meiryo", sans-serif`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + size;
  c.width = w; c.height = Math.ceil(size * 1.5);
  ctx.font = font;
  ctx.fillStyle = bg;
  const r = c.height / 2;
  ctx.beginPath(); ctx.moveTo(r, 0); ctx.lineTo(w - r, 0); ctx.arc(w - r, r, r, -Math.PI / 2, Math.PI / 2); ctx.lineTo(r, c.height); ctx.arc(r, r, r, Math.PI / 2, Math.PI * 1.5); ctx.fill();
  ctx.fillStyle = color;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.set(height * (w / c.height), height, 1);
  sp.renderOrder = 30;
  return sp;
}
