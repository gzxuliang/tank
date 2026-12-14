// 世界状态：实体管理、生成调度、胜负判定、全局效果计时
// 支持单人/双人：玩家以 players[] 管理，命数与击毁统计按人独立
import {
  PLAYER_SPAWN, PLAYER2_SPAWN, ENEMY_SPAWNS, TILE, MAX_ON_FIELD,
  FREEZE_TIME, SHOVEL_TIME, SHOVEL_BLINK_TIME, POWERUP_SCORE,
  FIELD_X, FIELD_Y, FIELD_SIZE, STUN_TIME, T, MUSHROOM_RATE,
  DIR_DX, DIR_DY,
} from '../core/const.js';
import { getAtmosphere } from '../core/atmosphere.js';
import { TileMap } from './tilemap.js';
import { Player } from './player.js';
import { Enemy } from './enemy.js';
import { Bullet } from './bullet.js';
import { PowerUp, POWERUP_TYPES } from './powerup.js';
import { ParticleSystem } from '../fx/particles.js';
import { Explosion, Shake } from '../fx/effects.js';
import { FloatText } from '../fx/floattext.js';
import { buildSpawnQueue, LEVELS } from './levels.js';

const SCORE_COLORS = { basic: '#f0f0f0', fast: '#68d8f0', power: '#78d8c0', armor: '#f0a048' };
const SPAWNS = [PLAYER_SPAWN, PLAYER2_SPAWN];

// 道具效果名称（拾取飘字；联机经 fxEvents 快照同步给远端，见 sync.js 的 'ft' 分支）
const POWERUP_LABEL = {
  star: ['升级!', '#ffe040'],
  helmet: ['护盾!', '#68d8f0'],
  grenade: ['全灭!', '#f8a028'],
  life: ['+1UP', '#68d858'],
  shovel: ['钢墙!', '#e8e8e8'],
  clock: ['冻结!', '#68d8f0'],
  mushroom: ['变大!', '#f06858'],
};

export class World {
  constructor(game, stageIndex) {
    this.game = game;             // {assets, audio, engine, addScore, mode}
    this.stageIndex = stageIndex;
    this.rand = Math.random;

    this.tilemap = new TileMap();
    this.tilemap.loadLevel(LEVELS[stageIndex % LEVELS.length]);
    this.tilemap.fortify(false);  // 自动补齐基地砖墙保护圈

    // 模式与玩家（1p / 2p / net 均为合作守基地）
    this.mode = game.mode || '1p';
    this.playerCount = this.mode === '1p' ? 1 : 2;
    this.nextId = 1;              // 实体自增 id（联网快照对应用）
    this.players = [];
    for (let i = 0; i < this.playerCount; i++) {
      const sp = SPAWNS[i];
      const p = new Player(sp.tx * TILE, sp.ty * TILE, i);
      p.id = this.nextId++;
      // 跨关保留升级等级（仿原版）
      p.level = (this.game.playerLevels && this.game.playerLevels[i]) || 0;
      p._applyLevel();
      this.players.push(p);
    }
    // 命数按人独立（FC 原版规则）
    this.lives = [];
    for (let i = 0; i < this.playerCount; i++) {
      const saved = this.game.lives && this.game.lives[i];
      this.lives.push(saved != null ? saved : 3);
    }
    this.respawnTimers = this.players.map(() => 0);

    this.enemies = [];
    this.bullets = [];
    this.powerups = [];
    this.explosions = [];
    this.particles = new ParticleSystem();
    this.floatTexts = [];
    this.shake = new Shake();
    this.fxEvents = [];           // 本帧视觉事件队列（联网快照用，主机取走后清空）

    this.spawnQueue = buildSpawnQueue(stageIndex);
    this.spawnTimer = 90;         // 开场稍缓再出怪
    this.spawnPointIdx = 0;

    // 击毁统计按玩家分列
    this.killStats = this.players.map(() => ({ basic: 0, fast: 0, power: 0, armor: 0 }));
    this.freezeTimer = 0;
    this.shovelTimer = 0;

    this.state = 'playing';       // playing | clear | over
    this.overReason = null;       // 'tank' | 'base'
    this.stateTimer = 0;
    this.lastShake = { x: 0, y: 0 };
    // 敌人位置环形历史（联网子弹延迟补偿：判定使用玩家看到的服务端帧）
    this.enemyHistory = new Array(120).fill(null);
    this.externalPlayerControl = false; // 服务端权威模式：玩家操作由带序号的命令单独执行
  }

