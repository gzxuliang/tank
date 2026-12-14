// 光影氛围配置系统：4 套《歧路旅人》HD-2D 光影主题（无移轴模糊，全图锐利）
// 供战场背景、地面投影、实时光影、设置场景与页面外观统一读取

export const DEFAULT_ATMOSPHERE = 'dusk';

export const ATMOSPHERES = [
  {
    id: 'dusk',
    name: '暖色夕照',
    // 地面与古道：苍翠林地 + 温暖琥珀石板
    grass: '#4c6c3b',
    grass2: '#5f8446',
    grass3: '#39552d',
    pave: '#a68d6c',
    pave2: '#7a664d',
    paveH: '#ccb58e',
    flowers: ['#ffe58a', '#f08a9a'],
    // 立体长投影与水面调色
    shadow: 'rgba(26, 15, 48, 0.44)',
    waterTint: null,
    // 外框与 HUD 面板
    frameTop: '#33293d',
    frameBottom: '#1a1524',
    fieldBorder: 'rgba(255, 224, 168, 0.28)',
    hudBg: 'rgba(18, 13, 28, 0.80)',
    hudBorder: 'rgba(255, 218, 150, 0.18)',
    sceneBg: ['#140e1f', '#1d1629', '#2b1e2c'],
    // 实时光影与氛围层
    ambient: null,
    ray: 'rgba(255, 212, 134, 0.12)',
    rayEnd: 'rgba(255, 214, 140, 0)',
    dust: '255, 236, 180',
    dustGlow: false,
    auraRadius: 28,
    auraAlpha: 0.24,
    headlightRadius: 16,
    headlightAlpha: 0.20,
    baseGlowAlpha: 0.28,
    sunGlow: {
      xRatio: 0.18,
      yRatio: 0.12,
      radiusRatio: 0.62,
      color0: 'rgba(255, 196, 115, 0.18)',
      color1: 'rgba(255, 196, 115, 0)',
    },
    vignetteEdge: 'rgba(16, 8, 34, 0.56)',
    accent: '#f8c820',
  },
  {
    id: 'dawn',
    name: '晨雾微光',
    // 地面与古道：清透冷绿草地 + 淡灰青石板
    grass: '#4c7557',
    grass2: '#64926c',
    grass3: '#385b43',
    pave: '#9ba1a8',
    pave2: '#6f7782',
    paveH: '#ccd3dc',
    flowers: ['#fff3b0', '#9ee8ff'],
    shadow: 'rgba(20, 30, 52, 0.38)',
    waterTint: 'rgba(120, 200, 245, 0.10)',
    frameTop: '#2b3b48',
    frameBottom: '#16202b',
    fieldBorder: 'rgba(190, 234, 255, 0.28)',
    hudBg: 'rgba(14, 22, 32, 0.78)',
    hudBorder: 'rgba(182, 228, 255, 0.18)',
    sceneBg: ['#0d1826', '#162738', '#213847'],
    ambient: 'rgba(120, 170, 220, 0.08)',
    ray: 'rgba(186, 232, 255, 0.13)',
    rayEnd: 'rgba(186, 232, 255, 0)',
    dust: '215, 244, 255',
    dustGlow: false,
    auraRadius: 26,
    auraAlpha: 0.20,
    headlightRadius: 15,
    headlightAlpha: 0.16,
    baseGlowAlpha: 0.22,
    sunGlow: {
      xRatio: 0.78,
      yRatio: 0.10,
      radiusRatio: 0.60,
      color0: 'rgba(180, 226, 255, 0.18)',
      color1: 'rgba(180, 226, 255, 0)',
    },
    vignetteEdge: 'rgba(14, 22, 42, 0.50)',
    accent: '#8ee0ff',
  },
  {
    id: 'night',
    name: '月夜篝火',
    // 地面与古道：深邃幽蓝林地 + 暗石板
    grass: '#263a35',
    grass2: '#324d44',
    grass3: '#1b2b28',
    pave: '#5a5f6f',
    pave2: '#3d4252',
    paveH: '#80879c',
    flowers: ['#a7f0a0', '#90b8ff'],
    shadow: 'rgba(6, 8, 20, 0.58)',
    waterTint: 'rgba(10, 20, 56, 0.34)',
    frameTop: '#161c2e',
    frameBottom: '#0a0d18',
    fieldBorder: 'rgba(140, 178, 255, 0.24)',
    hudBg: 'rgba(8, 11, 22, 0.84)',
    hudBorder: 'rgba(140, 178, 255, 0.18)',
    sceneBg: ['#060814', '#0b1024', '#131a34'],
    ambient: 'rgba(16, 26, 66, 0.30)',
    ray: 'rgba(130, 170, 255, 0.10)',
    rayEnd: 'rgba(130, 170, 255, 0)',
    dust: '185, 255, 180',
    dustGlow: true,
    auraRadius: 42,
    auraAlpha: 0.44,
    headlightRadius: 26,
    headlightAlpha: 0.44,
    baseGlowAlpha: 0.48,
    sunGlow: {
      xRatio: 0.50,
      yRatio: 0.08,
      radiusRatio: 0.58,
      color0: 'rgba(110, 150, 255, 0.14)',
      color1: 'rgba(110, 150, 255, 0)',
    },
    vignetteEdge: 'rgba(5, 6, 18, 0.72)',
    accent: '#a8d0ff',
  },
  {
    id: 'crimson',
    name: '炽红黄昏',
    // 地面与古道：暮红晚霞战地 + 暖暗石板
    grass: '#583634',
    grass2: '#73473e',
    grass3: '#3f2424',
    pave: '#8a6658',
    pave2: '#60443b',
    paveH: '#b88a72',
    flowers: ['#ffb464', '#ff7464'],
    shadow: 'rgba(34, 10, 16, 0.50)',
    waterTint: 'rgba(92, 24, 34, 0.24)',
    frameTop: '#3c1d24',
    frameBottom: '#1c0c13',
    fieldBorder: 'rgba(255, 156, 110, 0.28)',
    hudBg: 'rgba(24, 10, 14, 0.82)',
    hudBorder: 'rgba(255, 146, 102, 0.20)',
    sceneBg: ['#1a080e', '#2b1016', '#3c181a'],
    ambient: 'rgba(128, 32, 22, 0.11)',
    ray: 'rgba(255, 142, 88, 0.13)',
    rayEnd: 'rgba(255, 110, 64, 0)',
    dust: '255, 168, 104',
    dustGlow: true,
    auraRadius: 30,
    auraAlpha: 0.28,
    headlightRadius: 18,
    headlightAlpha: 0.24,
    baseGlowAlpha: 0.36,
    sunGlow: {
      xRatio: 0.20,
      yRatio: 0.14,
      radiusRatio: 0.64,
      color0: 'rgba(255, 126, 72, 0.20)',
      color1: 'rgba(255, 126, 72, 0)',
    },
    vignetteEdge: 'rgba(26, 6, 12, 0.60)',
    accent: '#ff9c5e',
  },
];

const ATMOSPHERE_MAP = Object.fromEntries(ATMOSPHERES.map((a) => [a.id, a]));
export const ATMOSPHERE_IDS = ATMOSPHERES.map((a) => a.id);

export function isValidAtmosphere(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(ATMOSPHERE_MAP, id);
}

export function getAtmosphere(id) {
  return (isValidAtmosphere(id) ? ATMOSPHERE_MAP[id] : ATMOSPHERE_MAP[DEFAULT_ATMOSPHERE]);
}

export function nextAtmosphereId(currentId, step = 1) {
  const idx = ATMOSPHERE_IDS.indexOf(currentId);
  const base = idx >= 0 ? idx : 0;
  const len = ATMOSPHERE_IDS.length;
  return ATMOSPHERE_IDS[((base + step) % len + len) % len];
}
