// 设置：修改用户名、界面风格（4套）、美术风格（4套）与光影氛围（4套）；首次未设用户名时强制先设置
import { LOGICAL_W } from '../core/const.js';
import { getArtStyle } from '../core/assets.js';
import { getAtmosphere } from '../core/atmosphere.js';
import { getUiThemeTokens } from '../core/ui-theme.js';
import { escHtml } from '../core/ui-overlay.js';
import {
  renderLiveSceneBg, drawHd2dPanel, drawHd2dDivider, drawHd2dMenuRow,
} from '../core/hd2d-ui.js';
import { drawText } from '../core/text.js';
import { flushInputs } from '../core/input.js';
import { TitleScene } from './title.js';

export class SettingsScene {
  constructor(game) {
    this.game = game;
    this.t = 0;
    this.menuIndex = 0;
    this.editing = false;
    // 首次：未设置用户名，必须设置后才能继续（保存后自动进入标题）
    this.required = !game.username;
  }

  enter() {
    if (this.required) this._editName();
  }

  exit() {
    this.game.uiOverlay?.hide();
  }

  get items() {
    if (this.required) {
      return ['用户名（未设置，按 Enter 设置）'];
    }
    const ui = getUiThemeTokens(this.game.uiTheme);
    const art = getArtStyle(this.game.artStyle);
    const atm = getAtmosphere(this.game.atmosphere);
    return [
      '用户名 ' + this.game.username,
      '界面风格 ◀ ' + ui.name + ' ▶',
      '美术风格 ◀ ' + art.name + ' ▶',
      '光影氛围 ◀ ' + atm.name + ' ▶',
      '返回',
    ];
  }

  _cycleOption(index, step) {
    if (index === 1) {
      this.game.cycleUiTheme(step);
      this.game.audio.hitWall();
    } else if (index === 2) {
      this.game.cycleArtStyle(step);
      this.game.audio.hitWall();
    } else if (index === 3) {
      this.game.cycleAtmosphere(step);
      this.game.audio.hitWall();
    }
  }

  update() {
    const input = this.game.input;
    this.t++;
    if (this.editing) { flushInputs(this.game); return; }
    if (input.pressed('down')) {
      this.menuIndex = (this.menuIndex + 1) % this.items.length;
      this.game.audio.hitWall();
    }
    if (input.pressed('up')) {
      this.menuIndex = (this.menuIndex + this.items.length - 1) % this.items.length;
      this.game.audio.hitWall();
    }
    if (!this.required && (this.menuIndex >= 1 && this.menuIndex <= 3)) {
      if (input.pressed('left')) this._cycleOption(this.menuIndex, -1);
      if (input.pressed('right')) this._cycleOption(this.menuIndex, 1);
    }
    if (input.pressed('start') || input.pressed('fire')) {
      this.game.audio.ensure();
      this.game.audio.pause(); // 确认音
      if (this.menuIndex === 0) {
        this._editName();
      } else if (!this.required && this.menuIndex >= 1 && this.menuIndex <= 3) {
        this._cycleOption(this.menuIndex, 1);
      } else {
        this._back();
      }
    }
    flushInputs(this.game);
  }

  // 保存用户名并进入标题（首次设置后继续游戏）
  save(name) {
    this.game.setUsername(name);
    this.game.engine.changeScene(new TitleScene(this.game));
  }

  _back() {
    this.game.audio.stopBgm();
    this.game.engine.changeScene(new TitleScene(this.game));
  }

  _commitInlineName(name) {
    const trimmed = String(name || '').trim();
    if (this.required) {
      if (!trimmed) return;
      this.editing = false;
      this.save(trimmed);
      return;
    }
    if (trimmed) this.game.setUsername(trimmed);
    this.editing = false;
  }

