// 标题画面：底层 60fps 活体 HD-2D 战地 + 4 套现代精品 HTML/CSS 主菜单覆盖层（支持鼠键双控）
import { LOGICAL_W, LOGICAL_H, LS_STAGE } from '../core/const.js';
import { getArtStyle } from '../core/assets.js';
import { getAtmosphere } from '../core/atmosphere.js';
import { getUiThemeTokens } from '../core/ui-theme.js';
import { escHtml } from '../core/ui-overlay.js';
import {
  renderLiveSceneBg, drawHd2dPanel, drawHd2dDivider, drawHd2dMenuRow,
} from '../core/hd2d-ui.js';
import { drawText } from '../core/text.js';
import { blit } from '../core/assets.js';
import { flushInputs } from '../core/input.js';
import { IntroScene } from './intro.js';
import { LobbyScene } from './lobby.js';
import { RankScene } from './rank.js';
import { SettingsScene } from './settings.js';
import { LEVELS } from '../game/levels.js';

export class TitleScene {
  constructor(game) {
    this.game = game;
    this.menuIndex = 0;
    this.t = 0;
    // 已解锁的最高关卡
    this.unlocked = Math.min(
      parseInt(localStorage.getItem(LS_STAGE) || '1', 10) || 1,
      LEVELS.length
    );
    this.startStage = 1;
    // 断线等瞬态提示（联网会话结束时写入），展示几秒后消失
    this.notice = game.notice || null;
    game.notice = null;
  }

  enter() {
    if (this.game.audio.ctx) this.game.audio.startBgm('title');
  }

  exit() {
    this.game.uiOverlay?.hide();
  }

  get items() {
    return [
      '单人游戏',
      '双人游戏',
      '联网对战',
      '排行榜',
      `选择关卡 < 第 ${this.startStage} 关 >`,
      '设置',
    ];
  }

  _activate(index) {
    this.game.audio.ensure();
    this.game.audio.pause(); // 确认音
    if (index === 2) {
      this.game.audio.stopBgm();
      this.game.engine.changeScene(new LobbyScene(this.game));
    } else if (index === 3) {
      this.game.audio.stopBgm();
      this.game.engine.changeScene(new RankScene(this.game));
    } else if (index === 5) {
      this.game.audio.stopBgm();
      this.game.engine.changeScene(new SettingsScene(this.game));
    } else {
      this.game.mode = index === 1 ? '2p' : '1p';
      if (index === 0 || index === 1) this.startStage = 1;
      this.game.resetRun();
      this.game.audio.stopBgm();
      this.game.engine.changeScene(new IntroScene(this.game, this.startStage - 1));
    }
  }

  _stepStage(delta) {
    const next = Math.max(1, Math.min(this.unlocked, this.startStage + delta));
    if (next !== this.startStage) {
      this.startStage = next;
      this.game.audio.hitWall();
    }
  }

  update() {
    const input = this.game.input;
    this.t++;

    if (input.pressed('up')) {
      this.menuIndex = (this.menuIndex + this.items.length - 1) % this.items.length;
      this.game.audio.hitWall();
    }
    if (input.pressed('down')) {
      this.menuIndex = (this.menuIndex + 1) % this.items.length;
      this.game.audio.hitWall();
    }
    if (this.menuIndex === 4) {
      if (input.pressed('left')) this._stepStage(-1);
      if (input.pressed('right')) this._stepStage(1);
    }
    if (input.pressed('start') || input.pressed('fire')) {
      this._activate(this.menuIndex);
    }
    flushInputs(this.game);
  }