  get audio() { return this.game.audio; }

  // 兼容旧引用：P1 别名（players[0]）
  get player() { return this.players[0]; }

  // 距 (x,y) 最近的存活玩家（敌人 AI 瞄准用）
  nearestAlivePlayer(x, y) {
    let best = null, bd = Infinity;
    for (const p of this.players) {
      if (!p.alive || p.spawnTimer > 0) continue;
      const d = Math.abs(p.x - x) + Math.abs(p.y - y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // ---- 主更新 ----
  // inputs：与 players 对齐的输入数组（单人传 [input]，双人传 [input1, input2]）
  update(inputs) {
    // 敌人位置历史（延迟补偿用）：按服务端帧号记录，保留约 2 秒
    const hf = this.game.engine.frame;
    this.enemyHistory[hf % this.enemyHistory.length] = {
      hf,
      enemies: this.enemies.map((e) => ({ id: e.id, x: e.x, y: e.y })),
    };

    // 结算/结束状态：仅更新视觉残留
    if (this.state !== 'playing') {
      this.stateTimer--;
      this._updateFx();
      return;
    }

    // 冻结计时
    if (this.freezeTimer > 0) {
      this.freezeTimer--;
      if (this.freezeTimer === 0) {
        for (const e of this.enemies) e.frozen = false;
      }
    }
    // 铁锹计时（最后闪烁预警）
    if (this.shovelTimer > 0) {
      this.shovelTimer--;
      if (this.shovelTimer === 0) {
        this.tilemap.fortify(false, (tx, ty) => this._fortifyCellOccupied(tx, ty));
      } else if (this.shovelTimer < SHOVEL_BLINK_TIME) {
        this.tilemap.fortify((this.shovelTimer >> 4) % 2 === 0, (tx, ty) => this._fortifyCellOccupied(tx, ty));
      }
    }
    // 被坦克压住而暂缓的围墙格子：坦克开走后补回
    this.tilemap.retryFortify((tx, ty) => this._fortifyCellOccupied(tx, ty));

    this._updateSpawning();

    // 玩家（各自独立更新/重生）
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (p.alive) {
        if (this.externalPlayerControl) p.tickTimers();
        else p.update(this, inputs[i]);
      } else if (this.respawnTimers[i] > 0) {
        this.respawnTimers[i]--;
        if (this.respawnTimers[i] === 0 && this.lives[i] > 0) {
          const sp = SPAWNS[i];
          const sx = sp.tx * TILE, sy = sp.ty * TILE;
          const onSpawn = (t) =>
            t.alive && sx < t.x + t.w && sx + 16 > t.x && sy < t.y + t.h && sy + 16 > t.y;
          // 出生点被敌坦占用：直接压杀（仿 FC 原版），否则重生玩家会与其重叠卡死
          for (const e of this.enemies) {
            if (!onSpawn(e)) continue;
            e.alive = false;
            const c = e.center();
            this.explosions.push(new Explosion(c.x, c.y, true));
            this.fxEvents.push({ k: 'ex', x: c.x, y: c.y, big: true });
            this.audio.explodeBig();
          }
          // 另一名玩家占着出生点则稍后重试
          if (this.players.some(onSpawn)) {
            this.respawnTimers[i] = 30;
          } else {
            p.respawn(sx, sy);
            this.audio.respawn();
          }
        }
      }
    }

    // 敌方
    for (const e of this.enemies) e.update(this);
    this.enemies = this.enemies.filter((e) => e.alive);

    // 子弹
    for (const b of this.bullets) b.update(this);
    this._cancelOpposingBullets();
    this.bullets = this.bullets.filter((b) => b.alive);

    // 道具
    for (const p of this.powerups) p.update();
    for (const pl of this.players) {
      if (!pl.alive || pl.spawnTimer > 0) continue;
      for (const p of this.powerups) {
        if (p.alive && p.overlaps(pl)) {
          p.alive = false;
          this._applyPowerup(p, pl);
        }
      }
    }
    this.powerups = this.powerups.filter((p) => p.alive);

    this._updateFx();

    // 过关判定：出击队列清空、场上无敌、至少一人存活
    if (this.spawnQueue.length === 0 && this.enemies.length === 0 &&
        this.players.some((p) => p.alive)) {
      this.state = 'clear';
      this.stateTimer = 120;
      this.audio.victory();
    }
  }

  _updateFx() {
    for (const ex of this.explosions) ex.update();
    this.explosions = this.explosions.filter((e) => e.alive);
    this.particles.update();
    for (const f of this.floatTexts) f.update();
    this.floatTexts = this.floatTexts.filter((f) => f.alive);
    this.shake.update();
  }

  // ---- 敌方生成 ----
  _updateSpawning() {
    if (this.spawnQueue.length === 0) return;
    const active = this.enemies.filter((e) => e.alive).length;
    if (active >= MAX_ON_FIELD) return;
    this.spawnTimer--;
    if (this.spawnTimer > 0) return;

    // 轮换三个出生点，被占用则稍后重试
    for (let i = 0; i < ENEMY_SPAWNS.length; i++) {
      const sp = ENEMY_SPAWNS[(this.spawnPointIdx + i) % ENEMY_SPAWNS.length];
      const x = sp.tx * TILE, y = sp.ty * TILE;
      if (!this.tankBlocked(null, x, y, 16, 16)) {
        const next = this.spawnQueue.shift();
        const enemy = new Enemy(x, y, next.type, next.hasPowerup, this.rand);
        enemy.id = this.nextId++;
        if (this.freezeTimer > 0) enemy.frozen = true; // 冻结期间出生同样被冻结
        this.enemies.push(enemy);
        this.spawnPointIdx = (this.spawnPointIdx + i + 1) % ENEMY_SPAWNS.length;
        this.spawnTimer = 150;
        return;
      }
    }
    this.spawnTimer = 30;
  }

  // ---- 碰撞辅助 ----
  tankBlocked(self, x, y, w, h) {
    const test = (t) =>
      t !== self && t.alive &&
      x < t.x + t.w && x + w > t.x && y < t.y + t.h && y + h > t.y;
    if (this.players.some(test)) return true;
    return this.enemies.some(test);
  }

  // 基地围墙小格是否被存活坦克占用（铁锹恢复墙时避让，防止把坦克嵌进墙里）
  _fortifyCellOccupied(tx, ty) {
    return this.tankBlocked(null, tx * TILE, ty * TILE, TILE, TILE);
  }

  // 指定主机帧的敌人位置（延迟补偿判定用）；历史缺失（帧未记录）返回 null
  enemyPosAt(frame, id) {
    const h = this.enemyHistory[((frame % this.enemyHistory.length) + this.enemyHistory.length) % this.enemyHistory.length];
    if (!h || h.hf !== frame) return null;
    const e = h.enemies.find((x) => x.id === id);
    return e || null;
  }

  spawnBullet(tank) {
    const b = new Bullet(tank);
    b.id = this.nextId++;
    b.ownerId = tank.id;
    b.bornHf = this.game.engine.frame; // 生成时的服务端帧号
    // 联网开火命令与移动命令一起执行，权威子弹据此和本地预测子弹对应。
    if (tank.isPlayer && this.pendingPlayerFire && this.pendingPlayerFire.slot === tank.slot) {
      b.clientFireSeq = this.pendingPlayerFire.fireSeq;
      b.clientFireEpoch = this.pendingPlayerFire.fireEpoch;
      b.clientViewHf = this.pendingPlayerFire.viewHf;
      b.rewindStartHf = this.pendingPlayerFire.viewHf;
      b.ageFrames = 0;
    }
    this.bullets.push(b);
    // 炮口火光
    const m = tank.muzzle();
    this.particles.burst(m.x, m.y, { count: 4, colors: ['#fff8d0', '#ffd870', '#ffb040'], speed: 0.9, life: 7 });
  }

  // 对向子弹互相抵消
  _cancelOpposingBullets() {
    const pb = this.bullets.filter((b) => b.alive && b.isPlayerBullet);
    const eb = this.bullets.filter((b) => b.alive && !b.isPlayerBullet);
    for (const a of pb) {
      for (const b of eb) {
        if (!b.alive) continue;
        if (Math.abs(a.x - b.x) < 4 && Math.abs(a.y - b.y) < 4) {
          a.alive = false; b.alive = false;
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          if (a.big) {
            // 导弹与敌弹相撞同样引爆
            this.shellBlast({ x: mx, y: my, power: Math.max(a.power, b.power), owner: a.owner });
          } else {
            this.explosions.push(new Explosion(mx, my, false));
            this.fxEvents.push({ k: 'ex', x: mx, y: my, big: false });
            this.audio.hitWall();
          }
          break;
        }
      }
    }
  }

  // ---- 命中处理 ----
  bulletExplode(bullet, big) {
    bullet.alive = false;
    this.explosions.push(new Explosion(bullet.x, bullet.y, big));
    this.fxEvents.push({ k: 'ex', x: bullet.x, y: bullet.y, big });
    this.particles.spark(bullet.x, bullet.y);
  }

  // 导弹爆炸：3×3 砖墙粉碎 + 半径内敌坦溅射（2 点伤害），威力远超普通子弹
  // 基地不在范围判定内（防友军导弹误炸老家直接判负）；钢墙只有三星火力才破
  shellBlast(bullet) {
    bullet.alive = false;
    const cx = bullet.x, cy = bullet.y;
    const tm = this.tilemap;
    let smashed = 0;
    for (let ty = Math.floor((cy - 12) / TILE); ty <= Math.floor((cy + 12) / TILE); ty++) {
      for (let tx = Math.floor((cx - 12) / TILE); tx <= Math.floor((cx + 12) / TILE); tx++) {
        if (!tm.inMap(tx, ty)) continue;
        const i = tm.idx(tx, ty);
        if (tm.cells[i] === T.BRICK && tm.brickMask[i] !== 0) {
          tm.brickMask[i] = 0; tm.cells[i] = T.EMPTY; tm._dirty = true; smashed++;
        } else if (tm.cells[i] === T.STEEL && bullet.power >= 3) {
          tm.cells[i] = T.EMPTY; tm._dirty = true; smashed++;
        }
      }
    }
    // 半径内敌坦溅射（直击的敌方已被 bullet._collide 先行结算）
    const radius = 28;
    for (const e of this.enemies) {
      if (!e.alive || e.spawnTimer > 0) continue;
      const ex = e.x + e.w / 2, ey = e.y + e.h / 2;
      if ((ex - cx) * (ex - cx) + (ey - cy) * (ey - cy) > radius * radius) continue;
      this.enemyHit(e, bullet, 2);
    }
    // 特效：大爆炸 + 震屏 + 顿帧
    this.explosions.push(new Explosion(cx, cy, true));
    this.fxEvents.push({ k: 'ex', x: cx, y: cy, big: true });
    this.particles.burst(cx, cy, { count: 22, colors: ['#fff0c0', '#ffb040', '#e86818', '#5a5a5a'], speed: 2.6, life: 40 });
    this.shake.add(5, 30);
    this.game.engine.addHitstop(4);
    this.audio.explodeBig();
    if (smashed > 0) this.audio.hitWall();
  }

  enemyHit(e, bullet, dmg = 1) {
    const killed = e.hit(this, dmg);
    if (!killed) return;
    // 击杀归属：玩家子弹按射手 slot 记账，其余（流弹）归 P1
    const slot = bullet && bullet.owner && bullet.owner.isPlayer ? bullet.owner.slot : 0;
    const c = e.center();
    this.game.addScore(e.score);
    this.killStats[slot][e.type]++;
    this.floatTexts.push(new FloatText(c.x, c.y, '+' + e.score, SCORE_COLORS[e.type]));
    this.fxEvents.push({ k: 'ft', x: c.x, y: c.y, text: '+' + e.score, color: SCORE_COLORS[e.type] });
    this.explosions.push(new Explosion(c.x, c.y, true));
    this.fxEvents.push({ k: 'ex', x: c.x, y: c.y, big: true });
    this.particles.burst(c.x, c.y);
    this.shake.add(2, 10);
    this.game.engine.addHitstop(3);
    this.audio.explodeBig();
    if (e.hasPowerup) this._dropPowerup();
  }

  playerHit(bullet, p) {
    if (p.shieldTimer > 0) {
      this.particles.spark(bullet.x, bullet.y);
      return;
    }
    // 合作误伤：队友子弹只定身不致死（FC 原版规则），命数与等级不受影响
    if (bullet.owner && bullet.owner.isPlayer) {
      p.stunTimer = STUN_TIME;
      p.hitFlash = 8;
      p.moving = false;
      p.slideTimer = 0;
      this.particles.spark(bullet.x, bullet.y);
      this.audio.hitTank();
      return;
    }
    // 巨型坦克被敌方击中：缩回普通大小而不是阵亡（马力欧蘑菇规则）
    if (p.giant) {
      p.shrinkFromGiant();
      this.particles.spark(bullet.x, bullet.y);
      this.audio.hitTank();
      return;
    }
    const i = p.slot;
    const c = p.center();
    p.die(this);
    this.lives[i]--;
    this.explosions.push(new Explosion(c.x, c.y, true));
    this.fxEvents.push({ k: 'ex', x: c.x, y: c.y, big: true });
    this.particles.burst(c.x, c.y, { count: 18 });
    this.shake.add(4, 25);
    this.game.engine.addHitstop(5);
    this.audio.explodeBig();
    if (this.lives[i] > 0) {
      this.respawnTimers[i] = 70;
    }
    // 所有玩家都阵亡且无余命才判负（一人倒下另一人继续战斗）
    const canContinue = this.players.some(
      (pl, idx) => pl.alive || this.lives[idx] > 0 || this.respawnTimers[idx] > 0
    );
    if (!canContinue) {
      this.state = 'over';
      this.overReason = 'tank';
      this.stateTimer = 160;
      this.audio.gameOver();
    }
  }

  baseDestroyed() {
    if (this.state !== 'playing') return;
    const b = this.tilemap.baseRect();
    const cx = b.x - FIELD_X + b.w / 2, cy = b.y - FIELD_Y + b.h / 2;
    this.explosions.push(new Explosion(cx, cy, true));
    this.fxEvents.push({ k: 'ex', x: cx, y: cy, big: true });
    this.particles.burst(cx, cy, { count: 24, speed: 2.2, life: 45 });
    this.shake.add(5, 45);
    this.game.engine.addHitstop(8);
    this.audio.explodeBig();
    this.audio.gameOver();
    this.state = 'over';
    this.overReason = 'base';
    this.stateTimer = 180;
  }

  // ---- 道具 ----
  _dropPowerup() {
    this.powerups = []; // 场上只保留一个道具（仿原版）
    // 蘑菇（变大）掉率低于其他道具，其余六种均分剩余概率
    const type = this.rand() < MUSHROOM_RATE ? 'mushroom'
      : POWERUP_TYPES[Math.floor(this.rand() * POWERUP_TYPES.length)];
    const pos = this.tilemap.randomEmptySpot(this.rand);
    const pu = new PowerUp(pos.x, pos.y, type);
    pu.id = this.nextId++;
    this.powerups.push(pu);
    this.audio.powerupSpawn();
  }

  _applyPowerup(p, player) {
    const slot = player.slot;
    this.game.addScore(POWERUP_SCORE);
    this.floatTexts.push(new FloatText(p.x + 8, p.y, '+' + POWERUP_SCORE, '#f8c820'));
    this.fxEvents.push({ k: 'ft', x: p.x + 8, y: p.y, text: '+' + POWERUP_SCORE, color: '#f8c820' });
    // 拾取时额外飘出效果名称，一眼认出吃到了什么
    const [label, labelColor] = POWERUP_LABEL[p.type];
    this.floatTexts.push(new FloatText(p.x + 8, p.y - 8, label, labelColor));
    this.fxEvents.push({ k: 'ft', x: p.x + 8, y: p.y - 8, text: label, color: labelColor });
    this.audio.powerupPick();
    switch (p.type) {
      case 'star':
        player.upgrade();
        break;
      case 'helmet':
        player.giveShield();
        break;
      case 'grenade': {
        this.audio.grenade();
        this.shake.add(4, 30);
        for (const e of this.enemies) {
          if (!e.alive) continue;
          e.alive = false;
          this.game.addScore(e.score);
          this.killStats[slot][e.type]++;
          const ec = e.center();
          this.explosions.push(new Explosion(ec.x, ec.y, true));
          this.fxEvents.push({ k: 'ex', x: ec.x, y: ec.y, big: true });
          this.particles.burst(ec.x, ec.y);
        }
        break;
      }
      case 'life':
        this.lives[slot]++;
        this.audio.oneUp();
        break;
      case 'shovel':
        this.shovelTimer = SHOVEL_TIME;
        this.tilemap.fortify(true, (tx, ty) => this._fortifyCellOccupied(tx, ty));
        this.audio.shovel();
        break;
      case 'clock':
        this.freezeTimer = FREEZE_TIME;
        for (const e of this.enemies) e.frozen = true;
        this.audio.freeze();
        break;
      case 'mushroom':
        player.becomeGiant(this);
        break;
    }
  }

  // 巨型坦克撞碎身下压着的砖墙（联机经地形快照同步，音效走音频事件）
  _smashBricks(tank) {
    const tm = this.tilemap;
    const x0 = Math.floor(tank.x / TILE), x1 = Math.floor((tank.x + tank.w - 0.01) / TILE);
    const y0 = Math.floor(tank.y / TILE), y1 = Math.floor((tank.y + tank.h - 0.01) / TILE);
    let smashed = 0;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (!tm.inMap(tx, ty)) continue;
        const i = tm.idx(tx, ty);
        if (tm.cells[i] === T.BRICK && tm.brickMask[i] !== 0) {
          tm.brickMask[i] = 0;
          tm.cells[i] = T.EMPTY;
          tm._dirty = true;
          smashed++;
        }
      }
    }
    if (smashed > 0) {
      this.audio.hitWall();
      const c = tank.center();
      this.particles.burst(c.x, c.y, {
        count: 8, colors: ['#c86828', '#8a3c10', '#f0a050'], speed: 1.4, life: 18,
      });
    }
    return smashed;
  }

