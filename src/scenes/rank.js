// 排行榜：底层活体 HD-2D 战地 + 4 套 UI 风格榜单卡片（金银铜分级 + 本机玩家高亮 + 鼠键返回）
import { LOGICAL_W } from '../core/const.js';
import { getAtmosphere } from '../core/atmosphere.js';
import { getUiThemeTokens } from '../core/ui-theme.js';
import { escHtml } from '../core/ui-overlay.js';
import {
  renderLiveSceneBg, drawHd2dPanel, drawHd2dDivider, drawHd2dMenuRow,
} from '../core/hd2d-ui.js';
import { drawText } from '../core/text.js';
import { flushInputs } from '../core/input.js';
import { TitleScene } from './title.js';
import { fetchTop } from '../net/leaderboard.js';

const MEDAL_COLORS = ['#ffd54a', '#dce6f2', '#e09858'];

export class RankScene {
  constructor(game) {
    this.game = game;
    this.t = 0;
    this.status = 'loading'; // loading | ok | error
    this.list = [];
  }

  enter() {
    fetchTop(10).then((list) => {
      if (list) { this.list = list; this.status = 'ok'; }
      else this.status = 'error';
    });
  }

  exit() {
    this.game.uiOverlay?.hide();
  }

  _back() {
    this.game.engine.changeScene(new TitleScene(this.game));
  }

  update() {
    const input = this.game.input;
    this.t++;
    if (input.pressed('start') || input.pressed('fire') || input.pressed('pause')) {
      this._back();
    }
    flushInputs(this.game);
  }

  _buildOverlayHtml(T) {
    const topbar = T.id === 'nintendo' ? `
      <div class="n-topbar">
        <div style="display:flex;align-items:center;gap:8px">
          <span class="n-chip" style="background:#24b864;color:#fff">全服荣誉排行榜</span>
          <span class="n-chip">${escHtml(this.game.username || '玩家')}</span>
        </div>
        <span class="n-chip">TOP 10</span>
      </div>
    ` : '';

    let content = '';
    if (this.status === 'loading') {
      content = `<div style="padding:70px 0;text-align:center;font-size:15px;color:${T.muted};font-weight:700">正在读取服务器榜单…</div>`;
    } else if (this.status === 'error') {
      content = `
        <div style="padding:56px 0;text-align:center;display:flex;flex-direction:column;gap:8px">
          <div style="font-size:17px;font-weight:900;color:${T.accent}">排行榜暂不可用</div>
          <div style="font-size:12.5px;color:${T.muted}">服务器未开启或网络连接异常</div>
        </div>
      `;
    } else if (this.list.length === 0) {
      content = `<div style="padding:70px 0;text-align:center;font-size:15px;color:${T.muted};font-weight:700">还没有成绩，快来抢榜首！</div>`;
    } else {
      const medalStyle = (i) => {
        if (i === 0) return 'color:#d99414;font-weight:900';
        if (i === 1) return 'color:#7c8da6;font-weight:900';
        if (i === 2) return 'color:#b86b35;font-weight:900';
        return `color:${T.muted};font-weight:700`;
      };
      content = `<div style="display:flex;flex-direction:column;gap:6px">` +
        this.list.map((e, i) => {
          const self = e.name === this.game.username;
          const bg = self ? T.rowSelfBg : T.rowBg;
          const border = self ? T.accent : T.rowBorder;
          const stageText = e.cleared ? '全通关' : `第 ${e.stage} 关`;
          return `
            <div style="display:grid;grid-template-columns:48px 1fr 110px 76px;align-items:center;padding:7px 12px;border-radius:6px;background:${bg};border:1.5px solid ${border};font-weight:${self ? 800 : 600};font-size:13.5px">
              <span style="${medalStyle(i)}">#${i + 1}</span>
              <span>${escHtml(e.name)} ${self ? '<span style="font-size:11px;opacity:.85">（我）</span>' : ''}</span>
              <span style="text-align:right;font-family:Consolas,monospace;color:${T.accent};font-weight:800">${Number(e.score).toLocaleString('en-US')}</span>
              <span style="text-align:right;font-size:12px;color:${T.muted}">${stageText}</span>
            </div>
          `;
        }).join('') + `</div>`;
    }

    return `
      ${topbar}
      <div class="ui-center">
        <div class="${T.card}" style="width:640px;padding:22px 26px;display:flex;flex-direction:column;gap:12px">
          <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:10px;border-bottom:1.5px solid ${T.rowBorder}">
            <div>
              <div style="font-size:22px;font-weight:900">全服荣誉功勋榜</div>
              <div style="font-size:12px;color:${T.muted}">每位指挥官保留历史最高得分记录</div>
            </div>
            <button type="button" class="${T.btn}" data-act="back" style="padding:7px 14px;font-size:13px">← 返回主菜单</button>
          </div>
          ${content}
          <div style="text-align:center;font-size:11.5px;color:${T.muted}">按 Enter / P 或点击返回主菜单</div>
        </div>
      </div>
    `;
  }

  _syncOverlay() {
    const ov = this.game.uiOverlay;
    if (!ov?.enabled) return;
    const T = getUiThemeTokens(this.game.uiTheme);
    const listSig = this.list.map((x) => `${x.name}:${x.score}:${x.stage}:${x.cleared}`).join(',');
    const key = `rank|${this.status}|${this.game.username}|${listSig}`;
    ov.show(T.id, key, () => this._buildOverlayHtml(T), (root) => {
      root.querySelector('[data-act="back"]')?.addEventListener('click', () => this._back());
    });
  }

  render(ctx) {
    const frame = this.game.engine?.frame ?? this.t;
    renderLiveSceneBg(ctx, this.game, frame);
    this._syncOverlay();

    if (!this.game.uiOverlay?.isActive) {
      const atm = getAtmosphere(this.game.atmosphere);
      drawHd2dPanel(ctx, 20, 42, 216, 156, atm);
      drawHd2dDivider(ctx, 30, 58, 196, atm);
      if (this.status === 'ok' && this.list.length > 0) {
        for (let i = 0; i < this.list.length; i++) {
          if (this.list[i].name === this.game.username) {
            drawHd2dMenuRow(ctx, 26, 62 + i * 13, 204, 12, atm, true, frame);
          }
        }
      }
    }
  }

  renderText(dctx) {
    if (this.game.uiOverlay?.isActive) return;
    const cx = LOGICAL_W / 2;
    const atm = getAtmosphere(this.game.atmosphere);
    const accent = atm.accent || '#f8c820';

    drawText(dctx, '排 行 榜', cx, 16, {
      size: 14, align: 'center', color: accent, glow: '#a06810',
    });
    if (this.status === 'ok') {
      for (let i = 0; i < this.list.length; i++) {
        const e = this.list[i];
        const y = 64 + i * 13;
        drawText(dctx, `#${i + 1}`, 34, y, { size: 7.5, color: i < 3 ? MEDAL_COLORS[i] : '#9c96ad', shadow: null });
        drawText(dctx, e.name.slice(0, 9), 66, y, { size: 7.5, color: '#f4efe6', shadow: null });
      }
    }
  }
}