  _buildOverlayHtml(themeId) {
    const name = escHtml(this.game.username || '玩家');
    const hi = Number(this.game.hiScore || 0).toLocaleString('en-US');
    const art = escHtml(getArtStyle(this.game.artStyle).name);
    const atm = escHtml(getAtmosphere(this.game.atmosphere).name);
    const noticeHtml = (this.notice && this.t < 300)
      ? `<div class="ui-toast-notice">${escHtml(this.notice)}</div>` : '';
    const act = (i) => (this.menuIndex === i ? ' active' : '');

    if (themeId === 'parchment') {
      return `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;padding:24px 28px 0">
          <div class="p-sheet" style="padding:10px 16px;display:flex;align-items:center;gap:12px">
            <span class="p-wax" style="width:34px;height:34px;font-size:14px">令</span>
            <div>
              <div style="font-size:11px;color:#7a5b3b;font-weight:700">指挥官名册</div>
              <div style="font-size:15px;font-weight:800">${name} · <span style="color:#b63626">${hi} 分</span></div>
            </div>
          </div>
          <div class="p-sheet" style="padding:8px 14px;font-size:12px;font-weight:700;color:#5b4027">
            画风：${art} &nbsp;|&nbsp; 光影：${atm}
          </div>
        </div>
        <div style="flex:1;display:flex;align-items:center;padding:18px 28px 26px">
          <div class="p-sheet" style="width:366px;padding:22px 24px;display:flex;flex-direction:column;gap:12px">
            <div style="border-bottom:2px solid rgba(138,100,61,.35);padding-bottom:10px">
              <div style="display:flex;align-items:center;justify-content:space-between">
                <span class="p-pill">BATTLE CITY · 作战手账</span>
                <span class="p-wax" style="padding:3px 10px;font-size:11px">HD-2D</span>
              </div>
              <div style="font-size:40px;font-weight:900;letter-spacing:4px;margin-top:6px;line-height:1.1">坦克大战</div>
            </div>
            ${noticeHtml}
            <button type="button" class="p-btn primary${act(0)}" data-idx="0"><span>★ 单人战役出击</span><span style="font-size:12px;opacity:.9">10 关闯关 ▸</span></button>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <button type="button" class="p-btn${act(1)}" data-idx="1"><span>本地双人</span><span style="font-size:11px;color:#7a5b3b">2P</span></button>
              <button type="button" class="p-btn${act(2)}" data-idx="2"><span>联网对战</span><span style="font-size:11px;color:#b63626">联机</span></button>
              <button type="button" class="p-btn${act(3)}" data-idx="3"><span>荣誉榜单</span><span style="font-size:11px;color:#7a5b3b">TOP</span></button>
              <button type="button" class="p-btn${act(5)}" data-idx="5"><span>系统设置</span><span style="font-size:11px;color:#7a5b3b">4×4×4</span></button>
            </div>
            <div class="p-btn${act(4)}" data-idx="4" style="background:#efe0be">
              <span style="font-size:12.5px;font-weight:700">起始关卡</span>
              <span style="display:flex;align-items:center;gap:10px;font-weight:900">
                <span data-act="stage-prev" style="cursor:pointer;padding:0 6px">◀</span>
                第 ${this.startStage} 关
                <span data-act="stage-next" style="cursor:pointer;padding:0 6px">▶</span>
              </span>
            </div>
          </div>
        </div>
      `;
    }

    if (themeId === 'nintendo') {
      return `
        <div class="n-topbar">
          <div style="display:flex;align-items:center;gap:8px">
            <span class="n-chip" style="background:#ffc224">★ ${name}</span>
            <span class="n-chip">最高分 ${hi}</span>
          </div>
          <div style="display:flex;align-items:center;gap:8px">
            <span class="n-chip" style="background:#e6f2ff">${art}</span>
            <span class="n-chip" style="background:#fff0d6">${atm}</span>
          </div>
        </div>
        <div style="flex:1;display:flex;flex-direction:column;justify-content:space-between;padding:22px 32px 26px">
          <div style="text-align:center;margin-top:4px">
            <div style="display:inline-block;padding:4px 14px;border-radius:999px;background:#1e2738;color:#ffc224;font-size:12px;font-weight:800;letter-spacing:1.5px;margin-bottom:8px">BATTLE CITY · HD-2D</div>
            <div style="font-size:54px;font-weight:900;color:#ffffff;letter-spacing:4px;text-shadow:0 5px 0 #1e2738, 0 10px 24px rgba(0,0,0,.45)">坦克大战</div>
          </div>
          <div class="n-card" style="padding:18px 22px;display:flex;flex-direction:column;gap:12px">
            ${noticeHtml}
            <div style="display:grid;grid-template-columns:1.35fr 1fr 1fr;gap:12px">
              <button type="button" class="n-btn red${act(0)}" data-idx="0" style="padding:15px 18px;font-size:17px"><span>▶ 单人闯关</span><span style="font-size:12px;opacity:.9">10 关</span></button>
              <button type="button" class="n-btn yellow${act(1)}" data-idx="1"><span>本地双人</span><span>2P</span></button>
              <button type="button" class="n-btn blue${act(2)}" data-idx="2"><span>联网对战</span><span>⚡</span></button>
            </div>
            <div style="display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:12px">
              <div class="n-btn${act(4)}" data-idx="4" style="background:#f4f7fc">
                <span style="font-size:13px">起始关卡</span>
                <span style="display:flex;align-items:center;gap:8px;color:#2684ff">
                  <span data-act="stage-prev" style="cursor:pointer;padding:0 4px">◀</span>第 ${this.startStage} 关<span data-act="stage-next" style="cursor:pointer;padding:0 4px">▶</span>
                </span>
              </div>
              <button type="button" class="n-btn green${act(3)}" data-idx="3"><span>荣誉榜单</span><span>榜</span></button>
              <button type="button" class="n-btn${act(5)}" data-idx="5"><span>系统设置</span><span>设</span></button>
            </div>
          </div>
        </div>
      `;
    }

    if (themeId === 'wood') {
      return `
        <div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:22px 28px 24px">
          <div class="w-sign" style="padding:12px 44px;text-align:center">
            <div style="font-size:11px;color:#f4cb8a;letter-spacing:2px;font-weight:700">BATTLE CITY · HD-2D</div>
            <div style="font-size:42px;font-weight:900;letter-spacing:6px;text-shadow:0 3px 0 #2a1508">坦克大战</div>
          </div>
          <div class="w-board" style="width:468px;padding:18px 22px;display:flex;flex-direction:column;gap:10px">
            <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:800;color:#6c401f;padding-bottom:6px;border-bottom:2px solid rgba(110,65,32,.25)">
              <span>玩家：${name}</span><span>最高分：${hi}</span><span>${art} / ${atm}</span>
            </div>
            ${noticeHtml}
            <button type="button" class="w-btn cta${act(0)}" data-idx="0" style="padding:12px 16px;font-size:16px"><span>▶ 单人开始游戏</span><span>第 1 关</span></button>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
              <button type="button" class="w-btn${act(1)}" data-idx="1"><span>本地双人</span><span>2P</span></button>
              <button type="button" class="w-btn${act(2)}" data-idx="2"><span>联网对战</span><span>联机</span></button>
              <button type="button" class="w-btn${act(3)}" data-idx="3"><span>排行榜</span><span>TOP</span></button>
              <button type="button" class="w-btn${act(5)}" data-idx="5"><span>系统设置</span><span>4×4×4</span></button>
            </div>
            <div class="w-btn${act(4)}" data-idx="4" style="background:linear-gradient(180deg,#e4c794,#cfa86e)">
              <span style="font-size:13px">选择起始关卡</span>
              <span style="display:flex;gap:12px">
                <span data-act="stage-prev" style="cursor:pointer;padding:0 4px">◀</span>第 ${this.startStage} 关<span data-act="stage-next" style="cursor:pointer;padding:0 4px">▶</span>
              </span>
            </div>
          </div>
          <div class="w-sign" style="padding:6px 18px;font-size:12px">方向键 / 鼠标选择 · Enter 确认 · T 键换光影</div>
        </div>
      `;
    }

    // cinema
    return `
      <div style="display:flex;justify-content:space-between;padding:24px 36px 0;font-size:12px;letter-spacing:1.5px;color:rgba(255,255,255,.78)">
        <span>${name} &nbsp;/&nbsp; HI ${hi}</span>
        <span style="color:#ff5c28;font-weight:700">${art} · ${atm}</span>
      </div>
      <div style="flex:1;display:flex;flex-direction:column;justify-content:center;padding:0 48px">
        <div style="font-size:11px;letter-spacing:4px;color:#ff5c28;font-weight:700;margin-bottom:8px">BATTLE CITY // HD-2D</div>
        <div style="font-size:54px;font-weight:900;letter-spacing:8px;line-height:1.05;margin-bottom:22px">坦克大战</div>
        ${noticeHtml}
        <div style="display:flex;flex-direction:column;align-items:flex-start;gap:2px">
          <button type="button" class="c-nav-item${act(0)}" data-idx="0"><span class="c-bar"></span>单人战役</button>
          <button type="button" class="c-nav-item${act(1)}" data-idx="1"><span class="c-bar"></span>本地双人</button>
          <button type="button" class="c-nav-item${act(2)}" data-idx="2"><span class="c-bar"></span>联网对战</button>
          <button type="button" class="c-nav-item${act(3)}" data-idx="3"><span class="c-bar"></span>荣誉榜单</button>
          <div class="c-nav-item${act(4)}" data-idx="4">
            <span class="c-bar"></span>
            <span>选择关卡 · <span data-act="stage-prev" style="padding:0 4px">◀</span> 第 ${String(this.startStage).padStart(2, '0')} 关 <span data-act="stage-next" style="padding:0 4px">▶</span></span>
          </div>
          <button type="button" class="c-nav-item${act(5)}" data-idx="5"><span class="c-bar"></span>系统设置</button>
        </div>
      </div>
      <div style="padding:0 48px 24px;font-size:11.5px;letter-spacing:1.5px;color:rgba(255,255,255,.60)">
        ARROWS / 鼠标选择 &nbsp;·&nbsp; ENTER 确认 &nbsp;·&nbsp; T 切换光影
      </div>
    `;
  }