  // ---- 渲染 ----
  // HD-2D 立体偏移投影（随光影氛围 shadow 色调变化）
  _shadow(ctx, x, y, size = 16, shadowColor = 'rgba(26, 15, 48, 0.44)', isTank = true) {
    ctx.fillStyle = shadowColor;
    if (isTank) {
      ctx.fillRect(FIELD_X + x + 2, FIELD_Y + y + 2.5, size, size - 1);
    } else {
      ctx.beginPath();
      ctx.ellipse(FIELD_X + x + size / 2 + 1, FIELD_Y + y + size - 1.5, size * 0.42, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 主角暖色点光源 + 车灯前照光锥（双人/联机同步照亮所有存活玩家坦克）
  _renderPlayerLights(ctx, atm) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const pl of this.players) {
      if (!pl.alive || pl.spawnTimer > 0) continue;
      const cx = FIELD_X + pl.x + pl.w / 2;
      const cy = FIELD_Y + pl.y + pl.h / 2;
      const r = atm.auraRadius;
      const pg = ctx.createRadialGradient(cx, cy, 1, cx, cy, r);
      pg.addColorStop(0, `rgba(255, 222, 146, ${atm.auraAlpha})`);
      pg.addColorStop(1, 'rgba(255, 170, 70, 0)');
      ctx.fillStyle = pg;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

      // 朝向车灯前照光锥
      const dist = pl.w * 0.85;
      const hx = cx + DIR_DX[pl.dir] * dist;
      const hy = cy + DIR_DY[pl.dir] * dist;
      const hr = atm.headlightRadius;
      const hg = ctx.createRadialGradient(hx, hy, 1, hx, hy, hr);
      hg.addColorStop(0, `rgba(255, 236, 178, ${atm.headlightAlpha})`);
      hg.addColorStop(1, 'rgba(255, 200, 110, 0)');
      ctx.fillStyle = hg;
      ctx.fillRect(hx - hr, hy - hr, hr * 2, hr * 2);
    }
    ctx.restore();
  }

  // 加色自发光辉光：基地圣火、子弹/导弹光晕、爆炸火光、道具微光
  _renderEmissiveGlow(ctx, atm, frame) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    if (this.tilemap.baseAlive) {
      const b = this.tilemap.baseRect();
      const bx = b.x + b.w / 2;
      const by = b.y + b.h / 2;
      const pulse = 0.85 + 0.15 * Math.sin(frame * 0.08);
      const br = 20;
      const bg = ctx.createRadialGradient(bx, by, 1, bx, by, br);
      bg.addColorStop(0, `rgba(255, 206, 98, ${(atm.baseGlowAlpha * pulse).toFixed(2)})`);
      bg.addColorStop(1, 'rgba(255, 120, 30, 0)');
      ctx.fillStyle = bg;
      ctx.fillRect(bx - br, by - br, br * 2, br * 2);
    }

    for (const p of this.powerups) {
      if (!p.alive) continue;
      const px = FIELD_X + p.x + 8;
      const py = FIELD_Y + p.y + 8;
      const pr = 11 + Math.sin(frame * 0.12) * 1.5;
      const pg = ctx.createRadialGradient(px, py, 0, px, py, pr);
      pg.addColorStop(0, 'rgba(255, 240, 168, 0.28)');
      pg.addColorStop(1, 'rgba(255, 195, 75, 0)');
      ctx.fillStyle = pg;
      ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
    }

    for (const b of this.bullets) {
      if (!b.alive) continue;
      const bx = FIELD_X + b.x;
      const by = FIELD_Y + b.y;
      const br = b.big ? 15 : 9;
      const bg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
      bg.addColorStop(0, b.big ? 'rgba(255, 215, 145, 0.72)' : 'rgba(255, 240, 175, 0.56)');
      bg.addColorStop(1, 'rgba(255, 130, 30, 0)');
      ctx.fillStyle = bg;
      ctx.fillRect(bx - br, by - br, br * 2, br * 2);
    }

    for (const ex of this.explosions) {
      if (ex.alive) ex.renderGlow(ctx);
    }

    ctx.restore();
  }

