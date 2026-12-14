// 游戏结束：暗红余烬活体 HD-2D 战地 + 4 套界面风格战损结算覆盖层（支持鼠键双控）
import { LOGICAL_W } from '../core/const.js';
import { getAtmosphere } from '../core/atmosphere.js';
import { getUiThemeTokens } from '../core/ui-theme.js';
import { escHtml } from '../core/ui-overlay.js';
import { renderLiveSceneBg, drawHd2dPanel, drawHd2dDivider, drawGlowSprite } from '../core/hd2d-ui.js';
import { drawText } from '../core/text.js';
import { blit } from '../core/assets.js';
import { flushInputs } from '../core/input.js';
import { TitleScene } from './title.js';
import { submitScore } from '../net/leaderboard.js';

const baseDeadUrlCache = new Map();

function getBaseDeadDataUrl(game) {
  const styleId = game.artStyle || 'default';
  if (baseDeadUrlCache.has(styleId)) return baseDeadUrlCache.get(styleId);
  const sprite = game.assets?.baseDead;
  const url = (sprite && typeof sprite.toDataURL === 'function') ? sprite.toDataURL() : '';
  if (url) baseDeadUrlCache.set(styleId, url);
  return url;
}

export class GameOverScene {
  constructor(game, stageIndex, reason) {
    this.game = game;
    this.stageIndex = stageIndex;
    this.reason = reason; // 'tank' | 'base'
    this.t = 0;
    this.readyRequested = false;
    this.retryAt = 0;
    this.newRecord = game.commitHiScore();
    // 上传排行榜（每个名字保留最佳成绩；失败仅影响提示行；同 phaseId 重连不重复提交）
    this.upload = null;      // null(不上传) | sending | ok | fail | skipped
    this.uploadRank = null;
    this.uploadImproved = false;
    const alreadySubmitted = game.net?.hasSubmittedScoreForPhase?.();
    if (game.score > 0 && !alreadySubmitted) {
      game.net?.markScoreSubmittedForPhase?.();
      this.upload = 'sending';
      submitScore({
        name: game.username, score: game.score,
        stage: stageIndex + 1, mode: game.mode, cleared: false,
      }).then((r) => {
        if (r) { this.upload = 'ok'; this.uploadRank = r.rank; this.uploadImproved = !!r.improved; }
        else this.upload = 'fail';
      });
    } else if (alreadySubmitted) {
      this.upload = 'skipped';
    }
  }

  exit() {
    this.game.uiOverlay?.hide();
  }

