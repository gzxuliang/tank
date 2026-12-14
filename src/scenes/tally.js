// 过关结算：底层 60fps 活体 HD-2D 战地 + 4 套界面风格战报结算覆盖层（双人分列 P1/P2）
import { LOGICAL_W } from '../core/const.js';
import { getAtmosphere } from '../core/atmosphere.js';
import { getUiThemeTokens } from '../core/ui-theme.js';
import { escHtml } from '../core/ui-overlay.js';
import { renderLiveSceneBg, drawHd2dPanel, drawHd2dDivider } from '../core/hd2d-ui.js';
import { drawText } from '../core/text.js';
import { blit } from '../core/assets.js';
import { flushInputs } from '../core/input.js';
import { ENEMY_TYPES } from '../game/enemy.js';
import { LEVELS } from '../game/levels.js';
import { IntroScene } from './intro.js';
import { TitleScene } from './title.js';
import { submitScore } from '../net/leaderboard.js';

const ORDER = ['basic', 'fast', 'power', 'armor'];
const NAMES = { basic: '普通', fast: '快速', power: '火力', armor: '装甲' };
const tallySpriteUrlCache = new Map();

export class TallyScene {
  // killStats：按玩家分列的击毁数组 [{basic,fast,power,armor}, ...]
  constructor(game, stageIndex, killStats) {
    this.game = game;
    this.stageIndex = stageIndex;
    this.perPlayer = Array.isArray(killStats) ? killStats : [killStats];
    this.twoPlayer = this.perPlayer.length > 1;
    // 跳分动画按两人合计数驱动
    this.combined = {};
    for (const k of ORDER) {
      this.combined[k] = this.perPlayer.reduce((s, ks) => s + ks[k], 0);
    }
    this.t = 0;
    this.line = 0;          // 当前统计到第几类
    this.shown = [0, 0, 0, 0]; // 各类已显示数量
    this.done = false;
    this.doneTimer = 0;
    this.clearedAll = stageIndex + 1 >= LEVELS.length;
    this.retryAt = 0;
    this._domCache = null;
    this._lastSyncSig = null;
    // 通关同样上传排行榜（普通失败在 GameOverScene 上传；同 phaseId 重连不重复上传）
    const alreadySubmitted = game.net?.hasSubmittedScoreForPhase?.();
    if (this.clearedAll && game.score > 0 && !alreadySubmitted) {
      game.net?.markScoreSubmittedForPhase?.();
      submitScore({ name: game.username, score: game.score, stage: LEVELS.length, mode: game.mode, cleared: true });
    }
  }

  exit() {
    this.game.uiOverlay?.hide();
  }

  get total() {
    return ORDER.reduce((s, k) => s + this.combined[k] * ENEMY_TYPES[k].score, 0);
  }

  playerTotal(i) {
    return ORDER.reduce((s, k) => s + this.perPlayer[i][k] * ENEMY_TYPES[k].score, 0);
  }

  _advance() {
    if (this.game.net) {
      // 与结束画面一样按服务端确认重发，断线恢复后不会卡在结算画面
      if (!this.game.net.isReady() && this.t >= this.retryAt) {
        this.game.net.ready();
        this.retryAt = this.t + 30;
      }
    } else if (this.clearedAll) {
      this.game.commitHiScore(); // 通关也结算最高分
      this.game.engine.changeScene(new TitleScene(this.game));
    } else {
      this.game.engine.changeScene(new IntroScene(this.game, this.stageIndex + 1));
    }
  }

  update() {
    const input = this.game.input;
    this.t++;
    if (!this.done) {
      // 每 4 帧给当前行 +1，伴随滴答声
      if (this.line < ORDER.length && this.t % 4 === 0) {
        const key = ORDER[this.line];
        if (this.shown[this.line] < this.combined[key]) {
          this.shown[this.line]++;
          this.game.audio.hitWall();
        } else {
          this.line++;
          if (this.line >= ORDER.length) {
            this.done = true;
            this.game.audio.victory();
          }
        }
      } else if (this.line >= ORDER.length) {
        this.done = true;
      }
    } else {
      this.doneTimer++;
      if (this.doneTimer > 240 || input.pressed('start') || input.pressed('fire')) {
        this._advance();
      }
    }
    flushInputs(this.game);
  }