  _syncOverlay() {
    const ov = this.game.uiOverlay;
    if (!ov?.enabled) return;
    const theme = getUiThemeTokens(this.game.uiTheme);
    const hasNotice = Boolean(this.notice && this.t < 300);
    const key = `title|${this.menuIndex}|${this.startStage}|${this.game.hiScore}|${this.game.username}|${this.game.artStyle}|${this.game.atmosphere}|${hasNotice}`;
    ov.show(theme.id, key, () => this._buildOverlayHtml(theme.id), (root) => {
      root.querySelectorAll('[data-act="stage-prev"]').forEach((el) => {
        el.addEventListener('click', (e) => { e.stopPropagation(); this.menuIndex = 4; this._stepStage(-1); });
      });
      root.querySelectorAll('[data-act="stage-next"]').forEach((el) => {
        el.addEventListener('click', (e) => { e.stopPropagation(); this.menuIndex = 4; this._stepStage(1); });
      });
      root.querySelectorAll('[data-idx]').forEach((el) => {
        el.addEventListener('click', () => {
          const idx = parseInt(el.dataset.idx, 10);
          if (Number.isNaN(idx)) return;
          this.menuIndex = idx;
          if (idx === 4) {
            this._activate(4);
          } else {
            this._activate(idx);
          }
        });
      });
    });
  }

