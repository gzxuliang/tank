// 联机第 10 关全关通关胜利收口画面：不复用 GameOverScene，不重复提交排行榜
import { LOGICAL_W } from '../core/const.js';
import { getAtmosphere } from '../core/atmosphere.js';
import { getUiThemeTokens } from '../core/ui-theme.js';
import { escHtml } from '../core/ui-overlay.js';
import { renderLiveSceneBg, drawHd2dPanel, drawHd2dDivider } from '../core/hd2d-ui.js';
import { drawText } from '../core/text.js';
import { flushInputs } from '../core/input.js';
import { TitleScene } from './title.js';

export class VictoryScene {
  constructor(game, stageIndex) {
    this.game = game;
    this.stageIndex = stageIndex;
    this.t = 0;
    this.readyRequested = false;
    this.retryAt = 0;
    this.newRecord = game.commitHiScore();
  }

  enter() {
    this.game.audio.victory();
  }

  exit() {
    this.game.uiOverlay?.hide();
  }

  _returnTitle() {
    if (this.game.net) {
      this.game.net.close();
      this.game.net = null;
      this.game.mode = '1p';
    }
    this.game.engine.changeScene(new TitleScene(this.game));
  }

  _requestReady() {
    if (!this.game.net) return;
    this.readyRequested = true;
    if (!this.game.net.isReady()) {
      this.game.net.ready();
      this.retryAt = this.t + 30;
    }
  }

  update() {
    const input = this.game.input;
    this.t++;
    if (this.game.net) {
      if (input.pressed('start') || input.pressed('fire')) {
        this._requestReady();
      }
      if (this.readyRequested && !this.game.net.isReady() && this.t >= this.retryAt) {
        this.game.net.ready();
        this.retryAt = this.t + 30;
      }
      if (input.pressed('pause')) {
        this._returnTitle();
      }
    } else if (this.t > 40 && (input.pressed('start') || input.pressed('fire') || input.pressed('pause'))) {
      this._returnTitle();
    }
    flushInputs(this.game);
  }

  _syncOverlay() {
    const ov = this.game.uiOverlay;
    if (!ov || !ov.enabled) return;
    const tk = getUiThemeTokens(this.game.uiTheme);
    const isNet = !!this.game.net;
    const netReady = isNet && this.game.net.isReady();
    const key = `victory:${this.stageIndex}:${this.game.score}:${this.newRecord}:${isNet}:${netReady}:${this.readyRequested}`;

    ov.show(tk.id, key, () => {
      const actionsHtml = isNet
        ? `<div style="display:flex;gap:10px;">
             <button type="button" class="${tk.cta}" data-action="net-ready" style="flex:1;">
               ${escHtml(netReady ? '已准备，等待战友…' : (this.readyRequested ? '正在确认准备…' : '再战一轮 (Enter)'))}
             </button>
             <button type="button" class="${tk.btn}" data-action="leave-title">离开房间 (P)</button>
           </div>`
        : `<button type="button" class="${tk.cta}" data-action="return-title" style="width:100%;">
             返回标题 (Enter)
           </button>`;

      return `
        <div class="ui-center">
          <div class="${tk.card}" style="width:460px;padding:28px 30px;display:flex;flex-direction:column;gap:14px;text-align:center;">
            <div style="font-size:11px;font-weight:800;letter-spacing:3px;color:${tk.muted};">MISSION ACCOMPLISHED</div>
            <div style="font-size:38px;font-weight:900;letter-spacing:3px;color:${tk.accent};line-height:1;">VICTORY</div>
            <div style="font-size:16px;font-weight:800;">★ 恭喜全关通关！守卫基地大获全胜！ ★</div>
            <div style="display:flex;justify-content:space-around;padding:14px 12px;border-radius:8px;background:${tk.subBg};border:1px solid ${tk.rowBorder};">
              <div>
                <div style="font-size:11px;color:${tk.muted};font-weight:700;">最终总分</div>
                <div style="font-size:24px;font-weight:900;color:${tk.accent};font-variant-numeric:tabular-nums;">${this.game.score}</div>
              </div>
              <div>
                <div style="font-size:11px;color:${tk.muted};font-weight:700;">通关进度</div>
                <div style="font-size:24px;font-weight:900;">全部 ${this.stageIndex + 1} 关</div>
              </div>
            </div>
            ${this.newRecord ? `<div style="font-size:14px;font-weight:900;color:${tk.accent};">★ 刷新历史最高纪录！ ★</div>` : ''}
            <div style="font-size:12px;font-weight:700;color:${tk.muted};">通关成绩已在结算时自动登记排行榜</div>
            ${actionsHtml}
          </div>
        </div>
      `;
    }, (root) => {
      root.querySelector('[data-action="return-title"]')?.addEventListener('click', () => {
        this.game.audio.ensure();
        this.game.audio.pause();
        this._returnTitle();
      });
      root.querySelector('[data-action="leave-title"]')?.addEventListener('click', () => {
        this.game.audio.ensure();
        this.game.audio.pause();
        this._returnTitle();
      });
      root.querySelector('[data-action="net-ready"]')?.addEventListener('click', () => {
        this.game.audio.ensure();
        this.game.audio.pause();
        this._requestReady();
      });
    });
  }

  render(ctx) {
    const atm = getAtmosphere(this.game.atmosphere);
    const frame = this.game.engine?.frame ?? this.t;
    renderLiveSceneBg(ctx, this.game, frame);
    this._syncOverlay();

    if (!this.game.uiOverlay?.isActive) {
      drawHd2dPanel(ctx, 28, 78, 200, 108, atm);
      drawHd2dDivider(ctx, 44, 144, 168, atm);
    }
  }

  renderText(dctx) {
    if (this.game.uiOverlay?.isActive) return;
    const cx = LOGICAL_W / 2;
    const atm = getAtmosphere(this.game.atmosphere);
    const accent = atm.accent || '#f8c820';

    drawText(dctx, 'VICTORY', cx, 38, {
      size: 21, align: 'center', color: accent, glow: '#a06810', shadow: '#221018',
    });
    drawText(dctx, '恭喜全关通关！', cx, 92, {
      size: 10, align: 'center', color: '#ffd54a', shadow: null,
    });
    drawText(dctx, `最终总分 ${this.game.score}   全部 ${this.stageIndex + 1} 关`, cx, 122, {
      size: 8, align: 'center', color: '#f4efe6', shadow: null,
    });
    if (this.game.net) {
      const prompt = this.game.net.isReady() ? '等待另一位玩家…' :
        (this.readyRequested ? '正在确认准备状态…' : '按 Enter 再战一轮');
      drawText(dctx, prompt, cx, 162, {
        size: 7, align: 'center', color: '#8ee0ff', shadow: null,
      });
      drawText(dctx, '按 P 离开房间', cx, 174, {
        size: 5.5, align: 'center', color: '#9c96ad', shadow: null,
      });
    } else if (this.t > 60 && (this.t >> 5) % 2 === 0) {
      drawText(dctx, 'Enter 返回标题', cx, 170, {
        size: 7, align: 'center', color: '#b4aec4', shadow: null,
      });
    }
  }
}