  _spriteDataUrl(key) {
    const styleId = this.game.artStyle || 'default';
    const cacheKey = `${styleId}:${key}`;
    if (tallySpriteUrlCache.has(cacheKey)) return tallySpriteUrlCache.get(cacheKey);
    const sprite = this.game.assets?.tanks?.[key === 'armor' ? 'armor4' : key]?.[1]?.[0];
    const url = (sprite && typeof sprite.toDataURL === 'function') ? sprite.toDataURL() : '';
    if (url) tallySpriteUrlCache.set(cacheKey, url);
    return url;
  }

  _syncOverlay() {
    const ov = this.game.uiOverlay;
    if (!ov || !ov.enabled) return;
    const tk = getUiThemeTokens(this.game.uiTheme);
    const key = `tally:${this.stageIndex}:${this.twoPlayer}:${this.clearedAll}:${this.game.artStyle}:${this.game.atmosphere}`;

    const rebuilt = ov.show(tk.id, key, () => {
      const rows = ORDER.map((k) => {
        const iconUrl = this._spriteDataUrl(k);
        const iconHtml = iconUrl
          ? `<img src="${iconUrl}" alt="" style="width:28px;height:28px;image-rendering:pixelated;flex-shrink:0;">`
          : `<span style="width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;font-weight:900;">■</span>`;
        const countCols = this.twoPlayer
          ? `<span data-tally-p1="${k}" style="min-width:44px;text-align:right;font-weight:800;font-variant-numeric:tabular-nums;">×0</span>
             <span data-tally-p2="${k}" style="min-width:44px;text-align:right;font-weight:800;font-variant-numeric:tabular-nums;">×0</span>`
          : `<span data-tally-cnt="${k}" style="min-width:56px;text-align:right;font-weight:800;font-variant-numeric:tabular-nums;">× 0</span>`;
        return `
          <div style="display:flex;align-items:center;gap:12px;padding:9px 14px;border-radius:8px;background:${tk.rowBg};border:1px solid ${tk.rowBorder};">
            ${iconHtml}
            <div style="flex:1;display:flex;align-items:baseline;gap:8px;">
              <span style="font-size:15px;font-weight:800;">${escHtml(NAMES[k])}</span>
              <span style="font-size:11px;color:${tk.muted};">${ENEMY_TYPES[k].score} PTS</span>
            </div>
            ${countCols}
            <span data-tally-pts="${k}" style="min-width:68px;text-align:right;font-size:16px;font-weight:900;color:${tk.accent};font-variant-numeric:tabular-nums;">0</span>
          </div>`;
      }).join('');

      const twoPlayerHeader = this.twoPlayer
        ? `<div style="display:flex;justify-content:flex-end;gap:12px;padding:0 14px 4px;font-size:11px;font-weight:800;color:${tk.muted};">
             <span style="min-width:44px;text-align:right;">P1</span>
             <span style="min-width:44px;text-align:right;">P2</span>
             <span style="min-width:68px;text-align:right;">得分</span>
           </div>`
        : '';

      return `
        <div class="ui-center">
          <div class="${tk.card}" style="width:520px;padding:24px 26px;display:flex;flex-direction:column;gap:14px;">
            <div style="text-align:center;">
              <div style="font-size:11px;font-weight:800;letter-spacing:2.5px;color:${tk.muted};">STAGE ${String(this.stageIndex + 1).padStart(2, '0')} CLEAR</div>
              <div style="font-size:26px;font-weight:900;margin-top:2px;">第 ${this.stageIndex + 1} 关 · 战果结算</div>
              <div data-tally-banner style="font-size:13px;font-weight:900;color:${tk.accent};margin-top:4px;min-height:18px;"></div>
            </div>
            ${twoPlayerHeader}
            <div style="display:flex;flex-direction:column;gap:8px;">
              ${rows}
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-radius:8px;background:${tk.subBg};border:1px solid ${tk.rowBorder};">
              <div style="display:flex;flex-direction:column;gap:2px;">
                <span style="font-size:12px;font-weight:800;color:${tk.muted};">本关合计战果</span>
                ${this.twoPlayer ? `<span data-tally-p1p2 style="font-size:12px;font-weight:700;">P1 0 · P2 0</span>` : ''}
              </div>
              <span data-tally-total style="font-size:24px;font-weight:900;color:${tk.accent};font-variant-numeric:tabular-nums;">统计中…</span>
            </div>
            <button type="button" class="${tk.cta}" data-action="tally-next" style="width:100%;">
              战果统计中…
            </button>
          </div>
        </div>
      `;
    }, (root) => {
      const cache = {
        p1: {}, p2: {}, cnt: {}, pts: {},
        total: root.querySelector('[data-tally-total]'),
        p1p2: root.querySelector('[data-tally-p1p2]'),
        banner: root.querySelector('[data-tally-banner]'),
        nextBtn: root.querySelector('[data-action="tally-next"]'),
      };
      for (const k of ORDER) {
        if (this.twoPlayer) {
          cache.p1[k] = root.querySelector(`[data-tally-p1="${k}"]`);
          cache.p2[k] = root.querySelector(`[data-tally-p2="${k}"]`);
        } else {
          cache.cnt[k] = root.querySelector(`[data-tally-cnt="${k}"]`);
        }
        cache.pts[k] = root.querySelector(`[data-tally-pts="${k}"]`);
      }
      this._domCache = cache;
      this._lastSyncSig = null;

      cache.nextBtn?.addEventListener('click', () => {
        if (!this.done) return;
        this.game.audio.ensure();
        this.game.audio.pause();
        this._advance();
      });
    });

    const netReady = this.game.net ? this.game.net.isReady() : false;
    const syncSig = `${this.shown.join(',')}|${this.done}|${netReady}`;
    if (!rebuilt && this._lastSyncSig === syncSig) return;
    this._lastSyncSig = syncSig;

    const cache = this._domCache;
    if (!cache) return;

    // 仅在跳分进度 / done / isReady 变化时更新已缓存的 DOM 节点
    for (let i = 0; i < ORDER.length; i++) {
      const k = ORDER[i];
      const val = this.shown[i];
      if (this.twoPlayer) {
        const p1 = Math.min(this.perPlayer[0][k], val);
        const p2 = Math.min(this.perPlayer[1][k], val - p1);
        if (cache.p1[k]) cache.p1[k].textContent = `×${p1}`;
        if (cache.p2[k]) cache.p2[k].textContent = `×${p2}`;
      } else if (cache.cnt[k]) {
        cache.cnt[k].textContent = `× ${val}`;
      }
      if (cache.pts[k]) cache.pts[k].textContent = String(val * ENEMY_TYPES[k].score);
    }
    const shownTotal = ORDER.reduce((s, k, idx) => s + this.shown[idx] * ENEMY_TYPES[k].score, 0);
    if (cache.total) cache.total.textContent = String(this.done ? this.total : shownTotal);
    if (this.twoPlayer && cache.p1p2) {
      cache.p1p2.textContent = this.done
        ? `P1 ${this.playerTotal(0)} 分 · P2 ${this.playerTotal(1)} 分`
        : '双人战绩统计中…';
    }
    if (cache.banner) {
      cache.banner.textContent = this.clearedAll && this.done ? '★ 恭喜全关通关！ ★' : '';
    }
    if (cache.nextBtn) {
      const nextLabel = !this.done
        ? '战果统计中…'
        : (this.game.net
          ? (this.clearedAll
            ? (netReady ? '等待队友确认…' : '全关通关 · 查看战果总结 (Enter)')
            : (netReady ? '等待另一位玩家准备…' : '准备下一关 (Enter)'))
          : (this.clearedAll ? '返回标题 (Enter)' : '进入下一关 (Enter)'));
      cache.nextBtn.textContent = nextLabel;
    }
  }

