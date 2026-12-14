// 启动入口：初始化引擎、输入、音频、资源，进入标题场景
import { Engine } from './core/engine.js';
import { Input, KEYMAP_P1, KEYMAP_P2 } from './core/input.js';
import { AudioMan } from './core/audio.js';
import {
  buildAssets, DEFAULT_ART_STYLE, isValidArtStyle, nextArtStyleId,
} from './core/assets.js';
import {
  LS_HISCORE, LS_STAGE, LS_USERNAME, LS_ATMOSPHERE, LS_ART_STYLE, LS_UI_THEME,
} from './core/const.js';
import {
  DEFAULT_ATMOSPHERE, isValidAtmosphere, nextAtmosphereId,
} from './core/atmosphere.js';
import {
  DEFAULT_UI_THEME, isValidUiTheme, nextUiThemeId,
} from './core/ui-theme.js';
import { UiOverlay } from './core/ui-overlay.js';
import { TitleScene } from './scenes/title.js';
import { SettingsScene } from './scenes/settings.js';
import { LEVELS } from './game/levels.js';
import { restoreNetSession } from './net/session.js';

const canvas = document.getElementById('game');
const engine = new Engine(canvas);
const input1 = new Input(KEYMAP_P1); // P1：方向键 + 空格/J（兼菜单操作）
const input2 = new Input(KEYMAP_P2); // P2：WASD + F（本地双人）
const audio = new AudioMan();
const uiOverlay = new UiOverlay();
const savedArtStyle = localStorage.getItem(LS_ART_STYLE);
const initialArtStyle = isValidArtStyle(savedArtStyle) ? savedArtStyle : DEFAULT_ART_STYLE;
const assets = buildAssets(initialArtStyle);
const savedAtmosphere = localStorage.getItem(LS_ATMOSPHERE);
const initialAtmosphere = isValidAtmosphere(savedAtmosphere) ? savedAtmosphere : DEFAULT_ATMOSPHERE;
const savedUiTheme = localStorage.getItem(LS_UI_THEME);
const initialUiTheme = isValidUiTheme(savedUiTheme) ? savedUiTheme : DEFAULT_UI_THEME;

