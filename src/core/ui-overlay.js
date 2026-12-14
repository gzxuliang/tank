// 轻量原生 HTML/CSS 等比缩放覆盖层控制器（768×672 固定画板自适应容器缩放）
// 在浏览器中提供 4 套精美游戏界面覆盖层并支持鼠标/键盘双控；Node 测试桩下自动静默降级为无操作
import { LOGICAL_W, LOGICAL_H, SCALE } from './const.js';

export const UI_BASE_W = LOGICAL_W * SCALE; // 768
export const UI_BASE_H = LOGICAL_H * SCALE; // 672

export function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class UiOverlay {
  constructor(el = document.getElementById('ui-overlay'), wrap = document.getElementById('stage-wrap')) {
    this.el = el;
    this.wrap = wrap;
    this.isActive = false;
    this._fingerprint = null;
    this._root = null;
    this._ro = null;

    this.enabled = Boolean(
      el &&
      typeof el.appendChild === 'function' &&
      typeof el.querySelector === 'function' &&
      typeof document?.createElement === 'function' &&
      typeof window !== 'undefined' &&
      typeof window.addEventListener === 'function'
    );

    if (!this.enabled) return;

    this._root = document.createElement('div');
    this._root.className = 'ui-canvas-root';
    this.el.appendChild(this._root);

    this._syncScale = this._syncScale.bind(this);
    if (typeof ResizeObserver === 'function' && wrap) {
      this._ro = new ResizeObserver(this._syncScale);
      this._ro.observe(wrap);
    }
    window.addEventListener('resize', this._syncScale);
    this._syncScale();
    // 首次初始化显式归零隐藏，避免触发 hide() 的早退
    this.el.classList.remove('active');
    this.el.style.display = 'none';
  }

  _syncScale() {
    if (!this.enabled || !this._root) return;
    const w = this.wrap?.clientWidth || this.el?.clientWidth || UI_BASE_W;
    const scale = w > 0 ? w / UI_BASE_W : 1;
    this._root.style.transform = `scale(${scale})`;
  }

  // 按 themeId + key 指纹差异刷新 DOM，避免 60fps 重建导致闪烁或输入框失焦
  show(themeId, key, htmlOrFn, bindFn) {
    if (!this.enabled || !this._root) return false;
    const fp = `${themeId}|${key}`;
    if (this.isActive && this._fingerprint === fp) return false;

    if (!this.isActive) {
      this.isActive = true;
      this.el.style.display = 'block';
      this.el.classList.add('active');
      this._syncScale();
    }

    if (this._fingerprint === fp) return false;
    this._fingerprint = fp;

    this._root.className = `ui-canvas-root theme-${themeId}`;
    this._root.innerHTML = typeof htmlOrFn === 'function' ? htmlOrFn() : htmlOrFn;
    if (typeof bindFn === 'function') bindFn(this._root, this);
    return true;
  }

  // 细粒度文本更新（如过关结算跳分数字），不重建整颗 DOM
  updateText(selector, text) {
    if (!this.enabled || !this._root) return;
    const node = this._root.querySelector(selector);
    if (node) node.textContent = String(text);
  }

  hide() {
    if (!this.isActive) return;
    this.isActive = false;
    this._fingerprint = null;
    if (!this.enabled || !this.el) return;
    this.el.classList.remove('active');
    this.el.style.display = 'none';
    if (this._root) {
      this._root.innerHTML = '';
      this._root.className = 'ui-canvas-root';
    }
  }
}