  render(ctx) {
    const atm = getAtmosphere(this.game.atmosphere);
    const frame = this.game.engine?.frame ?? this.t;

    renderLiveSceneBg(ctx, this.game, frame);
    this._syncOverlay();

    if (!this.game.uiOverlay?.isActive) {
      drawHd2dPanel(ctx, 22, 38, 212, 156, atm);
      drawHd2dDivider(ctx, 34, 152, 188, atm);
      const A = this.game.assets;
      for (let i = 0; i < ORDER.length; i++) {
        const y = 60 + i * 22;
        ctx.fillStyle = atm.shadow;
        ctx.fillRect(42, y - 0.5, 16, 15);
        blit(ctx, A.tanks[ORDER[i] === 'armor' ? 'armor4' : ORDER[i]][1][0], 40, y - 3);
      }
    }
  }

  renderText(dctx) {
    if (this.game.uiOverlay?.isActive) return;
    const cx = LOGICAL_W / 2;
    const atm = getAtmosphere(this.game.atmosphere);
    const accent = atm.accent || '#f8c820';

    drawText(dctx, `第 ${this.stageIndex + 1} 关 · 战果`, cx, 14, {
      size: 13.5, align: 'center', color: accent, glow: '#a06810',
    });
    if (this.clearedAll && this.done) {
      drawText(dctx, '★ 恭喜通关！ ★', cx, 42, {
        size: 9, align: 'center', color: '#ffd54a', glow: '#a06810',
      });
    }
    if (this.twoPlayer) {
      drawText(dctx, 'P1', 118, 46, { size: 7.5, color: '#f8c820', shadow: null });
      drawText(dctx, 'P2', 150, 46, { size: 7.5, color: '#68d858', shadow: null });
    }
    for (let i = 0; i < ORDER.length; i++) {
      const key = ORDER[i];
      const y = 60 + i * 22;
      drawText(dctx, NAMES[key], 68, y, { size: 9, color: '#cbc5d8', shadow: null });
      if (this.twoPlayer) {
        const p1 = Math.min(this.perPlayer[0][key], this.shown[i]);
        const p2 = Math.min(this.perPlayer[1][key], this.shown[i] - p1);
        drawText(dctx, `×${p1}`, 126, y, { size: 9, color: '#f8c820', align: 'right', shadow: null });
        drawText(dctx, `×${p2}`, 158, y, { size: 9, color: '#68d858', align: 'right', shadow: null });
      } else {
        drawText(dctx, `× ${this.shown[i]}`, 128, y, {
          size: 9, color: '#f4efe6', align: 'left', shadow: null,
        });
      }
      drawText(dctx, String(this.shown[i] * ENEMY_TYPES[key].score), 214, y, {
        size: 9, color: accent, align: 'right', shadow: null,
      });
    }
    if (this.done) {
      if (this.twoPlayer) {
        drawText(dctx, `P1 得分 ${this.playerTotal(0)}   P2 得分 ${this.playerTotal(1)}`, cx, 159, {
          size: 7.5, align: 'center', color: '#e4dfd8', shadow: null,
        });
        drawText(dctx, `本关合计  ${this.total}`, cx, 174, {
          size: 9.5, align: 'center', color: accent,
        });
      } else {
        drawText(dctx, `本关得分  ${this.total}`, cx, 166, {
          size: 10, align: 'center', color: accent,
        });
      }
      if ((this.t >> 5) % 2 === 0) {
        drawText(dctx, this.clearedAll ? 'Enter 返回标题' : 'Enter 进入下一关', cx, 202, {
          size: 7, align: 'center', color: '#b4aec4', shadow: null,
        });
      }
    }
  }
}
