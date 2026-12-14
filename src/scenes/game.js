// 战斗场景：世界编排 + HUD + 暂停 + 幕帘转场
// 单人/本地双人：直接驱动 World；联网模式由 net/session.js 接管输入与快照
import {
  LOGICAL_W, LOGICAL_H, SCALE, HUD_X, FIELD_X, FIELD_Y, FIELD_SIZE,
} from '../core/const.js';
import { getAtmosphere } from '../core/atmosphere.js';
import { getUiThemeTokens } from '../core/ui-theme.js';
import { escHtml } from '../core/ui-overlay.js';
import { drawHd2dPanel, drawHd2dDivider } from '../core/hd2d-ui.js';
import { drawText } from '../core/text.js';
import { blit, createLayer } from '../core/assets.js';
import { flushInputs } from '../core/input.js';
import { World } from '../game/world.js';
import { TallyScene } from './tally.js';
import { GameOverScene } from './gameover.js';

// 确定性伪随机数（仅用于静态地形装饰纹理，绝不影响 World 玩法随机数）
function makeVisualRand(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

// 静态背景离屏缓存（按光影氛围 ID 缓存）：外框渐变、HD-2D 草地纹理、石板古道、野花与 HUD 面板
const bgCache = new Map();
export function getBackground(atmosphereId) {
  const atm = getAtmosphere(atmosphereId);
  if (bgCache.has(atm.id)) return bgCache.get(atm.id);

  const [c, g] = createLayer(LOGICAL_W, LOGICAL_H);

  // 1. 氛围色调外框（纵向渐变）
  const bg = g.createLinearGradient(0, 0, 0, LOGICAL_H);
  bg.addColorStop(0, atm.frameTop);
  bg.addColorStop(1, atm.frameBottom);
  g.fillStyle = bg;
  g.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

  // 2. 战场地面：草地底色 + 微粒草丛纹理 + 石板古道 + 微弱野花点缀
  const fx = FIELD_X, fy = FIELD_Y, fs = FIELD_SIZE;
  g.fillStyle = atm.grass;
  g.fillRect(fx, fy, fs, fs);

  const R = makeVisualRand(9);
  for (let i = 0; i < 360; i++) {
    const x = fx + ((R() * fs) | 0);
    const y = fy + ((R() * fs) | 0);
    g.fillStyle = R() < 0.5 ? atm.grass2 : atm.grass3;
    g.fillRect(x, y, 1, 1 + (R() < 0.35 ? 1 : 0));
  }

  // 底部巡逻石板路（第 12 大行）
  for (let col = 0; col < 13; col++) {
    const px = fx + col * 16;
    const py = fy + 12 * 16;
    g.fillStyle = atm.pave;
    g.fillRect(px, py + 1, 16, 14);
    g.fillStyle = atm.pave2;
    g.fillRect(px, py + 1, 16, 1);
    g.fillRect(px + ((col * 5) % 8) + 3, py + 1, 1, 14);
    g.fillStyle = atm.paveH;
    g.fillRect(px + 2, py + 3, 4, 1);
    g.fillRect(px + 9, py + 9, 4, 1);
  }

  // 纵贯石板古道（避开基地内侧，强化纵深感）
  for (let row = 5; row <= 11; row++) {
    for (const col of [4, 8]) {
      const px = fx + col * 16;
      const py = fy + row * 16;
      g.fillStyle = atm.pave;
      g.fillRect(px + 2, py, 12, 16);
      g.fillStyle = atm.pave2;
      g.fillRect(px + 2, py + 7, 12, 1);
      g.fillStyle = atm.paveH;
      g.fillRect(px + 4, py + 2, 3, 1);
      g.fillRect(px + 8, py + 10, 3, 1);
    }
  }

  // 微弱野花点缀（避开最底行石板路）
  const F = makeVisualRand(77);
  for (let i = 0; i < 18; i++) {
    const x = fx + 2 + ((F() * (fs - 5)) | 0);
    const y = fy + 2 + ((F() * (11 * 16 - 4)) | 0);
    g.fillStyle = atm.flowers[0];
    g.fillRect(x, y, 1, 1);
    g.fillStyle = atm.flowers[1];
    g.fillRect(x + 1, y, 1, 1);
  }

  // 极淡战术网格与战场外框细线
  g.strokeStyle = 'rgba(255,255,255,0.03)';
  g.lineWidth = 0.4;
  g.beginPath();
  for (let i = 1; i < 13; i++) {
    g.moveTo(fx + i * 16, fy); g.lineTo(fx + i * 16, fy + fs);
    g.moveTo(fx, fy + i * 16); g.lineTo(fx + fs, fy + i * 16);
  }
  g.stroke();
  g.strokeStyle = atm.fieldBorder;
  g.lineWidth = 0.8;
  g.strokeRect(fx - 0.4, fy - 0.4, fs + 0.8, fs + 0.8);

  // 3. HUD 面板（比内容略宽，保证 6 位数字与图标都在框内）
  g.fillStyle = atm.hudBg;
  g.beginPath();
  g.roundRect(HUD_X - 6, 5, LOGICAL_W - HUD_X + 5, LOGICAL_H - 10, 3);
  g.fill();
  g.strokeStyle = atm.hudBorder;
  g.lineWidth = 0.6;
  g.stroke();

  bgCache.set(atm.id, c);
  return c;
}

export class GameScene {
  constructor(game, stageIndex, curtainFrames = 0) {
    this.game = game;
    this.stageIndex = stageIndex;
    this.curtain = curtainFrames; // 剩余幕帘开启帧数
    this.paused = false;
    this.world = null;
    this.session = null; // 联网镜像会话，本地模式为 null
    this.atmToastTimer = 0;
    this.atmToastName = '';
  }

  enter() {
    this.game.uiOverlay?.hide();
    this.world = new World(this.game, this.stageIndex);
    // 联网模式：两端都只做本地预测与快照渲染，完整游戏逻辑由服务器运行。
    if (this.game.net) {
      this.session = this.game.net.createGameSession(this);
    }
  }

  exit() {
    this.game.uiOverlay?.hide();
  }

  onAtmosphereChange(id) {
    this.atmToastName = getAtmosphere(id).name;
    this.atmToastTimer = 110;
  }

  onHitstop() { /* 联网权威逻辑在服务器上继续推进；浏览器无需代发快照。 */ }

  _syncOverlay() {
    const ov = this.game.uiOverlay;
    if (!ov || !ov.enabled) return;
    const reconnecting = !!(this.session && this.game.net?.status === 'reconnecting');
    if (!this.paused && !reconnecting) {
      ov.hide();
      return;
    }
    const tk = getUiThemeTokens(this.game.uiTheme);
    const canPause = !this.session || this.game.net?.slot === (this.game.net?.pauseOwner ?? 0);
    const key = `game-pause:${this.paused}:${reconnecting}:${canPause}:${this.stageIndex}`;

    ov.show(tk.id, key, () => {
      const title = reconnecting && !this.paused ? '连接中断' : '游戏暂停';
      const desc = reconnecting
        ? '网络暂时中断，正在自动重连同步进度…'
        : (canPause ? '战斗已暂停，按 P 键或点击下方按钮继续作战' : '房主已暂停游戏，请稍候…');
      const resumeBtn = (this.paused && canPause)
        ? `<button type="button" class="${tk.cta}" data-action="resume-game" style="width:100%;">继续游戏 (P)</button>`
        : '';
      return `
        <div class="ui-pause-scrim">
          <div class="${tk.card}" style="width:380px;padding:24px 26px;text-align:center;display:flex;flex-direction:column;gap:14px;">
            <div style="font-size:11px;font-weight:800;letter-spacing:2.5px;color:${tk.muted};">STAGE ${String(this.stageIndex + 1).padStart(2, '0')}</div>
            <div style="font-size:28px;font-weight:900;color:${tk.accent};">${escHtml(title)}</div>
            <div style="font-size:13px;font-weight:700;color:${tk.muted};">${escHtml(desc)}</div>
            ${resumeBtn}
          </div>
        </div>
      `;
    }, (root) => {
      root.querySelector('[data-action="resume-game"]')?.addEventListener('click', () => {
        this.game.audio.ensure();
        this.game.audio.pause();
        if (this.session) {
          // 联机等服务端广播 pause=false 后由 _syncOverlay 自然隐藏，避免提前 hide 引起闪烁
          this.game.net.togglePause();
        } else {
          this.paused = false;
          ov.hide();
        }
      });
    });
  }

  update() {
    const input = this.game.input;
    if (this.atmToastTimer > 0) this.atmToastTimer--;

    if (this.curtain > 0) {
      this.curtain--;
      flushInputs(this.game);
      return;
    }

    // 本地模式直接暂停；联网只允许当前暂停权席位请求服务器暂停，双方仍持续收发快照。
    const canPause = !this.session || this.game.net?.slot === (this.game.net?.pauseOwner ?? 0);
    if (input.pressed('pause') && canPause) {
      if (this.session) this.game.net.togglePause();
      else this.paused = !this.paused;
      this.game.audio.pause();
    }
    if (this.paused && !this.session) {
      flushInputs(this.game);
      return;
    }

    if (this.session) {
      // 联网双方流程完全相同：采样输入、本地预测、应用服务端快照。
      this.session.update();
    } else {
      this.world.update(this.game.inputs.slice(0, this.world.playerCount));
    }
    flushInputs(this.game);

    // 联网场景由服务器 phase 消息切换；本地模式沿用世界状态切换。
    if (!this.session && this.world.state === 'clear' && this.world.stateTimer <= 0) {
      // 跨关保留升级与命数（按玩家）
      this.game.playerLevels = this.world.players.map((p) => p.level);
      this.game.lives = [...this.world.lives];
      this.game.unlockStage(this.stageIndex + 2);
      this.game.engine.changeScene(new TallyScene(this.game, this.stageIndex, this.world.killStats));
    } else if (!this.session && this.world.state === 'over' && this.world.stateTimer <= 0) {
      this.game.engine.changeScene(new GameOverScene(this.game, this.stageIndex, this.world.overReason));
    }
  }

  render(ctx) {
    // 静态背景（按光影氛围 ID 离屏缓存，切换氛围时即时刷新）
    ctx.drawImage(getBackground(this.game.atmosphere), 0, 0, LOGICAL_W, LOGICAL_H);

    this.world.render(ctx);

    // ---- HUD：剩余敌坦图标（两列整体居中，奇数个时末尾图标居中）----
    const A = this.game.assets;
    const CX = HUD_X + 8; // HUD 面板水平中心
    const remaining = this.world.spawnQueue.length;
    for (let i = 0; i < remaining; i++) {
      const col = i % 2, row = Math.floor(i / 2);
      const lastOdd = i === remaining - 1 && remaining % 2 === 1;
      blit(ctx, A.enemyIcon, lastOdd ? CX - 4 : CX - 9 + col * 10, 62 + row * 10);
    }
    // 玩家命数图标（双人两行）与关卡旗帜：与文字组成行组居中
    blit(ctx, A.lifeIcon, CX - 9, this.world.playerCount > 1 ? 166 : 172);
    if (this.world.playerCount > 1) {
      blit(ctx, A.lifeIcon, CX - 9, 178);
    }
    blit(ctx, A.flagIcon, CX - 9, 196);

    // 暂停遮罩 + 主题悬浮暂停卡（或 Canvas 兜底卡片）
    const atm = getAtmosphere(this.game.atmosphere);
    this._syncOverlay();
    if (this.paused && !this.game.uiOverlay?.isActive) {
      ctx.fillStyle = 'rgba(6, 5, 14, 0.52)';
      ctx.fillRect(FIELD_X, FIELD_Y, FIELD_SIZE, FIELD_SIZE);
      const pcx = FIELD_X + FIELD_SIZE / 2;
      const pcy = FIELD_Y + FIELD_SIZE / 2;
      drawHd2dPanel(ctx, pcx - 56, pcy - 26, 112, 52, atm);
      drawHd2dDivider(ctx, pcx - 40, pcy + 4, 80, atm);
    }
    // 幕帘开启动画（与 IntroScene 氛围幕帘及细金边线无缝衔接）
    if (this.curtain > 0) {
      const p = this.curtain / 20;
      const h = Math.round((LOGICAL_H / 2) * p);
      ctx.fillStyle = atm.sceneBg[0];
      ctx.fillRect(0, 0, LOGICAL_W, h);
      ctx.fillRect(0, LOGICAL_H - h, LOGICAL_W, h);
      if (h > 1) {
        ctx.fillStyle = atm.accent || '#f8c820';
        ctx.fillRect(0, h - 1, LOGICAL_W, 1);
        ctx.fillRect(0, LOGICAL_H - h, LOGICAL_W, 1);
      }
    }
  }

  renderText(dctx) {
    const w = this.world;
    const CX = HUD_X + 8; // HUD 面板水平中心
    // 分数区：标签与数值统一按面板居中
    drawText(dctx, '得分', CX, 10, { size: 7, align: 'center', color: '#e8e8e8', shadow: null });
    drawText(dctx, String(this.game.score).padStart(6, '0'), CX, 20, {
      size: 7, align: 'center', color: '#f8c820', shadow: null,
    });
    drawText(dctx, '最高', CX, 38, { size: 7, align: 'center', color: '#e8e8e8', shadow: null });
    drawText(dctx, String(this.game.hiScore).padStart(6, '0'), CX, 48, {
      size: 7, align: 'center', color: '#f0f0f0', shadow: null,
    });

    // 命数与关卡号：图标 + 文字组成行组，整体居中
    if (w.playerCount > 1) {
      drawText(dctx, '×' + Math.max(0, w.lives[0] - 1), CX + 1, 166, {
        size: 8, color: '#f8c820', shadow: null,
      });
      drawText(dctx, '×' + Math.max(0, w.lives[1] - 1), CX + 1, 178, {
        size: 8, color: '#68d858', shadow: null,
      });
    } else {
      drawText(dctx, '×' + Math.max(0, w.lives[0] - 1), CX + 1, 172, {
        size: 8, color: '#f0f0f0', shadow: null,
      });
    }
    drawText(dctx, String(this.stageIndex + 1), CX + 1, 196, {
      size: 8, color: '#f0f0f0', shadow: null,
    });

    // 飘字
    w.renderText(dctx);

    if (!this.game.uiOverlay?.isActive) {
      if (this.paused) {
        const atm = getAtmosphere(this.game.atmosphere);
        drawText(dctx, '暂 停', FIELD_X + FIELD_SIZE / 2, FIELD_Y + FIELD_SIZE / 2 - 16, {
          size: 13, align: 'center', color: atm.accent || '#f8c820', glow: '#a06810',
        });
        drawText(dctx, '按 P 继续', FIELD_X + FIELD_SIZE / 2, FIELD_Y + FIELD_SIZE / 2 + 10, {
          size: 7, align: 'center', color: '#cbc5d8', shadow: null,
        });
      }
      if (this.session && this.game.net.status === 'reconnecting') {
        drawText(dctx, '连接中断，正在恢复…', FIELD_X + FIELD_SIZE / 2, FIELD_Y + FIELD_SIZE / 2 + 30, {
          size: 7, align: 'center', color: '#68d8f0', shadow: null,
        });
      }
    }

    // 切换光影氛围时的简短浮层提示（不挡中心视线，自动淡出）
    if (this.atmToastTimer > 0 && this.atmToastName) {
      const atm = getAtmosphere(this.game.atmosphere);
      const alpha = this.atmToastTimer < 25 ? this.atmToastTimer / 25 : 1;
      const label = `光影 · ${this.atmToastName}`;
      dctx.save();
      dctx.globalAlpha = alpha;
      const bw = 72 * SCALE, bh = 12 * SCALE;
      const bx = (FIELD_X + FIELD_SIZE - 3) * SCALE - bw;
      const by = (FIELD_Y + 3) * SCALE;
      dctx.fillStyle = 'rgba(12, 10, 22, 0.72)';
      dctx.beginPath();
      dctx.roundRect(bx, by, bw, bh, 3 * SCALE);
      dctx.fill();
      dctx.strokeStyle = atm.fieldBorder;
      dctx.lineWidth = SCALE * 0.5;
      dctx.stroke();
      dctx.restore();
      dctx.save();
      dctx.globalAlpha = alpha;
      drawText(dctx, label, FIELD_X + FIELD_SIZE - 7, FIELD_Y + 5.5, {
        size: 6, align: 'right', color: atm.accent || '#f8c820', shadow: null,
      });
      dctx.restore();
    }
  }
}