  render(ctx) {
    const frame = this.game.engine?.frame ?? this.t;
    renderLiveSceneBg(ctx, this.game, frame);
    this._syncOverlay();

    // Node 无 DOM 桩环境下保留精简 Canvas 回退绘制，真实浏览器下由 HTML 覆盖层呈现
    if (!this.game.uiOverlay?.isActive) {
      const atm = getAtmosphere(this.game.atmosphere);
      const A = this.game.assets;
      drawHd2dDivider(ctx, 56, 44, 144, atm);
      drawHd2dPanel(ctx, 42, 74, 172, 96, atm);
      const rowY = this.menuIndex >= 4 ? 141 + (this.menuIndex - 4) * 13 : 79 + this.menuIndex * 14;
      drawHd2dMenuRow(ctx, 46, rowY, 164, this.menuIndex >= 4 ? 12 : 13, atm, true, frame);
      drawHd2dDivider(ctx, 54, 137, 148, atm);
      blit(ctx, A.tanks.player0[1][(this.t >> 3) & 1], 48, rowY - 1);
    }
  }

  renderText(dctx) {
    if (this.game.uiOverlay?.isActive) return;
    const cx = LOGICAL_W / 2;
    const atm = getAtmosphere(this.game.atmosphere);
    const accent = atm.accent || '#f8c820';

    drawText(dctx, '坦克大战', cx, 13, {
      size: 24, align: 'center', color: accent, glow: '#c04010', shadow: '#221018',
    });
    drawText(dctx, `最高分 ${this.game.hiScore}`, cx, 59, {
      size: 7.5, align: 'center', color: '#f4efe6',
    });
    if (this.notice && this.t < 300) {
      drawText(dctx, this.notice, cx, 67, {
        size: 6.5, align: 'center', color: '#ff6e5e', shadow: null,
      });
    }
    const items = this.items;
    for (let i = 0; i < items.length; i++) {
      const sel = i === this.menuIndex;
      const aux = i >= 4;
      const y = aux ? 143 + (i - 4) * 13 : 81 + i * 14;
      drawText(dctx, items[i], cx + 4, y, {
        size: aux ? 8 : 9, align: 'center',
        color: sel ? accent : (aux ? '#a8a4b8' : '#e4dfd8'),
      });
    }
  }
}