  // 编辑用户名：覆盖层激活时内嵌主题输入框，无 DOM 环境（Node 桩）安全跳过
  _editName() {
    if (this.editing) return;
    if (this.game.uiOverlay?.enabled) {
      this.editing = true;
      return;
    }
    const wrap = document.getElementById('stage-wrap');
    const input = document.createElement('input');
    if (typeof input.addEventListener !== 'function' || typeof wrap?.appendChild !== 'function') return;
    this.editing = true;
    input.className = 'name-input';
    input.maxLength = 12;
    input.value = this.game.username;
    let closed = false;
    const close = (commit) => {
      if (closed) return;
      closed = true;
      input.remove();
      this.editing = false;
      if (commit) this.save(input.value);
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Enter') close(true);
      else if (e.key === 'Escape') close(false);
    });
    input.addEventListener('blur', () => close(false));
    wrap.appendChild(input);
    input.focus();
    input.select();
  }

  _buildOverlayHtml(T) {
    const ui = getUiThemeTokens(this.game.uiTheme);
    const art = getArtStyle(this.game.artStyle);
    const atm = getAtmosphere(this.game.atmosphere);
    const name = escHtml(this.game.username || '');
    const act = (i) => (this.menuIndex === i ? ' active' : '');

    const topbar = T.id === 'nintendo' ? `
      <div class="n-topbar">
        <div style="display:flex;align-items:center;gap:8px">
          <span class="n-chip" style="background:#ffc224">系统设置</span>
          ${name ? `<span class="n-chip">★ ${name}</span>` : ''}
        </div>
        <div style="display:flex;align-items:center;gap:8px">
          <span class="n-chip" style="background:#e6f2ff">${escHtml(art.name)}</span>
          <span class="n-chip" style="background:#fff0d6">${escHtml(atm.name)}</span>
        </div>
      </div>
    ` : '';

    if (this.editing || this.required) {
      return `
        ${topbar}
        <div class="ui-center">
          <div class="${T.card}" style="width:540px;padding:28px 30px;display:flex;flex-direction:column;gap:16px;text-align:center">
            <div style="font-size:24px;font-weight:900">${this.required ? '欢迎加入坦克大战' : '修改指挥官昵称'}</div>
            <div style="font-size:13px;color:${T.muted}">${this.required ? '首次出击请先登记 1~12 位指挥官代号' : '输入新代号后按 Enter 保存'}</div>
            <input id="uiNameInput" class="ui-name-input" type="text" maxlength="12" value="${name}" placeholder="请输入昵称（1-12字符）" />
            <div style="display:flex;justify-content:center;gap:12px">
              <button type="button" class="${T.cta}" data-act="name-save" style="justify-content:center;min-width:140px">确认保存</button>
              ${this.required ? '' : `<button type="button" class="${T.btn}" data-act="name-cancel" style="justify-content:center;min-width:100px">取消</button>`}
            </div>
          </div>
        </div>
      `;
    }

    return `
      ${topbar}
      <div class="ui-center">
        <div class="${T.card}" style="width:650px;padding:24px 28px;display:flex;flex-direction:column;gap:12px">
          <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:10px;border-bottom:1.5px solid ${T.rowBorder}">
            <div>
              <div style="font-size:23px;font-weight:900">系统与画面设置</div>
              <div style="font-size:12px;color:${T.muted}">64 种组合实时生效并自动保存，随时按 T 快捷切换光影</div>
            </div>
            <button type="button" class="${T.btn}${act(4)}" data-idx="4" style="padding:8px 14px;font-size:13px">← 返回主菜单</button>
          </div>

          <button type="button" class="${T.btn}${act(0)}" data-idx="0">
            <span>指挥官昵称</span>
            <span style="color:${T.accent};font-weight:900">${name} &nbsp;<span style="font-size:11px;opacity:.85">[点击修改]</span></span>
          </button>

          <div class="${T.btn}${act(1)}" data-idx="1">
            <div>
              <div>界面风格</div>
              <div style="font-size:11px;color:${T.muted};font-weight:600">${escHtml(ui.desc)}</div>
            </div>
            <span style="display:flex;align-items:center;gap:10px;font-weight:900;color:${T.accent}">
              <span data-step="1,-1" style="cursor:pointer;padding:2px 8px">◀</span>
              <span>${escHtml(ui.name)}</span>
              <span data-step="1,1" style="cursor:pointer;padding:2px 8px">▶</span>
            </span>
          </div>

          <div class="${T.btn}${act(2)}" data-idx="2">
            <div>
              <div>游戏美术风格</div>
              <div style="font-size:11px;color:${T.muted};font-weight:600">${escHtml(art.desc)}</div>
            </div>
            <span style="display:flex;align-items:center;gap:10px;font-weight:900;color:${T.accent}">
              <span data-step="2,-1" style="cursor:pointer;padding:2px 8px">◀</span>
              <span>${escHtml(art.name)}</span>
              <span data-step="2,1" style="cursor:pointer;padding:2px 8px">▶</span>
            </span>
          </div>

          <div class="${T.btn}${act(3)}" data-idx="3">
            <div>
              <div>战场光影氛围</div>
              <div style="font-size:11px;color:${T.muted};font-weight:600">全图锐利无模糊 · 战斗中按 T 键轮换</div>
            </div>
            <span style="display:flex;align-items:center;gap:10px;font-weight:900;color:${T.accent}">
              <span data-step="3,-1" style="cursor:pointer;padding:2px 8px">◀</span>
              <span>${escHtml(atm.name)}</span>
              <span data-step="3,1" style="cursor:pointer;padding:2px 8px">▶</span>
            </span>
          </div>

          <div style="padding:10px 14px;background:${T.subBg};border:1px solid ${T.rowBorder};border-radius:6px;display:flex;justify-content:space-between;align-items:center;font-size:12px">
            <span>当前搭配：<strong>${escHtml(ui.name)}</strong> × <strong>${escHtml(art.name)}</strong> × <strong>${escHtml(atm.name)}</strong></span>
            <span style="color:${T.muted}">背景活体战地已同步</span>
          </div>
        </div>
      </div>
    `;
  }

  _syncOverlay() {
    const ov = this.game.uiOverlay;
    if (!ov?.enabled) return;
    const T = getUiThemeTokens(this.game.uiTheme);
    const key = `settings|${this.required}|${this.editing}|${this.menuIndex}|${this.game.username}|${this.game.artStyle}|${this.game.atmosphere}`;
    ov.show(T.id, key, () => this._buildOverlayHtml(T), (root) => {
      const inp = root.querySelector('#uiNameInput');
      if (inp) {
        inp.focus();
        inp.select();
        inp.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.isComposing) return;
          if (e.key === 'Enter') this._commitInlineName(inp.value);
          else if (e.key === 'Escape' && !this.required) this.editing = false;
        });
        root.querySelector('[data-act="name-save"]')?.addEventListener('click', () => {
          this._commitInlineName(inp.value);
        });
        root.querySelector('[data-act="name-cancel"]')?.addEventListener('click', () => {
          this.editing = false;
        });
        return;
      }

      root.querySelectorAll('[data-step]').forEach((el) => {
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          const [idx, step] = el.dataset.step.split(',').map(Number);
          this.menuIndex = idx;
          this._cycleOption(idx, step);
        });
      });
      root.querySelectorAll('[data-idx]').forEach((el) => {
        el.addEventListener('click', () => {
          const idx = parseInt(el.dataset.idx, 10);
          if (Number.isNaN(idx)) return;
          this.menuIndex = idx;
          if (idx === 0) this._editName();
          else if (idx >= 1 && idx <= 3) this._cycleOption(idx, 1);
          else this._back();
        });
      });
    });
  }

  render(ctx) {
    const frame = this.game.engine?.frame ?? this.t;
    renderLiveSceneBg(ctx, this.game, frame);
    this._syncOverlay();

    if (!this.game.uiOverlay?.isActive) {
      const atm = getAtmosphere(this.game.atmosphere);
      drawHd2dDivider(ctx, 56, 34, 144, atm);
      drawHd2dPanel(ctx, 26, this.required ? 58 : 42, 204, this.required ? 66 : 98, atm);
      drawHd2dMenuRow(ctx, 32, this.required ? 90 : 49 + this.menuIndex * 18, 192, 16, atm, true, frame);
    }
  }

  renderText(dctx) {
    if (this.game.uiOverlay?.isActive) return;
    const cx = LOGICAL_W / 2;
    const atm = getAtmosphere(this.game.atmosphere);
    const accent = atm.accent || '#f8c820';

    drawText(dctx, '设 置', cx, 15, {
      size: 13.5, align: 'center', color: accent, glow: '#a06810',
    });
    if (this.required) {
      drawText(dctx, '首次游戏请先设置用户名', cx, 68, {
        size: 8, align: 'center', color: '#8ee0ff', shadow: null,
      });
    }
    const items = this.items;
    for (let i = 0; i < items.length; i++) {
      const sel = i === this.menuIndex;
      const y = this.required ? 94 : 50 + i * 18;
      drawText(dctx, items[i], cx, y, {
        size: 8.5, align: 'center',
        color: sel ? accent : '#c8c4d4',
      });
    }
  }
}