const game = {
  engine, audio, assets, uiOverlay,
  input: input1,            // 菜单/全局操作统一用 P1 输入
  inputs: [input1, input2], // 战斗场景按玩家取用
  mode: '1p',               // 1p | 2p | net
  net: null,                // 联网会话（lobby 场景建立）
  score: 0,
  playerLevels: [0, 0],     // 跨关保留的升级等级（按玩家）
  lives: [3, 3],            // 跨关保留的命数（按玩家）
  hiScore: parseInt(localStorage.getItem(LS_HISCORE) || '0', 10) || 0,
  username: localStorage.getItem(LS_USERNAME) || '',
  artStyle: initialArtStyle,
  atmosphere: initialAtmosphere,
  uiTheme: initialUiTheme,

  // 切换并持久化界面风格（4 套现代精品 UI 风格之一）
  setUiTheme(id) {
    if (!isValidUiTheme(id)) return false;
    this.uiTheme = id;
    localStorage.setItem(LS_UI_THEME, id);
    document.body?.setAttribute?.('data-ui-theme', id);
    return true;
  },

  // 循环切换界面风格（step=1 下一套 / step=-1 上一套）
  cycleUiTheme(step = 1) {
    const next = nextUiThemeId(this.uiTheme, step);
    this.setUiTheme(next);
    return next;
  },

  // 切换并持久化游戏元素美术风格（4 套高精像素风格之一）
  setArtStyle(id) {
    if (!isValidArtStyle(id)) return false;
    this.artStyle = id;
    localStorage.setItem(LS_ART_STYLE, id);
    this.assets = buildAssets(id);
    return true;
  },

  // 循环切换游戏元素美术风格（step=1 下一套 / step=-1 上一套）
  cycleArtStyle(step = 1) {
    const next = nextArtStyleId(this.artStyle, step);
    this.setArtStyle(next);
    return next;
  },

  // 切换并持久化光影氛围（4 套 HD-2D 主题之一）
  setAtmosphere(id) {
    if (!isValidAtmosphere(id)) return false;
    this.atmosphere = id;
    localStorage.setItem(LS_ATMOSPHERE, id);
    document.body?.setAttribute?.('data-atmosphere', id);
    if (this.engine.scene && typeof this.engine.scene.onAtmosphereChange === 'function') {
      this.engine.scene.onAtmosphereChange(id);
    }
    return true;
  },

  // 循环切换光影氛围（step=1 下一套 / step=-1 上一套）
  cycleAtmosphere(step = 1) {
    const next = nextAtmosphereId(this.atmosphere, step);
    this.setAtmosphere(next);
    return next;
  },

  // 更新并持久化用户名（1-12 字符，去除首尾空白）
  setUsername(name) {
    const v = String(name || '').trim();
    if (!v) return;
    this.username = v.slice(0, 12);
    localStorage.setItem(LS_USERNAME, this.username);
  },

  // 新开局重置进度（按模式）
  resetRun() {
    this.score = 0;
    this.playerLevels = [0, 0];
    this.lives = [3, 3];
  },

  addScore(n) {
    this.score += n;
    if (this.score > this.hiScore) this.hiScore = this.score;
  },

  // 结算最高分；返回是否新纪录
  commitHiScore() {
    const prev = parseInt(localStorage.getItem(LS_HISCORE) || '0', 10) || 0;
    if (this.score > prev) {
      localStorage.setItem(LS_HISCORE, String(this.score));
      return true;
    }
    return false;
  },

  // 解锁关卡进度
  unlockStage(n) {
    const cur = parseInt(localStorage.getItem(LS_STAGE) || '1', 10) || 1;
    if (n > cur) localStorage.setItem(LS_STAGE, String(Math.min(n, LEVELS.length)));
  },
};

// 同步初始光影氛围与界面风格属性到页面根节点（Node 测试桩安全判空）
document.body?.setAttribute?.('data-atmosphere', game.atmosphere);
document.body?.setAttribute?.('data-ui-theme', game.uiTheme);

// 浏览器策略：首次按键或鼠标点击后才能创建 AudioContext；解锁后若在标题画面则补启 BGM
let audioUnlocked = false;
const unlockAudio = () => {
  if (audioUnlocked) return;
  audioUnlocked = true;
  audio.ensure();
  if (engine.scene instanceof TitleScene && !audio.muted && !audio.bgmName) {
    audio.startBgm('title');
  }
};
window.addEventListener('keydown', unlockAudio, { once: true });
window.addEventListener('pointerdown', unlockAudio, { once: true });

// 全局快捷键：M 静音 · T 循环切换光影氛围（输入用户名时不触发）
window.addEventListener('keydown', (e) => {
  const activeTag = document.activeElement?.tagName;
  const isTextFocused = engine.scene?.editing || activeTag === 'INPUT' ||
    activeTag === 'TEXTAREA' || document.activeElement?.isContentEditable;
  if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (isTextFocused) return;
    audio.ensure();
    audio.toggleMute();
    if (engine.scene instanceof TitleScene && !audio.muted && !audio.bgmName) {
      audio.startBgm('title');
    }
  }
  if (e.code === 'KeyT' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (isTextFocused) return;
    e.preventDefault?.();
    game.cycleAtmosphere(1);
  }
});

// 未设置用户名：先进设置强制设置（保存后进入标题）；已设置则直接进标题
engine.attach(game);
engine.changeScene(game.username ? new TitleScene(game) : new SettingsScene(game));
restoreNetSession(game); // 页面刷新后，使用 sessionStorage 中的令牌恢复原席位
engine.start();

// 调试/测试句柄
window.__tank = game;
