// 地形系统：26×26 小格地图、砖墙整格破坏、分层渲染（地面层 / 草丛遮挡层）
// 静态层走离屏缓存：只有地形变化才重绘，避免每帧 676 次贴图
import { T, TILE, MAP_W, MAP_H, FIELD_X, FIELD_Y, FIELD_SIZE, BASE_TX, BASE_TY } from '../core/const.js';
import { getAtmosphere } from '../core/atmosphere.js';
import { blit, createLayer } from '../core/assets.js';

// 基地周围保护墙的小格坐标（加厚拱门形：顶行 6 格宽，左右侧壁 2 格厚）
//   ■■■■■■
//   ■■  ■■
//   ■■  ■■
export const BASE_WALL_CELLS = [
  [10, 23], [11, 23], [12, 23], [13, 23], [14, 23], [15, 23],
  [10, 24], [11, 24], [14, 24], [15, 24],
  [10, 25], [11, 25], [14, 25], [15, 25],
];

export class TileMap {
  constructor() {
    this.cells = new Uint8Array(MAP_W * MAP_H);
    this.brickMask = new Uint8Array(MAP_W * MAP_H); // 砖墙存活标记：0b1111 存在 / 0 已整格摧毁
    this.baseAlive = true;
    this._fortified = false;
    this._pendingFortify = new Set(); // 被坦克占用而暂缓恢复的围墙格子
    // 离屏缓存（首次渲染时创建）
    this._groundCache = null; this._gctx = null;
    this._grassCaches = [null, null]; this._grassCtxs = [null, null];
    this._waterCells = [];   // 静态水面像素坐标缓存，避免每帧扫描 676 格
    this._dirty = true;      // 地面层需重绘
    this._dirtyGrass = true; // 草丛层需重绘（双帧缓存）
    this._atmosphereId = null; // 地面投影缓存对应的光影氛围 ID
    this._cachedAssets = null; // 缓存绑定的资源包引用（切换美术风格时自动刷新）
  }

  idx(tx, ty) { return ty * MAP_W + tx; }
  inMap(tx, ty) { return tx >= 0 && ty >= 0 && tx < MAP_W && ty < MAP_H; }
  cellAt(tx, ty) { return this.inMap(tx, ty) ? this.cells[this.idx(tx, ty)] : T.STEEL; }

