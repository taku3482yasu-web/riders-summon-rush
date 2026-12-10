// 画質の設定（セーブの settings.quality：low / mid / high）
//  low：輪郭線（キャラクターとボスの裏返したメッシュ）と霧を切る。重いノートPC向け
//  mid / high：今はどちらも同じ（輪郭線と霧あり）
import { setOutlines } from './toon.js';

let quality = 'mid';
export function setQuality(q) {
  quality = ['low', 'mid', 'high'].includes(q) ? q : 'mid';
  setOutlines(quality !== 'low');
}
export const getQuality = () => quality;
export const isLowQuality = () => quality === 'low';