  // HD-2D 氛围后处理：环境微罩 + 斜向体积光束 + 确定性漂浮微尘/萤火虫/火星 + 柔和暗角（零 blur）
  _renderAtmosphereOverlay(ctx, atm, frame) {
    const t = frame / 60;

    // 1. 氛围环境微罩
    if (atm.ambient) {
      ctx.fillStyle = atm.ambient;
      ctx.fillRect(FIELD_X, FIELD_Y, FIELD_SIZE, FIELD_SIZE);
    }

    // 2. 斜向体积光束（God Rays）
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const ox = FIELD_X + ((i * 74 + t * 3.5) % (FIELD_SIZE + 60)) - 40;
      const gr = ctx.createLinearGradient(ox, FIELD_Y, ox + 40, FIELD_Y + 100);
      gr.addColorStop(0, atm.ray);
      gr.addColorStop(1, atm.rayEnd);
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.moveTo(ox, FIELD_Y);
      ctx.lineTo(ox + 24, FIELD_Y);
      ctx.lineTo(ox + 134, FIELD_Y + FIELD_SIZE);
      ctx.lineTo(ox + 110, FIELD_Y + FIELD_SIZE);
      ctx.closePath();
      ctx.fill();
    }

    // 3. 漂浮微尘 / 月夜萤火虫 / 炽红火星（仅依赖帧号与固定下标哈希，绝不触碰 this.rand）
    for (let i = 0; i < 24; i++) {
      const h1 = ((i * 73 + 19) % 97) / 97;
      const h2 = ((i * 137 + 41) % 89) / 89;
      const sp = 0.35 + ((i * 29) % 17) / 20;
      const x = FIELD_X + ((h1 * FIELD_SIZE + t * 5 * sp) % FIELD_SIZE);
      const y = FIELD_Y + ((h2 * FIELD_SIZE - t * 3.5 * sp + Math.sin(t * 1.4 + i) * 3 + FIELD_SIZE) % FIELD_SIZE);
      const al = Math.max(0.12, 0.34 + 0.38 * Math.sin(t * 2.2 + i));
      ctx.fillStyle = `rgba(${atm.dust}, ${al.toFixed(2)})`;
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
      if (atm.dustGlow && i % 3 === 0) {
        ctx.fillStyle = `rgba(${atm.dust}, ${(al * 0.48).toFixed(2)})`;
        ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
      }
    }
    ctx.restore();