  _returnTitle() {
    this._leaveNet();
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
      // 结束画面一出现就接受确认，不能因为下落动画而吞掉第一次回车。
      if (input.pressed('start') || input.pressed('fire')) {
        this.readyRequested = true;
      }
      // 未收到服务端确认时每半秒补发一次，断线恢复后不会卡在“等待”状态。
      if (this.readyRequested && !this.game.net.isReady() && this.t >= this.retryAt) {
        this.game.net.ready();
        this.retryAt = this.t + 30;
      }
      // 联机结束时保留房间，双方确认后由服务器重新开始当前关卡。
      if (input.pressed('pause')) {
        this._returnTitle();
      }
      flushInputs(this.game);
      return;
    }
    if (this.t > 40 && (input.pressed('start') || input.pressed('fire'))) {
      this._returnTitle();
    }
    // 超时自动返回标题
    if (this.t > 60 * 12) {
      this._returnTitle();
    }
    flushInputs(this.game);
  }

  _leaveNet() {
    if (!this.game.net) return;
    this.game.net.close();
    this.game.net = null;
    this.game.mode = '1p';
  }

  _uploadHint() {
    if (this.upload === 'sending') return { text: '排行榜成绩上传中…', color: null };
    if (this.upload === 'ok') {
      if (this.uploadRank && this.uploadImproved) return { text: `已刷新个人最佳 · 榜单第 ${this.uploadRank} 名`, color: '#1b7a43' };
      if (this.uploadRank) return { text: `未刷新个人最佳（当前第 ${this.uploadRank} 名）`, color: null };
      return { text: '未进入榜单前 100 名', color: null };
    }
    if (this.upload === 'fail') return { text: '排行榜上传失败', color: '#c43a2b' };
    if (this.upload === 'skipped') return { text: '已记录本局成绩（重连不重复上传）', color: null };
    return { text: '本次得分为 0，未上传排行榜', color: null };
  }

  _syncOverlay() {
    const ov = this.game.uiOverlay;
    if (!ov || !ov.enabled) return;
    const tk = getUiThemeTokens(this.game.uiTheme);
    const isNet = !!this.game.net;
    const netReady = isNet && this.game.net.isReady();
    const hint = this._uploadHint();
    const key = `gameover:${this.stageIndex}:${this.reason}:${this.game.score}:${this.newRecord}:${this.upload}:${this.uploadRank}:${this.uploadImproved}:${isNet}:${netReady}:${this.readyRequested}:${this.game.artStyle}`;

    ov.show(tk.id, key, () => {
      const reasonText = this.reason === 'base' ? '基地司令部被摧毁！' : '己方坦克全灭！';
      const baseDeadUrl = this.reason === 'base' ? getBaseDeadDataUrl(this.game) : '';
      const iconHtml = baseDeadUrl
        ? `<img src="${baseDeadUrl}" alt="" style="width:36px;height:36px;image-rendering:pixelated;">`
        : '';
      const actionsHtml = isNet
        ? `<div style="display:flex;gap:10px;">
             <button type="button" class="${tk.cta}" data-action="net-ready" style="flex:1;">
               ${escHtml(netReady ? '已准备，等待对手…' : (this.readyRequested ? '正在确认准备…' : '准备重来 (Enter)'))}
             </button>
             <button type="button" class="${tk.btn}" data-action="leave-title">离开房间 (P)</button>
           </div>`
        : `<button type="button" class="${tk.cta}" data-action="return-title" style="width:100%;">
             返回标题 (Enter)
           </button>`;

      return `
        <div class="ui-center">
          <div class="${tk.card}" style="width:460px;padding:28px 30px;display:flex;flex-direction:column;gap:14px;text-align:center;">
            <div style="font-size:11px;font-weight:800;letter-spacing:3px;color:${tk.muted};">BATTLE TERMINATED</div>
            <div style="font-size:38px;font-weight:900;letter-spacing:3px;color:${tk.accent};line-height:1;">GAME OVER</div>
            <div style="display:flex;align-items:center;justify-content:center;gap:10px;font-size:16px;font-weight:800;">
              ${iconHtml}
              <span>${escHtml(reasonText)}</span>
            </div>
            <div style="display:flex;justify-content:space-around;padding:14px 12px;border-radius:8px;background:${tk.subBg};border:1px solid ${tk.rowBorder};">
              <div>
                <div style="font-size:11px;color:${tk.muted};font-weight:700;">本局得分</div>
                <div style="font-size:24px;font-weight:900;color:${tk.accent};font-variant-numeric:tabular-nums;">${this.game.score}</div>
              </div>
              <div>
                <div style="font-size:11px;color:${tk.muted};font-weight:700;">到达关卡</div>
                <div style="font-size:24px;font-weight:900;">第 ${this.stageIndex + 1} 关</div>
              </div>
            </div>
            ${this.newRecord ? `<div style="font-size:14px;font-weight:900;color:${tk.accent};">★ 刷新历史最高纪录！ ★</div>` : ''}
            <div style="font-size:12px;font-weight:700;color:${hint.color || tk.muted};">${escHtml(hint.text)}</div>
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

    renderLiveSceneBg(ctx, this.game, frame, {
      tint: 'rgba(68, 12, 18, 0.34)',
      embers: true,
    });
    this._syncOverlay();

    if (!this.game.uiOverlay?.isActive) {
      if (this.t > 34) {
        drawHd2dPanel(ctx, 28, 86, 200, 102, atm, { border: '#e06048' });
        drawHd2dDivider(ctx, 44, 152, 168, atm);
      }

      if (this.reason === 'base') {
        const rx = LOGICAL_W / 2 - 8;
        const ry = 114;
        ctx.fillStyle = atm.shadow;
        ctx.fillRect(rx + 2, ry + 2.5, 16, 15);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const pulse = 0.8 + 0.2 * Math.sin(frame * 0.1);
        drawGlowSprite(ctx, 'emberBase', rx + 8, ry + 10, 16, 0.38 * pulse);
        ctx.restore();
        blit(ctx, this.game.assets.baseDead, rx, ry);
      }
    }
  }

  renderText(dctx) {
    if (this.game.uiOverlay?.isActive) return;
    const cx = LOGICAL_W / 2;
    const atm = getAtmosphere(this.game.atmosphere);
    const accent = atm.accent || '#f8c820';

    const p = Math.min(1, this.t / 30);
    const y = -20 + (48 + 20) * (p * p);
    drawText(dctx, 'GAME OVER', cx, y, {
      size: 21, align: 'center', color: '#ff5644', glow: '#801010', shadow: '#26080a',
    });
    if (this.t > 34) {
      drawText(dctx, this.reason === 'base' ? '基地被摧毁！' : '坦克全灭！', cx, 96, {
        size: 9, align: 'center', color: '#e4dfd8', shadow: null,
      });
      drawText(dctx, `得分 ${this.game.score}   到达第 ${this.stageIndex + 1} 关`, cx, 136, {
        size: 8, align: 'center', color: '#f4efe6', shadow: null,
      });
      if (this.newRecord && (this.t >> 4) % 2 === 0) {
        drawText(dctx, '★ 新纪录 ★', cx, 157, {
          size: 9.5, align: 'center', color: accent, glow: '#a06810', shadow: null,
        });
      }
      if (this.upload === 'sending') {
        drawText(dctx, '排行榜上传中…', cx, 172, { size: 6.5, align: 'center', color: '#9c96ad', shadow: null });
      } else if (this.upload === 'ok') {
        const msg = this.uploadRank && this.uploadImproved ? `已上榜：第 ${this.uploadRank} 名`
          : this.uploadRank ? '未刷新个人最佳'
          : '未进榜单前 100 名';
        drawText(dctx, msg, cx, 172, { size: 6.5, align: 'center', color: this.uploadImproved ? '#8ee0ff' : '#9c96ad', shadow: null });
      } else if (this.upload === 'fail') {
        drawText(dctx, '排行榜上传失败', cx, 172, { size: 6.5, align: 'center', color: '#ff6e5e', shadow: null });
      }
      if (this.game.net) {
        const prompt = this.game.net.isReady() ? '等待另一位玩家…' :
          (this.readyRequested ? '正在确认准备状态…' : '按 Enter 准备重来');
        drawText(dctx, prompt, cx, 194, {
          size: 7, align: 'center', color: '#8ee0ff', shadow: null,
        });
        drawText(dctx, '按 P 离开房间', cx, 206, {
          size: 5.5, align: 'center', color: '#9c96ad', shadow: null,
        });
      } else if (this.t > 60 && (this.t >> 5) % 2 === 0) {
        drawText(dctx, 'Enter 返回标题', cx, 198, {
          size: 7, align: 'center', color: '#b4aec4', shadow: null,
        });
      }
    }
  }
}