  _rebuildWaterCells() {
    this._waterCells = [];
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        if (this.cells[this.idx(tx, ty)] === T.WATER) {
          this._waterCells.push([FIELD_X + tx * TILE, FIELD_Y + ty * TILE]);
        }
      }
    }
  }

  // 加载关卡：13×13 大格字符画，每大格扩展为 2×2 小格
  loadLevel(rows) {
    this.cells.fill(T.EMPTY);
    this.brickMask.fill(0);
    this._waterCells = [];
    this.baseAlive = true;
    this._fortified = false;
    this._pendingFortify.clear();
    this._dirty = true;
    this._dirtyGrass = true;
    const charMap = { '#': T.BRICK, '@': T.STEEL, '%': T.GRASS, '~': T.WATER, '-': T.ICE };
    for (let by = 0; by < 13; by++) {
      const row = rows[by] || '';
      for (let bx = 0; bx < 13; bx++) {
        const t = charMap[row[bx]] || T.EMPTY;
        if (t === T.EMPTY) continue;
        for (let sy = 0; sy < 2; sy++) {
          for (let sx = 0; sx < 2; sx++) {
            const tx = bx * 2 + sx, ty = by * 2 + sy;
            this.cells[this.idx(tx, ty)] = t;
            if (t === T.BRICK) this.brickMask[this.idx(tx, ty)] = 0b1111;
            else if (t === T.WATER) this._waterCells.push([FIELD_X + tx * TILE, FIELD_Y + ty * TILE]);
          }
        }
      }
    }
  }

  baseRect() {
    return { x: FIELD_X + BASE_TX * TILE, y: FIELD_Y + BASE_TY * TILE, w: TILE * 2, h: TILE * 2 };
  }

  destroyBase() { this.baseAlive = false; this._dirty = true; }

  // 铁锹：基地围墙砖 ↔ 钢
  // isOccupied(tx, ty)：可选，返回该小格是否被坦克占用；占用的格子跳过并记入待恢复列表
  fortify(on, isOccupied) {
    this._fortified = on;
    for (const [tx, ty] of BASE_WALL_CELLS) {
      const i = this.idx(tx, ty);
      if (isOccupied && isOccupied(tx, ty)) {
        this._pendingFortify.add(i); // 有坦克压着：暂不写入，避免把坦克嵌进墙里卡死
        continue;
      }
      this._pendingFortify.delete(i);
      this._writeFortifyCell(i, on);
    }
  }

  _writeFortifyCell(i, on) {
    const nextCell = on ? T.STEEL : T.BRICK;
    const nextMask = on ? 0 : 0b1111;
    if (this.cells[i] === nextCell && this.brickMask[i] === nextMask) return;
    this.cells[i] = nextCell;
    this.brickMask[i] = nextMask;
    this._dirty = true;
  }

  // 每帧重试：坦克开走后按当前铁锹状态补回被跳过的格子
  retryFortify(isOccupied) {
    if (this._pendingFortify.size === 0) return;
    for (const i of [...this._pendingFortify]) {
      const tx = i % MAP_W, ty = Math.floor(i / MAP_W);
      if (isOccupied(tx, ty)) continue;
      this._pendingFortify.delete(i);
      this._writeFortifyCell(i, this._fortified);
    }
  }

  // ---- 坦克通行判定（像素矩形，战场局部坐标系不含 FIELD 偏移）----
  // ignoreBricks：巨型坦克专用，砖墙视为可通行（进入后由世界撞碎）
  isSolidForTank(x, y, w, h, ignoreBricks = false) {
    if (x < 0 || y < 0 || x + w > MAP_W * TILE || y + h > MAP_H * TILE) return true;
    const x0 = Math.floor(x / TILE), x1 = Math.floor((x + w - 0.01) / TILE);
    const y0 = Math.floor(y / TILE), y1 = Math.floor((y + h - 0.01) / TILE);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const c = this.cellAt(tx, ty);
        if (c === T.STEEL || c === T.WATER) return true;
        if (!ignoreBricks && c === T.BRICK && this.brickMask[this.idx(tx, ty)] !== 0) return true;
      }
    }
    // 基地永远不可通行
    const b = this.baseRect();
    const bx = b.x - FIELD_X, by = b.y - FIELD_Y;
    if (x < bx + b.w && x + w > bx && y < by + b.h && y + h > by) return true;
    return false;
  }

  // 坦克是否压在冰面上（打滑用）
  onIce(x, y, w, h) {
    const cx = Math.floor((x + w / 2) / TILE), cy = Math.floor((y + h / 2) / TILE);
    return this.cellAt(cx, cy) === T.ICE;
  }

  // ---- 子弹命中地形 ----
  // hitRect：战场局部坐标；power>=3 可破钢
  // 返回 { result: 'brick'|'steel'|'base'|null }
  bulletHit(hx, hy, hw, hh, power, apply = true) {
    // 基地判定优先
    const b = this.baseRect();
    const bx = b.x - FIELD_X, by = b.y - FIELD_Y;
    if (this.baseAlive &&
        hx < bx + b.w && hx + hw > bx && hy < by + b.h && hy + hh > by) {
      if (apply) this.destroyBase();
      return { result: 'base' };
    }
    const x0 = Math.floor(hx / TILE), x1 = Math.floor((hx + hw - 0.01) / TILE);
    const y0 = Math.floor(hy / TILE), y1 = Math.floor((hy + hh - 0.01) / TILE);
    let hitBrick = false, hitSteel = false;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (!this.inMap(tx, ty)) continue;
        const i = this.idx(tx, ty);
        const c = this.cells[i];
        if (c === T.BRICK && this.brickMask[i] !== 0) {
          // 整格破坏：一两发即可打出坦克可通行的缺口
          if (apply) {
            this.brickMask[i] = 0;
            this.cells[i] = T.EMPTY;
            this._dirty = true;
          }
          hitBrick = true;
        } else if (c === T.STEEL) {
          if (power >= 3) {
            if (apply) {
              this.cells[i] = T.EMPTY;
              this._dirty = true;
            }
            hitBrick = true; // 破钢的打击感按砖墙处理
          } else {
            hitSteel = true;
          }
        }
      }
    }
    if (hitBrick) return { result: 'brick' };
    if (hitSteel) return { result: 'steel' };
    return { result: null };
  }

  // 找道具生成点：检查完整 2×2（4 个 8×8 小格）均为空地且不压基地，防止半身嵌墙/水
  randomEmptySpot(rand) {
    const isSpotClear = (tx, ty) => {
      if (tx + 1 >= BASE_TX && tx <= BASE_TX + 1 && ty + 1 >= BASE_TY && ty <= BASE_TY + 1) return false;
      for (let dy = 0; dy <= 1; dy++) {
        for (let dx = 0; dx <= 1; dx++) {
          const c = this.cellAt(tx + dx, ty + dy);
          if (c !== T.EMPTY && c !== T.GRASS) return false;
        }
      }
      return true;
    };
    for (let tries = 0; tries < 60; tries++) {
      const tx = 1 + Math.floor(rand() * (MAP_W - 4));
      const ty = 1 + Math.floor(rand() * (MAP_H - 4));
      if (isSpotClear(tx, ty)) return { x: tx * TILE, y: ty * TILE };
    }
    return { x: 6 * TILE, y: 12 * TILE };
  }

  // ---- 渲染 ----
  _ensureCaches() {
    if (this._groundCache) return;
    [this._groundCache, this._gctx] = createLayer(FIELD_SIZE, FIELD_SIZE);
    [this._grassCaches[0], this._grassCtxs[0]] = createLayer(FIELD_SIZE, FIELD_SIZE);
    [this._grassCaches[1], this._grassCtxs[1]] = createLayer(FIELD_SIZE, FIELD_SIZE);
  }

  // 地面静态层：先铺冰面与右下偏移伪 3D 长投影，再叠砖墙/钢墙/基地（氛围切换时自动重建）
  _rebuildGround(assets, atmosphere) {
    const atm = atmosphere || getAtmosphere();
    const g = this._gctx;
    g.clearRect(0, 0, FIELD_SIZE, FIELD_SIZE);

    // 1. 冰面贴地先铺
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        if (this.cells[this.idx(tx, ty)] === T.ICE) {
          blit(g, assets.ice, tx * TILE, ty * TILE);
        }
      }
    }

    // 2. 砖墙 / 钢墙 / 基地伪 3D 右下偏移长投影（全铺完再画实体，不遮邻格顶面）
    g.fillStyle = atm.shadow;
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const i = this.idx(tx, ty);
        const c = this.cells[i];
        if ((c === T.BRICK && this.brickMask[i] !== 0) || c === T.STEEL) {
          g.fillRect(tx * TILE + 2, ty * TILE + 2, TILE, TILE);
        }
      }
    }
    const b = this.baseRect();
    const bx = b.x - FIELD_X, by = b.y - FIELD_Y;
    g.fillRect(bx + 2, by + 2, b.w, b.h);

    // 3. 实体砖墙 / 钢墙 / 基地
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const i = this.idx(tx, ty);
        const c = this.cells[i];
        const px = tx * TILE, py = ty * TILE;
        if (c === T.BRICK && this.brickMask[i] !== 0) blit(g, assets.brick, px, py);
        else if (c === T.STEEL) blit(g, assets.steel, px, py);
      }
    }
    blit(g, this.baseAlive ? assets.base : assets.baseDead, bx, by);
  }

  _rebuildGrass(assets) {
    for (let sway = 0; sway <= 1; sway++) {
      const g = this._grassCtxs[sway];
      g.clearRect(0, 0, FIELD_SIZE, FIELD_SIZE);
      for (let ty = 0; ty < MAP_H; ty++) {
        for (let tx = 0; tx < MAP_W; tx++) {
          if (this.cells[this.idx(tx, ty)] === T.GRASS) {
            blit(g, assets.grass[(tx + ty + sway) & 1], tx * TILE, ty * TILE);
          }
        }
      }
    }
  }

  renderGround(ctx, assets, frame, atmosphere) {
    const atm = atmosphere || getAtmosphere();
    this._ensureCaches();
    if (this._cachedAssets !== assets) {
      this._dirty = true;
      this._dirtyGrass = true;
      this._cachedAssets = assets;
    }
    if (this._dirty || this._atmosphereId !== atm.id) {
      this._rebuildGround(assets, atm);
      this._dirty = false;
      this._atmosphereId = atm.id;
    }
    // 水面先于墙体长投影绘制，使邻格砖/钢阴影自然落于水面边缘（仅遍历缓存水面坐标）
    const waterFrame = (frame >> 5) & 1;
    const waterTex = assets.water[waterFrame];
    for (let i = 0; i < this._waterCells.length; i++) {
      const [wx, wy] = this._waterCells[i];
      blit(ctx, waterTex, wx, wy);
      if (atm.waterTint) {
        ctx.fillStyle = atm.waterTint;
        ctx.fillRect(wx, wy, TILE, TILE);
      }
    }
    ctx.drawImage(this._groundCache, FIELD_X, FIELD_Y, FIELD_SIZE, FIELD_SIZE);
  }

  // 草丛在坦克之上绘制，形成遮挡（预烘焙双帧缓存，不再每 64 帧重建）
  renderGrass(ctx, assets, frame) {
    this._ensureCaches();
    if (this._cachedAssets !== assets) {
      this._dirty = true;
      this._dirtyGrass = true;
      this._cachedAssets = assets;
    }
    if (this._dirtyGrass) {
      this._rebuildGrass(assets);
      this._dirtyGrass = false;
    }
    const sway = (frame >> 6) & 1;
    ctx.drawImage(this._grassCaches[sway], FIELD_X, FIELD_Y, FIELD_SIZE, FIELD_SIZE);
  }
}