    // 4. 定向夕照/月光泛晕 + 柔和镜头暗角（保持全图 100% 锐利无模糊）
    const sg = atm.sunGlow;
    const sx = FIELD_X + FIELD_SIZE * sg.xRatio;
    const sy = FIELD_Y + FIELD_SIZE * sg.yRatio;
    const sr = FIELD_SIZE * sg.radiusRatio;
    const sunGrad = ctx.createRadialGradient(sx, sy, 2, sx, sy, sr);
    sunGrad.addColorStop(0, sg.color0);
    sunGrad.addColorStop(1, sg.color1);
    ctx.fillStyle = sunGrad;
    ctx.fillRect(FIELD_X, FIELD_Y, FIELD_SIZE, FIELD_SIZE);

    const cx = FIELD_X + FIELD_SIZE / 2;
    const cy = FIELD_Y + FIELD_SIZE / 2;
    const vig = ctx.createRadialGradient(cx, cy, FIELD_SIZE * 0.36, cx, cy, FIELD_SIZE * 0.76);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, atm.vignetteEdge);
    ctx.fillStyle = vig;
    ctx.fillRect(FIELD_X, FIELD_Y, FIELD_SIZE, FIELD_SIZE);
  }

  render(ctx) {
    const assets = this.game.assets;
    const frame = this.game.engine?.frame || 0;
    const atm = getAtmosphere(this.game?.atmosphere);
    const off = this.shake.offset();
    this.lastShake = off;

    ctx.save();
    ctx.beginPath();
    ctx.rect(FIELD_X, FIELD_Y, FIELD_SIZE, FIELD_SIZE);
    ctx.clip();
    ctx.translate(off.x, off.y);

    this.tilemap.renderGround(ctx, assets, frame, atm);
    for (const p of this.powerups) if (p.alive) this._shadow(ctx, p.x, p.y, 16, atm.shadow, false);
    for (const p of this.powerups) p.render(ctx, assets, frame);
    for (const e of this.enemies) if (e.alive && e.spawnTimer <= 0) this._shadow(ctx, e.x, e.y, e.w, atm.shadow, true);
    for (const pl of this.players) {
      if (pl.alive && pl.spawnTimer <= 0) this._shadow(ctx, pl.x, pl.y, pl.w, atm.shadow, true);
    }

    // 主角点光源与车灯照亮地面
    this._renderPlayerLights(ctx, atm);

    for (const e of this.enemies) if (e.alive) e.render(ctx, assets, frame);
    for (const pl of this.players) if (pl.alive) pl.render(ctx, assets, frame);
    for (const b of this.bullets) b.render(ctx, assets);
    for (const ex of this.explosions) ex.render(ctx, assets);

    // 加色自发光辉光 + 粒子 + 高草丛遮挡
    this._renderEmissiveGlow(ctx, atm, frame);
    this.particles.render(ctx);
    this.tilemap.renderGrass(ctx, assets, frame);

    // 氛围后处理（不随震屏微移，稳住光束与暗角边界）
    ctx.translate(-off.x, -off.y);
    this._renderAtmosphereOverlay(ctx, atm, frame);
    ctx.restore();

    // 冻结 / 铁锹剩余时间条（战场顶缘）
    if (this.freezeTimer > 0) {
      ctx.fillStyle = '#68d8f0';
      ctx.fillRect(FIELD_X, FIELD_Y - 2, FIELD_SIZE * this.freezeTimer / FREEZE_TIME, 1);
    }
    if (this.shovelTimer > 0) {
      ctx.fillStyle = this.shovelTimer < SHOVEL_BLINK_TIME && (frame >> 3) % 2 ? '#f04838' : '#c0c0c0';
      ctx.fillRect(FIELD_X, FIELD_Y - 4, FIELD_SIZE * this.shovelTimer / SHOVEL_TIME, 1);
    }
  }

  // 飘字在显示分辨率层绘制（锐利）
  renderText(dctx) {
    for (const f of this.floatTexts) {
      f.render(dctx, this.lastShake.x * 3, this.lastShake.y * 3);
    }
  }
}
