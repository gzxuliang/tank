// 关卡开幕：活体战地与氛围幕帘衔接 + 4 套界面风格居中章节铭牌
import { LOGICAL_W, LOGICAL_H } from '../core/const.js';
import { getArtStyle } from '../core/assets.js';
import { getAtmosphere } from '../core/atmosphere.js';
import { getUiThemeTokens } from '../core/ui-theme.js';
import { escHtml } from '../core/ui-overlay.js';
import { renderLiveSceneBg, drawHd2dPanel, drawHd2dDivider } from '../core/hd2d-ui.js';
import { drawText } from '../core/text.js';
import { flushInputs } from '../core/input.js';
import { GameScene } from './game.js';

const CLOSE_FRAMES = 20;
const HOLD_FRAMES = 60;

export class IntroScene {
  constructor(game, stageIndex) {
    this.game = game;
    this.stageIndex = stageIndex;
    this.t = 0;
    this.readyRequested = false;
    this.retryAt = 0;
  }

  enter() {
    this.game.audio.stageStart();
  }

  exit() {
    this.game.uiOverlay?.hide();
  }

  update() {
    this.t++;
    if (this.t >= CLOSE_FRAMES + HOLD_FRAMES) {
      if (this.game.net) {
        if (!this.readyRequested) this.readyRequested = true;
        if (!this.game.net.isReady() && this.t >= this.retryAt) {
          this.game.net.ready();
          this.retryAt = this.t + 30;
        }
      } else {
        this.game.engine.changeScene(new GameScene(this.game, this.stageIndex, CLOSE_FRAMES));
      }
    }
    flushInputs(this.game);
  }

  _syncOverlay() {
    const ov = this.game.uiOverlay;
    if (!ov || !ov.enabled) return;
    if (this.t <= CLOSE_FRAMES / 2) {
      ov.hide();
      return;
    }
    const tk = getUiThemeTokens(this.game.uiTheme);
    const stage = this.stageIndex + 1;
    const stageCode = String(stage).padStart(2, '0');
    const modeLabel = this.game.net ? '联机同步出击' : (this.game.mode === '2p' ? '双人协同作战' : '单人战役模式');
    const artName = getArtStyle(this.game.artStyle).name;
    const atmName = getAtmosphere(this.game.atmosphere).name;
    const key = `intro:${stage}:${modeLabel}:${artName}:${atmName}`;

    ov.show(tk.id, key, () => `
      <div class="ui-center">
        <div class="${tk.card}" style="width:420px;padding:30px 32px;text-align:center;">
          <div style="font-size:11px;font-weight:800;letter-spacing:3px;color:${tk.muted};">
            OPERATION STAGE ${stageCode}
          </div>
          <div style="font-size:38px;font-weight:900;letter-spacing:4px;margin:10px 0 6px;color:${tk.accent};">
            第 ${stage} 关
          </div>
          <div style="width:76px;height:3px;background:${tk.accent};margin:12px auto;border-radius:2px;"></div>
          <div style="font-size:14px;font-weight:800;margin-top:6px;">
            ${escHtml(modeLabel)}
          </div>
          <div style="font-size:11px;color:${tk.muted};margin-top:8px;">
            ${escHtml(artName)} · ${escHtml(atmName)}
          </div>
        </div>
      </div>
    `);
  }

  render(ctx) {
    const atm = getAtmosphere(this.game.atmosphere);
    const accent = atm.accent || '#f8c820';

    // 底层保留 60fps 活体战地，氛围幕帘从上下收拢后居中揭晓章节铭牌
    renderLiveSceneBg(ctx, this.game, this.t);

    const p = Math.min(1, this.t / CLOSE_FRAMES);
    const h = Math.round((LOGICAL_H / 2) * p);
    ctx.fillStyle = atm.sceneBg[0];
    ctx.fillRect(0, 0, LOGICAL_W, h);
    ctx.fillRect(0, LOGICAL_H - h, LOGICAL_W, h);
    if (h > 1 && h < LOGICAL_H / 2) {
      ctx.fillStyle = accent;
      ctx.fillRect(0, h - 1, LOGICAL_W, 1);
      ctx.fillRect(0, LOGICAL_H - h, LOGICAL_W, 1);
    }

    this._syncOverlay();

    if (!this.game.uiOverlay?.isActive && this.t > CLOSE_FRAMES / 2) {
      const cx = LOGICAL_W / 2, cy = LOGICAL_H / 2;
      drawHd2dPanel(ctx, cx - 64, cy - 22, 128, 44, atm);
      drawHd2dDivider(ctx, cx - 44, cy + 8, 88, atm);
    }
  }

  renderText(dctx) {
    if (this.game.uiOverlay?.isActive) return;
    if (this.t > CLOSE_FRAMES / 2) {
      const atm = getAtmosphere(this.game.atmosphere);
      const cx = LOGICAL_W / 2, cy = LOGICAL_H / 2;
      drawText(dctx, `第 ${this.stageIndex + 1} 关`, cx, cy - 14, {
        size: 13, align: 'center', color: atm.accent || '#f8c820', glow: '#784810',
      });
      drawText(dctx, `STAGE ${String(this.stageIndex + 1).padStart(2, '0')}`, cx, cy + 12, {
        size: 6, align: 'center', color: '#b4aec4', shadow: null,
      });
    }
  }
}
