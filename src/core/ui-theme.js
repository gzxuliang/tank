// 界面风格注册表：4 套彻底重构的现代精品游戏 UI 主题（羊皮纸手账 / 明快立体 / 复古木牌 / 极简电影）
// 与 4 套高精美术风格、4 套光影氛围独立组合（共 64 种搭配），持久化于 localStorage

export const DEFAULT_UI_THEME = 'parchment';

export const UI_THEMES = [
  { id: 'parchment', name: '羊皮纸手账', desc: '亮暖纸艺 · 墨水排印 · 朱砂火漆' },
  { id: 'nintendo', name: '明快立体', desc: 'Switch 重制 · 奶油白卡 · 3D 立体按钮' },
  { id: 'wood', name: '复古木牌', desc: '暖橡木边框 · 手工木匾 · 铜钉质感' },
  { id: 'cinema', name: '极简电影', desc: '全屏活体视野 · 瑞士排版 · 战术橙' },
];

const UI_THEME_MAP = Object.fromEntries(UI_THEMES.map((t) => [t.id, t]));
export const UI_THEME_IDS = UI_THEMES.map((t) => t.id);

export function isValidUiTheme(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(UI_THEME_MAP, id);
}

export function getUiTheme(id) {
  return isValidUiTheme(id) ? UI_THEME_MAP[id] : UI_THEME_MAP[DEFAULT_UI_THEME];
}

export function nextUiThemeId(id, step = 1) {
  const idx = UI_THEME_IDS.indexOf(id);
  const base = idx >= 0 ? idx : 0;
  const len = UI_THEME_IDS.length;
  return UI_THEME_IDS[((base + step) % len + len) % len];
}

// 4 套界面风格统一语义类名与排版色板（供各场景共享复用，避免重复分支）
const THEME_TOKENS = {
  parchment: {
    card: 'p-sheet',
    btn: 'p-btn',
    cta: 'p-btn primary',
    altBtn: 'p-btn',
    slot: 'p-slot',
    pill: 'p-pill',
    muted: '#6f5134',
    accent: '#b63626',
    subBg: '#ebd9b4',
    rowBg: 'rgba(255, 250, 238, 0.62)',
    rowBorder: '#c9ae82',
    rowSelfBg: '#fff7e2',
  },
  nintendo: {
    card: 'n-card',
    btn: 'n-btn',
    cta: 'n-btn red',
    altBtn: 'n-btn blue',
    slot: 'n-slot',
    pill: 'n-chip',
    muted: '#5c667e',
    accent: '#ef4438',
    subBg: '#eef3fc',
    rowBg: '#f6f8fd',
    rowBorder: '#d2dce8',
    rowSelfBg: '#fff3cc',
  },
  wood: {
    card: 'w-board',
    btn: 'w-btn',
    cta: 'w-btn cta',
    altBtn: 'w-btn',
    slot: 'w-slot',
    pill: 'w-sign',
    muted: '#6c401f',
    accent: '#a83820',
    subBg: 'rgba(255, 248, 225, 0.72)',
    rowBg: 'rgba(255, 248, 225, 0.65)',
    rowBorder: '#9d6836',
    rowSelfBg: '#fff6d0',
  },
  cinema: {
    card: 'c-glass',
    btn: 'c-btn',
    cta: 'c-btn accent',
    altBtn: 'c-btn',
    slot: 'c-slot',
    pill: 'c-btn',
    muted: '#9aa2b8',
    accent: '#ff5c28',
    subBg: 'rgba(255, 255, 255, 0.06)',
    rowBg: 'rgba(255, 255, 255, 0.04)',
    rowBorder: 'rgba(255, 255, 255, 0.14)',
    rowSelfBg: 'rgba(255, 92, 40, 0.16)',
  },
};

export function getUiThemeTokens(id) {
  const theme = getUiTheme(id);
  return { ...theme, ...THEME_TOKENS[theme.id] };
}
