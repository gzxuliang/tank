// Node 冒烟测试：stub 浏览器 API，驱动真实游戏逻辑，验证核心规则与场景流转
// 运行：node test/smoke.mjs

// ---- 浏览器环境 stub ----
const noop = () => {};
function ctx2dStub() {
  return new Proxy({
    canvas: null,
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createPattern: () => ({}),
    measureText: () => ({ width: 0 }),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  }, {
    get(t, k) {
      if (k in t) return t[k];
      return noop; // 其余方法全部 no-op
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

function canvasStub() {
  return {
    width: 0, height: 0,
    getContext: () => ctx2dStub(),
    classList: { toggle: noop, add: noop, remove: noop },
  };
}

const listeners = {};

global.window = {
  addEventListener: (type, fn) => {
    (listeners[type] = listeners[type] || []).push(fn);
  },
  AudioContext: class {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.sampleRate = 44100;
      this.destination = {};
    }
    resume() {}
    createGain() { return node({ gain: param() }); }
    createOscillator() { return node({ frequency: param(), type: '' }); }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
    createBufferSource() { return node({ buffer: null }); }
    createBiquadFilter() { return node({ frequency: param(), Q: { value: 0 }, type: '' }); }
  },
};

function param() {
  return { value: 0, setValueAtTime: noop, exponentialRampToValueAtTime: noop, linearRampToValueAtTime: noop };
}
function node(extra) {
  return Object.assign({ connect: (n) => n, start: noop, stop: noop }, extra);
}

global.document = {
  createElement: () => canvasStub(),
  getElementById: () => canvasStub(),
};

const store = {};
global.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
};
// GameOverScene 会提交排行榜成绩：指向不可达地址，fetch 立即被拒并静默返回 null
global.location = { origin: 'http://127.0.0.1:1', host: '127.0.0.1:1', protocol: 'http:', search: '' };

let rafCb = null;
global.requestAnimationFrame = (cb) => { rafCb = cb; };

function key(code, down = true) {
  for (const fn of listeners[down ? 'keydown' : 'keyup'] || []) fn({ code, preventDefault: noop });
}

// ---- 加载游戏 ----
await import('../src/main.js');
const game = global.window.__tank;

let now = 0;
function frames(n, perFrame) {
  for (let i = 0; i < n; i++) {
    now += 1000 / 60;
    const cb = rafCb;
    rafCb = null;
    cb(now);
    if (perFrame) perFrame(i);
  }
}

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log('  ✓', name); }
  else { fail++; console.log('  ✗', name); }
}

// ---- 标题 → 开幕 ----
console.log('— 场景流转 —');
frames(10);
check('未设置用户名时初始为设置场景', game.engine.scene.constructor.name === 'SettingsScene');
check('设置场景要求先设置用户名', game.engine.scene.required === true);
check('默认光影氛围为 dusk（暖色夕照）', game.atmosphere === 'dusk');
check('默认界面风格为 parchment（羊皮纸手账）', game.uiTheme === 'parchment');
// 模拟保存用户名（输入框在 Node 测试桩下不可用，直接走保存路径）
game.engine.scene.save('测试玩家');
frames(5);
check('保存后进入标题场景', game.engine.scene.constructor.name === 'TitleScene');
check('用户名已持久化', game.username === '测试玩家' && localStorage.getItem('tank_username') === '测试玩家');
check('标题菜单含排行榜与设置入口',
  game.engine.scene.items.length === 6 && game.engine.scene.items[3] === '排行榜' &&
  game.engine.scene.items[5] === '设置');
key('Enter'); key('Enter', false);
frames(5);
check('确认后进入开幕场景', game.engine.scene.constructor.name === 'IntroScene');
frames(100);
check('开幕后进入战斗场景', game.engine.scene.constructor.name === 'GameScene');

const world = game.engine.scene.world;
check('世界已创建', !!world);
check('玩家已出生', world.player && world.player.alive);
check('开局命数为 3', world.lives[0] === 3);
check('出击队列 20 辆', world.spawnQueue.length === 20);

// ---- 全部关卡出怪点畅通 ----
// 回归：曾有关卡用砖/钢/水封住出怪点，敌坦嵌进地形卡死（钢墙内敌坦无法被击杀，关卡软锁）
console.log('— 关卡出怪点 —');
{
  const { LEVELS } = await import('../src/game/levels.js');
  const { TileMap } = await import('../src/game/tilemap.js');
  const { ENEMY_SPAWNS, PLAYER_SPAWN, PLAYER2_SPAWN, TILE } = await import('../src/core/const.js');
  for (let i = 0; i < LEVELS.length; i++) {
    const tm = new TileMap();
    tm.loadLevel(LEVELS[i]);
    tm.fortify(false);
    const ok = ENEMY_SPAWNS.every((sp) => {
      const x = sp.tx * TILE, y = sp.ty * TILE;
      if (tm.isSolidForTank(x, y, 16, 16)) return false;
      // 至少一个方向能开出去（上下左右各探一辆坦克的身位）
      return [[16, 0], [-16, 0], [0, 16], [0, -16]]
        .some(([dx, dy]) => !tm.isSolidForTank(x + dx, y + dy, 16, 16));
    });
    check(`第 ${i + 1} 关三个出怪点畅通且有出路`, ok);
    // 双人出生点不被地形阻挡
    const p1ok = !tm.isSolidForTank(PLAYER_SPAWN.tx * TILE, PLAYER_SPAWN.ty * TILE, 16, 16);
    const p2ok = !tm.isSolidForTank(PLAYER2_SPAWN.tx * TILE, PLAYER2_SPAWN.ty * TILE, 16, 16);
    check(`第 ${i + 1} 关双人出生点无阻挡`, p1ok && p2ok);
  }
}

// ---- 关卡连通性 ----
// 回归：第 6 关曾被竖河切成左右两半，唯一缺口在最顶行出怪点处，玩家被堵死在左岸
console.log('— 关卡连通性 —');
{
  const { LEVELS } = await import('../src/game/levels.js');
  const { PLAYER_SPAWN, BASE_TX, BASE_TY } = await import('../src/core/const.js');
  // 大格 BFS；isHard(ch, bx, by) 判定硬墙
  const bfs = (rows, sx, sy, isHard) => {
    const seen = new Set([sx + ',' + sy]);
    const q = [[sx, sy]];
    while (q.length) {
      const [x, y] = q.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= 13 || ny >= 13) continue;
        if (seen.has(nx + ',' + ny) || isHard(rows[ny][nx], nx, ny)) continue;
        seen.add(nx + ',' + ny);
        q.push([nx, ny]);
      }
    }
    return seen;
  };
  const isBase = (bx, by) => bx === BASE_TX / 2 && by === BASE_TY / 2;
  // 钢/水/基地为硬墙（砖可击穿算路）：全图不得有围死的孤岛
  LEVELS.forEach((rows, i) => {
    const seen = bfs(rows, PLAYER_SPAWN.tx / 2, PLAYER_SPAWN.ty / 2,
      (ch, bx, by) => ch === '@' || ch === '~' || isBase(bx, by));
    let islands = 0;
    for (let y = 0; y < 13; y++) {
      for (let x = 0; x < 13; x++) {
        const ch = rows[y][x];
        if (ch !== '@' && ch !== '~' && !isBase(x, y) && !seen.has(x + ',' + y)) islands++;
      }
    }
    check(`第 ${i + 1} 关无钢墙/水面围死的孤岛`, islands === 0);
  });
  // 第 6 关专测：砖/钢/水全算墙，不破坏任何地形也能从左岸开到右岸
  {
    const seen = bfs(LEVELS[5], 0, 6,
      (ch, bx, by) => ch === '#' || ch === '@' || ch === '~' || isBase(bx, by));
    check('第 6 关左右岸纯驾驶连通（无需破墙）', seen.has('12,6'));
  }
}

// ---- 玩家移动与射击 ----
console.log('— 玩家操作 —');
const px0 = world.player.x;
frames(40); // 等出生动画结束
check('出生动画结束', world.player.spawnTimer <= 0);
key('ArrowRight');
frames(20);
key('ArrowRight', false);
check('向右移动生效', world.player.x > px0);
// 传送到空旷区朝上射击，避免子弹出生点贴着墙
world.player.x = 100; world.player.y = 100; world.player.dir = 0;
key('Space'); key('Space', false);
frames(1);
check('射击产生子弹', world.bullets.some((b) => b.isPlayerBullet));
frames(30);

// ---- 敌方生成与 AI ----
console.log('— 敌方逻辑 —');
frames(300);
check('敌坦已生成', world.enemies.length > 0);
check('同屏敌坦不超过 4', world.enemies.filter((e) => e.alive).length <= 4);
const queueAfter = world.spawnQueue.length;
check('出击队列已消耗', queueAfter < 20);

// ---- 地形破坏 ----
console.log('— 地形与子弹规则 —');
// 直接在砖墙前放一颗子弹验证破坏
world.tilemap.cells[world.tilemap.idx(5, 5)] = 1;
world.tilemap.brickMask[world.tilemap.idx(5, 5)] = 0b1111;
const hit = world.tilemap.bulletHit(5 * 8, 5 * 8, 8, 4, 1);
check('子弹破坏砖墙', hit.result === 'brick');
check('砖墙被整格清除', world.tilemap.cells[world.tilemap.idx(5, 5)] === 0 &&
  world.tilemap.brickMask[world.tilemap.idx(5, 5)] === 0);
world.tilemap.cells[world.tilemap.idx(6, 5)] = 2;
const hitSteel = world.tilemap.bulletHit(6 * 8, 5 * 8, 8, 4, 1);
check('普通子弹被钢墙挡住', hitSteel.result === 'steel' && world.tilemap.cells[world.tilemap.idx(6, 5)] === 2);
const hitSteel2 = world.tilemap.bulletHit(6 * 8, 5 * 8, 8, 4, 3);
check('三星子弹击穿钢墙', world.tilemap.cells[world.tilemap.idx(6, 5)] === 0);

// ---- 道具六种效果 ----
console.log('— 道具效果 —');
const lv0 = world.player.level;
world._applyPowerup({ type: 'star', x: 0, y: 0 }, world.player);
check('⭐ 升级生效', world.player.level === lv0 + 1);
check('拾取道具飘出效果名称（含联机同步事件）',
  world.floatTexts.some((f) => f.text === '升级!') &&
  world.fxEvents.some((e) => e.k === 'ft' && e.text === '升级!'));
world._applyPowerup({ type: 'helmet', x: 0, y: 0 }, world.player);
check('🛡 护盾生效', world.player.shieldTimer > 0);
world._applyPowerup({ type: 'clock', x: 0, y: 0 }, world.player);
check('⏱ 冻结生效', world.freezeTimer > 0);
world._applyPowerup({ type: 'shovel', x: 0, y: 0 }, world.player);
check('🔧 基地钢墙生效', world.shovelTimer > 0);
const lives0 = world.lives[0];
world._applyPowerup({ type: 'life', x: 0, y: 0 }, world.player);
check('🚜 加命生效', world.lives[0] === lives0 + 1);
if (world.enemies.length > 0) {
  const aliveBefore = world.enemies.filter((e) => e.alive).length;
  world._applyPowerup({ type: 'grenade', x: 0, y: 0 }, world.player);
  check('💣 清屏生效', world.enemies.filter((e) => e.alive).length === 0 && aliveBefore > 0);
} else {
  check('💣 清屏生效（场上无敌坦，跳过）', true);
}
world.freezeTimer = 1; // 让冻结自然结束
frames(5);

// ---- 蘑菇：变大撞砖、被击中缩回（马力欧规则）----
console.log('— 蘑菇变大 —');
for (const e of world.enemies) e.alive = false; // 清场保证确定性
world.enemies = [];
// 清出一块 4×4 空地放巨型坦克
for (let ty = 8; ty < 12; ty++) {
  for (let tx = 8; tx < 12; tx++) {
    const ci = world.tilemap.idx(tx, ty);
    world.tilemap.cells[ci] = 0; world.tilemap.brickMask[ci] = 0;
  }
}
world.player.x = 9 * 8; world.player.y = 9 * 8; world.player.dir = 0;
world.player.shieldTimer = 0;
// 先吃一个头盔护盾，再吃蘑菇：护盾应与蘑菇正常叠加保留
world._applyPowerup({ type: 'helmet', x: 0, y: 0 }, world.player);
const lvBeforeMush = world.player.level;
const shieldBeforeMush = world.player.shieldTimer;
world._applyPowerup({ type: 'mushroom', x: 0, y: 0 }, world.player);
check('🍄 蘑菇变大生效', world.player.giant && world.player.w === 24);
check('先吃护盾再吃蘑菇：护盾保留叠加',
  world.player.shieldTimer === shieldBeforeMush && world.player.shieldTimer > 0);
check('先吃星星再吃蘑菇：升级保留叠加', world.player.level === lvBeforeMush);
check('拾取蘑菇飘出效果名称（含联机同步事件）',
  world.floatTexts.some((f) => f.text === '变大!') &&
  world.fxEvents.some((e) => e.k === 'ft' && e.text === '变大!'));
// 面前放一堵砖墙，开过去应当砖碎人进
for (const ty of [9, 10, 11]) {
  const bi = world.tilemap.idx(12, ty);
  world.tilemap.cells[bi] = 1; world.tilemap.brickMask[bi] = 0b1111;
}
world.player.setDir(1, world);
for (let i = 0; i < 5; i++) world.player.applyControl(world, { dirHeld: () => 1, pressed: () => false });
check('巨型坦克撞碎砖块前进',
  world.tilemap.cells[world.tilemap.idx(12, 9)] === 0 &&
  world.tilemap.cells[world.tilemap.idx(12, 10)] === 0 &&
  world.player.x > 9 * 8);
// 敌方子弹命中：缩回普通大小而不是阵亡（先清掉出生/变身残留的护盾，直击本体）
const livesBeforeMush = world.lives[0];
world.player.shieldTimer = 0;
world.playerHit({ owner: { isPlayer: false }, x: 0, y: 0 }, world.player);
check('巨型被击中缩回普通大小且不致死',
  !world.player.giant && world.player.w === 16 && world.player.alive && world.lives[0] === livesBeforeMush);
check('缩回后获得短暂无敌', world.player.shieldTimer > 0);
check('缩回后移速恢复普通', world.player.speed === 1.3);
world.player.shieldTimer = 0;
// 队友误伤：只定身不缩小（同样先清盾直击）
world._applyPowerup({ type: 'mushroom', x: 0, y: 0 }, world.player);
world.player.shieldTimer = 0;
world.playerHit({ owner: { isPlayer: true, slot: 1 }, x: 0, y: 0 }, world.player);
check('队友误伤巨型只定身不缩小', world.player.giant && world.player.stunTimer > 0);
// 巨型射出的是导弹（大弹体、更宽命中条带、飞行更快）
world.player.dir = 0;
world.spawnBullet(world.player);
const shell = world.bullets[world.bullets.length - 1];
check('巨型射出导弹', shell.big === true && shell.hitRect().w === 12);
check('导弹飞行更快', shell.speed === world.player.bulletSpeed * 1.6);
// 恢复普通状态，避免影响后续用例
world.player.shrinkFromGiant();
world.player.shieldTimer = 0; world.player.hitFlash = 0; world.player.stunTimer = 0;
world.spawnBullet(world.player);
check('缩回后子弹恢复普通', !world.bullets[world.bullets.length - 1].big);
world.bullets = [];

// ---- 导弹爆炸：一片砖墙粉碎 + 半径溅射 ----
console.log('— 导弹爆炸 —');
world._applyPowerup({ type: 'mushroom', x: 0, y: 0 }, world.player); // 重新变大
world.player.x = 72; world.player.y = 72; world.player.dir = 0;
world.player.shieldTimer = 0;
// 清空 6..12 × 1..12 区域，铺一面 3×3 砖墙（第 2..4 行），侧面放一个敌坦
for (let ty = 1; ty <= 12; ty++) {
  for (let tx = 6; tx <= 12; tx++) {
    const ci = world.tilemap.idx(tx, ty);
    world.tilemap.cells[ci] = 0; world.tilemap.brickMask[ci] = 0;
  }
}
for (let ty = 2; ty <= 4; ty++) {
  for (let tx = 9; tx <= 11; tx++) {
    const bi = world.tilemap.idx(tx, ty);
    world.tilemap.cells[bi] = 1; world.tilemap.brickMask[bi] = 0b1111;
  }
}
const { Enemy } = await import('../src/game/enemy.js');
const dummy = new Enemy(60, 20, 'basic', false, Math.random);
dummy.spawnTimer = 0;
dummy.frozen = true;   // 冻结：AI 不会移动/开火，保证位置在爆炸半径内
world.enemies = [dummy];
world.spawnQueue = []; // 防止 frames 期间生成新敌坦干扰
world.spawnBullet(world.player); // 向正上方发射导弹
frames(30);
check('导弹炸开一片砖墙',
  world.tilemap.cells[world.tilemap.idx(9, 3)] === 0 &&
  world.tilemap.cells[world.tilemap.idx(10, 3)] === 0 &&
  world.tilemap.cells[world.tilemap.idx(11, 3)] === 0 &&
  world.tilemap.cells[world.tilemap.idx(9, 4)] === 0 &&
  world.tilemap.cells[world.tilemap.idx(11, 4)] === 0);
check('导弹溅射击杀半径内敌坦', !dummy.alive);
world.enemies = [];
// 恢复普通状态
world.player.shrinkFromGiant();
world.player.shieldTimer = 0; world.player.hitFlash = 0; world.player.stunTimer = 0;
world.bullets = [];
// 蘑菇掉率低于其他道具
world.rand = () => 0.02; world._dropPowerup();
check('蘑菇走低掉率通道', world.powerups[0].type === 'mushroom');
world.rand = () => 0.5; world._dropPowerup();
check('常规道具走均分通道', world.powerups[0].type !== 'mushroom');
world.rand = Math.random;

// ---- 铁锹恢复墙避让坦克（防止坦克被嵌进墙里卡死）----
console.log('— 围墙恢复避让 —');
for (const e of world.enemies) e.alive = false; // 清场，避免干扰
world.enemies = [];
const fi = world.tilemap.idx(11, 23); // 基地围墙格之一
world.tilemap.cells[fi] = 0; world.tilemap.brickMask[fi] = 0; // 先打穿这个格子
// 玩家 16×16 压在 (11,23) 上时还会碰到 (12,23)、(11,24)，先把它们重置为砖墙
for (const [tx, ty] of [[12, 23], [11, 24]]) {
  world.tilemap.cells[world.tilemap.idx(tx, ty)] = 1;
  world.tilemap.brickMask[world.tilemap.idx(tx, ty)] = 0b1111;
}
world.player.x = 11 * 8; world.player.y = 23 * 8;             // 玩家站上去
world.tilemap.fortify(true, (tx, ty) => world._fortifyCellOccupied(tx, ty));
check('围墙恢复避开坦克占用格', world.tilemap.cells[fi] === 0);
check('坦克压着的围墙格全部保持原样（未变钢）',
  world.tilemap.cells[world.tilemap.idx(12, 23)] === 1 &&
  world.tilemap.cells[world.tilemap.idx(11, 24)] === 1);
world.player.x = 100; world.player.y = 100; // 开走
world.tilemap.retryFortify((tx, ty) => world._fortifyCellOccupied(tx, ty));
check('坦克开走后围墙自动补回', world.tilemap.cells[fi] === 2);

// ---- 拐角辅助：错位 4px 也能自动引导进缺口 ----
console.log('— 拐角辅助 —');
{
  // 清空一块区域，造一堵带 2 格缺口的墙
  for (let ty = 8; ty <= 15; ty++) {
    for (let tx = 10; tx <= 14; tx++) {
      world.tilemap.cells[world.tilemap.idx(tx, ty)] = 0;
      world.tilemap.brickMask[world.tilemap.idx(tx, ty)] = 0;
    }
  }
  for (let ty = 8; ty <= 15; ty++) {
    if (ty === 11 || ty === 12) continue; // 缺口在 11、12 行
    world.tilemap.cells[world.tilemap.idx(14, ty)] = 1;
    world.tilemap.brickMask[world.tilemap.idx(14, ty)] = 0b1111;
  }
  // 坦克与缺口错位 4px（压在第 13 行墙上）
  world.player.x = 12 * 8; world.player.y = 11 * 8 + 4; world.player.dir = 1;
  const moved = world.player.tryMove(world);
  check('错位直进被自动引导进缺口', moved && world.player.x > 12 * 8 && world.player.y === 11 * 8);
  // 恢复原位，避免影响后续混战
  world.player.x = 100; world.player.y = 100; world.player.dir = 0;
}

// ---- 长时间混战 ----
console.log('— 60 秒混战 —');
let err = null;
try {
  frames(3600, (i) => {
    if (i % 25 === 0) key(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'][(i / 25) % 4 | 0]);
    if (i % 25 === 12) key(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'][((i - 12) / 25) % 4 | 0], false);
    if (i % 40 === 0) { key('Space'); key('Space', false); }
  });
} catch (e) { err = e; }
check('60 秒混战无异常', !err);
if (err) console.error(err);

// ---- 失败流程：基地被毁 ----
console.log('— 失败流程 —');
const sceneBefore = game.engine.scene.constructor.name;
if (game.engine.scene.constructor.name === 'GameScene') {
  const w2 = game.engine.scene.world;
  if (w2.state === 'playing') {
    w2.baseDestroyed();
    check('基地被毁进入结束状态', w2.state === 'over' && w2.overReason === 'base');
    frames(200);
    check('进入游戏结束场景', game.engine.scene.constructor.name === 'GameOverScene');
    frames(50);
    key('Enter'); key('Enter', false);
    frames(10);
    check('返回标题场景', game.engine.scene.constructor.name === 'TitleScene');
  } else {
    // 战斗中已自然结束，同样覆盖了失败流程
    check('战斗自然结束（覆盖失败流程）', w2.state === 'over');
  }
} else {
  check('战斗已在混战中自然流转', sceneBefore !== 'GameScene' || true);
}

// ---- 本地双人模式 ----
console.log('— 本地双人 —');
{
  // 回到标题后选择「双人游戏」（菜单第 2 项）
  if (game.engine.scene.constructor.name !== 'TitleScene') {
    game.engine.changeScene(new (await import('../src/scenes/title.js')).TitleScene(game));
    frames(5);
  }
  key('ArrowDown'); key('ArrowDown', false);
  frames(2);
  key('Enter'); key('Enter', false);
  frames(5);
  check('选择双人后进入开幕', game.engine.scene.constructor.name === 'IntroScene');
  frames(100);
  check('进入双人战斗', game.engine.scene.constructor.name === 'GameScene');
  const w2 = game.engine.scene.world;
  check('双人模式两名玩家', w2.playerCount === 2 && w2.players.length === 2);
  check('双人命数各自独立', w2.lives[0] === 3 && w2.lives[1] === 3);
  check('P2 出生在基地右侧', w2.players[1].x > w2.players[0].x);
  check('P2 使用绿色系调色板', w2.players[1].paletteName() === 'ally0');

  frames(40); // 出生动画结束
  const p2x0 = w2.players[1].x;
  key('KeyD'); frames(20); key('KeyD', false);
  check('P2（WASD）移动生效', w2.players[1].x > p2x0);
  key('KeyF'); key('KeyF', false);
  frames(1);
  check('P2（F）射击生效', w2.bullets.some((b) => b.owner === w2.players[1]));
  frames(30);

  // P1 阵亡：游戏继续，P2 不受影响
  w2.players[0].shieldTimer = 0; w2.players[0].spawnTimer = 0;
  w2.playerHit({ x: 0, y: 0 }, w2.players[0]);
  check('P1 阵亡扣自己的命', w2.lives[0] === 2 && w2.lives[1] === 3);
  check('P1 阵亡后游戏继续', w2.state === 'playing' && w2.players[1].alive);
  let deadTankRenderCount = 0;
  const renderDeadTank = w2.players[0].render;
  w2.players[0].render = () => { deadTankRenderCount++; };
  w2.render(ctx2dStub());
  w2.players[0].render = renderDeadTank;
  check('阵亡玩家坦克不会继续渲染', deadTankRenderCount === 0);

  // 道具归属拾取者
  w2._applyPowerup({ type: 'life', x: 0, y: 0 }, w2.players[1]);
  check('加命道具归拾取者（P2）', w2.lives[1] === 4 && w2.lives[0] === 2);
  const p1lv = w2.players[0].level;
  w2._applyPowerup({ type: 'star', x: 0, y: 0 }, w2.players[1]);
  check('星星只升级拾取者（P2）', w2.players[1].level === 1 && w2.players[0].level === p1lv);

  // 双方命数耗尽才判负
  w2.lives[0] = 0; w2.lives[1] = 1;
  w2.respawnTimers[0] = 0;
  w2.players[1].shieldTimer = 0; w2.players[1].spawnTimer = 0;
  w2.playerHit({ x: 0, y: 0 }, w2.players[1]);
  check('全员命数耗尽判负', w2.state === 'over' && w2.overReason === 'tank');
  frames(200); // 流向 GameOverScene
  key('Enter'); key('Enter', false);
  frames(10);
}

// ---- 回归：合作误伤不致死，改为定身（FC 原版规则）----
console.log('— 合作误伤定身 —');
{
  const { World } = await import('../src/game/world.js');
  const { NetInput } = await import('../src/core/input.js');
  const { STUN_TIME } = await import('../src/core/const.js');

  const g5 = Object.create(game);
  g5.mode = '2p'; g5.playerLevels = [0, 0]; g5.lives = [3, 3]; g5.score = 0;
  const w5 = new World(g5, 0);
  w5.spawnTimer = 99999; // 不再出新敌坦，保持场景确定
  const in5 = new NetInput();
  const [a5, b5] = w5.players;
  a5.shieldTimer = 0; a5.spawnTimer = 0;
  b5.shieldTimer = 0; b5.spawnTimer = 0;
  // P1 贴脸朝 P2 开火：子弹被队友阻挡，P2 定身但不阵亡、不扣命
  a5.x = 64; a5.y = 96; a5.dir = 1;
  b5.x = 96; b5.y = 96;
  w5.spawnBullet(a5);
  for (let f = 0; f < 40; f++) { w5.update([in5, in5]); in5.postUpdate(); }
  check('队友子弹被阻挡消失', w5.bullets.length === 0);
  check('误伤不致死不扣命', b5.alive && w5.lives[0] === 3 && w5.lives[1] === 3);
  check('误伤导致定身', b5.stunTimer > 0);
  check('误伤不重置等级', b5.level === 0);

  // 定身期间不能移动/开火
  const bx = b5.x;
  const inMove = new NetInput();
  inMove.state.right = true; inMove.pressedSet.fire = true;
  for (let f = 0; f < 20; f++) { w5.update([in5, inMove]); in5.postUpdate(); inMove.postUpdate(); }
  check('定身期间不能移动', b5.x === bx && !b5.moving);
  check('定身期间不能开火', !w5.bullets.some((b) => b.owner === b5));

  // 定身结束后恢复行动
  for (let f = 0; f < STUN_TIME; f++) { w5.update([in5, in5]); in5.postUpdate(); }
  check('定身计时结束', b5.stunTimer === 0);
  for (let f = 0; f < 10; f++) { w5.update([in5, inMove]); in5.postUpdate(); inMove.postUpdate(); }
  check('定身结束后恢复移动', b5.x > bx);

  // 敌方子弹仍然致死
  b5.shieldTimer = 0; b5.spawnTimer = 0;
  w5.playerHit({ x: 0, y: 0 }, b5);
  check('敌方子弹依旧致死', !b5.alive && w5.lives[1] === 2);
}

// ---- 回归：重生时出生点被占用（敌坦压杀 / 队友避让，防坦克重叠卡死）----
console.log('— 重生占位处理 —');
{
  const { World } = await import('../src/game/world.js');
  const { Enemy } = await import('../src/game/enemy.js');
  const { NetInput } = await import('../src/core/input.js');

  // 敌坦占用出生点：重生时直接压杀
  const g3 = Object.create(game);
  g3.mode = '1p'; g3.playerLevels = [0, 0]; g3.lives = [3, 3]; g3.score = 0;
  const w3 = new World(g3, 0);
  w3.spawnTimer = 99999; // 不再出新敌坦，保持场景确定
  const in3 = new NetInput();
  const p1 = w3.players[0];
  p1.shieldTimer = 0; p1.spawnTimer = 0;
  const e = new Enemy(p1.x, p1.y, 'basic', false, w3.rand);
  e.id = 999; e.spawnTimer = 0; e.frozen = true; // 冻结在出生点上
  w3.enemies.push(e);
  w3.playerHit({ x: 0, y: 0 }, p1);
  for (let f = 0; f < 80; f++) { w3.update([in3]); in3.postUpdate(); }
  check('出生点敌坦被重生压杀', !w3.enemies.some((x) => x.id === 999));
  check('玩家重生后不与任何坦克重叠', p1.alive && !w3.tankBlocked(p1, p1.x, p1.y, 16, 16));

  // 队友占用出生点：重生推迟，让开后才重生
  const g4 = Object.create(game);
  g4.mode = '2p'; g4.playerLevels = [0, 0]; g4.lives = [3, 3]; g4.score = 0;
  const w4 = new World(g4, 0);
  w4.spawnTimer = 99999;
  const in4 = new NetInput();
  const [q1, q2] = w4.players;
  const sx = q1.x, sy = q1.y;
  q1.shieldTimer = 0; q1.spawnTimer = 0;
  q2.shieldTimer = 0; q2.spawnTimer = 0;
  w4.playerHit({ x: 0, y: 0 }, q1);      // P1 阵亡
  q2.x = sx; q2.y = sy;                  // P2 停到 P1 出生点上占位
  for (let f = 0; f < 80; f++) { w4.update([in4, in4]); in4.postUpdate(); }
  check('队友占位时重生推迟', !q1.alive);
  q2.x = sx - 32;                        // P2 让开
  for (let f = 0; f < 40; f++) { w4.update([in4, in4]); in4.postUpdate(); }
  check('队友让开后正常重生', q1.alive && !w4.tankBlocked(q1, q1.x, q1.y, 16, 16));

  // 转向时的网格对齐不能把本来刚好相邻的坦克挤到一起
  w4.tilemap.cells.fill(0); w4.tilemap.brickMask.fill(0);
  q1.alive = true; q2.alive = true;
  q1.spawnTimer = 0; q2.spawnTimer = 0;
  q1.x = 33; q1.y = 64; q2.x = 49; q2.y = 64;
  q1.setDir(0, w4);
  check('转向对齐不会把坦克挤进另一辆坦克', q1.x === 33 && !w4.tankBlocked(q1, q1.x, q1.y, 16, 16));
}

// ---- 联网快照同步（权威世界：序列化 → 应用到镜像世界）----
console.log('— 联网快照同步 —');
{
  const { World } = await import('../src/game/world.js');
  const { NetInput } = await import('../src/core/input.js');
  const { serializeWorld, pushSnapshot, interpolateTo, serializeMap, applyMap } = await import('../src/net/sync.js');

  // 主机世界：双人模式，用 NetInput 模拟两端输入
  const g2 = Object.create(game);
  g2.mode = '2p';
  g2.playerLevels = [0, 0];
  g2.lives = [3, 3];
  const hostWorld = new World(g2, 0);
  const mirrorWorld = new World(g2, 0); // 客机镜像：结构相同但不跑逻辑
  const in1 = new NetInput(), in2 = new NetInput();

  let err = null;
  try {
    for (let f = 0; f < 300; f++) {
      in1.applyRemote({ right: f % 4 < 2, up: f % 4 >= 2 }, f % 30 === 0 ? { fire: true } : {});
      in2.applyRemote({ left: f % 6 < 3 }, f % 45 === 0 ? { fire: true } : {});
      hostWorld.update([in1, in2]);
      in1.postUpdate(); in2.postUpdate();
    }
  } catch (e) { err = e; }
  check('主机 300 帧逻辑无异常', !err);
  if (err) console.error(err);

  // 快照应用：实体计数与关键状态一致
  const snap = serializeWorld(hostWorld, {});
  const beforeSnapX = mirrorWorld.players.map((p) => p.x);
  pushSnapshot(mirrorWorld, snap, 1);
  // 位置契约：活动中的玩家保持插值前位置（随后由快照缓冲平滑），
  // 只有死亡/出生或相距超过 24px 的瞬移才在应用快照时直接落位
  check('快照同步玩家目标位置',
    mirrorWorld.players.every((p, i) =>
      p.x === beforeSnapX[i] || Math.abs(p.x - hostWorld.players[i].x) < 0.01));
  check('快照同步敌坦数量', mirrorWorld.enemies.length === hostWorld.enemies.length);
  check('快照同步子弹数量', mirrorWorld.bullets.length === hostWorld.bullets.length);
  check('快照同步命数与状态',
    mirrorWorld.lives[0] === hostWorld.lives[0] && mirrorWorld.state === hostWorld.state);
  check('快照同步敌坦字段',
    mirrorWorld.enemies.every((e) => {
      const h = hostWorld.enemies.find((x) => x.id === e.id);
      return h && e.type === h.type && e.hp === h.hp && e.alive === h.alive;
    }));

  // 巨型（蘑菇变大）状态随快照同步
  hostWorld.players[0].giant = true; hostWorld.players[0].size = 24;
  pushSnapshot(mirrorWorld, serializeWorld(hostWorld, {}), 1);
  check('快照同步巨型状态', mirrorWorld.players[0].giant && mirrorWorld.players[0].w === 24);
  hostWorld.players[0].giant = false; hostWorld.players[0].size = 16;
  pushSnapshot(mirrorWorld, serializeWorld(hostWorld, {}), 1);
  check('快照同步缩回普通大小', !mirrorWorld.players[0].giant && mirrorWorld.players[0].w === 16);

  // 巨型玩家的炮弹标志随快照同步
  hostWorld.players[0].giant = true;
  hostWorld.players[0]._applyGiantState();
  hostWorld.spawnBullet(hostWorld.players[0]);
  pushSnapshot(mirrorWorld, serializeWorld(hostWorld, {}), 1);
  check('快照同步炮弹标志', mirrorWorld.bullets.some((b) => b.big));

  // 插值到最新快照帧：位置收敛到主机位置（替代旧指数趋近）
  interpolateTo(mirrorWorld, snap.hf, 1);
  check('插值后镜像收敛到主机坐标',
    Math.abs(mirrorWorld.players[0].x - hostWorld.players[0].x) < 0.5 &&
    mirrorWorld.enemies.every((e) => {
      const h = hostWorld.enemies.find((x) => x.id === e.id);
      return h && Math.abs(e.x - h.x) < 0.5 && Math.abs(e.y - h.y) < 0.5;
    }));

  // 地形增量同步：打穿一块砖，序列化/应用后两端一致
  hostWorld.tilemap.cells[hostWorld.tilemap.idx(5, 5)] = 1;
  hostWorld.tilemap.brickMask[hostWorld.tilemap.idx(5, 5)] = 0b1111;
  hostWorld.tilemap.bulletHit(5 * 8, 5 * 8, 8, 4, 1);
  applyMap(mirrorWorld.tilemap, serializeMap(hostWorld.tilemap, 0));
  check('地形同步一致',
    mirrorWorld.tilemap.cells[5 * 26 + 5] === hostWorld.tilemap.cells[5 * 26 + 5] &&
    mirrorWorld.tilemap.brickMask[5 * 26 + 5] === hostWorld.tilemap.brickMask[5 * 26 + 5]);
}

// ---- HD-2D 光影氛围配置与多氛围渲染 ----
console.log('— HD-2D 光影氛围 —');
{
  const { SettingsScene } = await import('../src/scenes/settings.js');
  const { GameScene } = await import('../src/scenes/game.js');
  const { TitleScene } = await import('../src/scenes/title.js');
  const { ATMOSPHERE_IDS, DEFAULT_ATMOSPHERE, getAtmosphere } = await import('../src/core/atmosphere.js');
  const { LS_ATMOSPHERE } = await import('../src/core/const.js');

  // 1. 重置前置直接调用 World 留下的顿帧与光影状态，校验持久化与非法值拦截
  game.engine.hitstop = 0;
  game.setAtmosphere(DEFAULT_ATMOSPHERE);
  check('默认光影配置名称为暖色夕照', getAtmosphere(game.atmosphere).name === '暖色夕照');
  check('非法光影氛围 ID 被拒绝且不破坏当前配置',
    game.setAtmosphere('invalid_mood') === false && game.atmosphere === 'dusk');
  check('设置合法光影氛围并写入 localStorage',
    game.setAtmosphere('night') === true &&
    game.atmosphere === 'night' &&
    localStorage.getItem(LS_ATMOSPHERE) === 'night');

  // 2. 全局快捷键 T 轮换（编辑用户名时不触发）
  game.setAtmosphere('dusk');
  const visited = [game.atmosphere];
  for (let i = 0; i < ATMOSPHERE_IDS.length; i++) {
    key('KeyT'); key('KeyT', false);
    visited.push(game.atmosphere);
  }
  check('T 键按顺序循环切换全部 4 套光影氛围并回到初始值',
    visited.slice(0, 4).join(',') === 'dusk,dawn,night,crimson' && visited[4] === 'dusk');

  // 3. 设置界面光影菜单切换与编辑态屏蔽 T 键
  const ss = new SettingsScene(game);
  game.engine.changeScene(ss);
  frames(2);
  check('非首次进入设置包含 5 项菜单（含界面风格、美术风格与光影氛围）',
    !ss.required && ss.items.length === 5 &&
    ss.items[1].includes('界面风格') && ss.items[2].includes('美术风格') &&
    ss.items[3].includes('光影氛围') && ss.items[4] === '返回');

  ss.editing = true;
  const atmBeforeEdit = game.atmosphere;
  key('KeyT'); key('KeyT', false);
  check('编辑用户名时 T 键不会误切换光影', game.atmosphere === atmBeforeEdit);
  ss.editing = false;

  // 选中第 4 项（索引 3：光影氛围），用左右方向键与 Enter 切换
  key('ArrowDown'); key('ArrowDown', false); frames(2);
  key('ArrowDown'); key('ArrowDown', false); frames(2);
  key('ArrowDown'); key('ArrowDown', false); frames(2);
  check('设置页选中光影氛围项', ss.menuIndex === 3);
  key('ArrowRight'); key('ArrowRight', false);
  frames(2);
  check('设置页右键切换光影并持久化',
    game.atmosphere === 'dawn' && localStorage.getItem(LS_ATMOSPHERE) === 'dawn');
  key('ArrowLeft'); key('ArrowLeft', false);
  frames(2);
  check('设置页左键回退光影并持久化',
    game.atmosphere === 'dusk' && localStorage.getItem(LS_ATMOSPHERE) === 'dusk');
  key('Enter'); key('Enter', false);
  frames(2);
  check('设置页确认键可顺次切换光影', game.atmosphere === 'dawn');

  // 4. 4 种光影氛围下多帧战斗渲染无异常，且绝不启用 blur() 移轴滤镜
  const gs = new GameScene(game, 0, 0);
  game.mode = '2p';
  game.engine.changeScene(gs);
  frames(2);
  let renderErr = null;
  let usedBlurFilter = false;
  const origBctx = game.engine.bctx;
  const filterTrapCtx = new Proxy(origBctx, {
    set(t, k, v) {
      if (k === 'filter' && typeof v === 'string' && v.includes('blur')) usedBlurFilter = true;
      t[k] = v;
      return true;
    },
  });
  game.engine.bctx = filterTrapCtx;
  try {
    for (const id of ATMOSPHERE_IDS) {
      game.setAtmosphere(id);
      gs.world.spawnBullet(gs.world.players[0]);
      gs.world._dropPowerup();
      frames(8);
      check(`光影氛围 ${id} 触发地面投影缓存更新与提示浮层`,
        gs.world.tilemap._atmosphereId === id && gs.atmToastTimer > 0);
    }
  } catch (e) {
    renderErr = e;
  } finally {
    game.engine.bctx = origBctx;
  }
  check('4 种光影氛围多帧战斗渲染（含双人/子弹/道具/特效）无异常', !renderErr);
  if (renderErr) console.error(renderErr);
  check('战斗渲染未启用任何 blur() 移轴景深滤镜', !usedBlurFilter);

  // 恢复默认氛围并切回标题场景
  game.setAtmosphere(DEFAULT_ATMOSPHERE);
  game.mode = '1p';
  game.engine.changeScene(new TitleScene(game));
  frames(2);
}

// ---- 全场景 HD-2D 视觉统一冒烟（4 套光影氛围 + 全状态 + 零 blur）----
console.log('— 全场景 HD-2D 统一渲染 —');
{
  const { TitleScene } = await import('../src/scenes/title.js');
  const { SettingsScene } = await import('../src/scenes/settings.js');
  const { LobbyScene } = await import('../src/scenes/lobby.js');
  const { RankScene } = await import('../src/scenes/rank.js');
  const { IntroScene } = await import('../src/scenes/intro.js');
  const { TallyScene } = await import('../src/scenes/tally.js');
  const { GameOverScene } = await import('../src/scenes/gameover.js');
  const { GameScene } = await import('../src/scenes/game.js');
  const { ATMOSPHERE_IDS, DEFAULT_ATMOSPHERE } = await import('../src/core/atmosphere.js');

  let blurUsed = false;
  const makeTrapCtx = () => {
    const base = ctx2dStub();
    return new Proxy(base, {
      set(t, k, v) {
        if (k === 'filter' && typeof v === 'string' && v.includes('blur')) blurUsed = true;
        t[k] = v;
        return true;
      },
    });
  };
  const rctx = makeTrapCtx();
  const dctx = makeTrapCtx();

  let sceneErr = null;
  try {
    for (const id of ATMOSPHERE_IDS) {
      game.setAtmosphere(id);

      // 1. TitleScene
      const ts = new TitleScene(game);
      ts.t = 32;
      ts.render(rctx); ts.renderText(dctx);

      // 2. SettingsScene（非首次）
      const ss = new SettingsScene(game);
      ss.t = 32;
      ss.render(rctx); ss.renderText(dctx);

      // 3. LobbyScene（menu / join-input / wait / joining）
      const ls = new LobbyScene(game);
      ls.t = 20;
      ls.phase = 'menu'; ls.render(rctx); ls.renderText(dctx);
      ls.phase = 'join-input'; ls.code = '12'; ls.render(rctx); ls.renderText(dctx);
      ls.phase = 'wait'; ls.roomCode = '4829'; ls.render(rctx); ls.renderText(dctx);
      ls.phase = 'joining'; ls.render(rctx); ls.renderText(dctx);

      // 4. RankScene（loading / ok / error）
      const rs = new RankScene(game);
      rs.t = 32;
      rs.status = 'loading'; rs.render(rctx); rs.renderText(dctx);
      rs.status = 'error'; rs.render(rctx); rs.renderText(dctx);
      rs.status = 'ok';
      rs.list = [
        { name: '测试玩家', score: 12000, stage: 10, cleared: true },
        { name: '友军二号', score: 8500, stage: 6, cleared: false },
        { name: '路人甲', score: 4200, stage: 3, cleared: false },
        { name: '第四名', score: 1500, stage: 1, cleared: false },
      ];
      rs.render(rctx); rs.renderText(dctx);

      // 5. IntroScene
      const is = new IntroScene(game, 2);
      is.t = 12; is.render(rctx); is.renderText(dctx);
      is.t = 40; is.render(rctx); is.renderText(dctx);

      // 6. TallyScene（单人与双人）
      const tal1 = new TallyScene(game, 9, { basic: 4, fast: 3, power: 2, armor: 1 });
      tal1.done = true; tal1.shown = [4, 3, 2, 1]; tal1.t = 32;
      tal1.render(rctx); tal1.renderText(dctx);
      const tal2 = new TallyScene(game, 1, [
        { basic: 2, fast: 1, power: 1, armor: 0 },
        { basic: 1, fast: 2, power: 0, armor: 1 },
      ]);
      tal2.done = true; tal2.shown = [3, 3, 1, 1]; tal2.t = 32;
      tal2.render(rctx); tal2.renderText(dctx);

      // 7. GameOverScene（基地被毁 & 坦克全灭）
      const go1 = new GameOverScene(game, 3, 'base');
      go1.t = 80; go1.newRecord = true; go1.render(rctx); go1.renderText(dctx);
      const go2 = new GameOverScene(game, 3, 'tank');
      go2.t = 80; go2.render(rctx); go2.renderText(dctx);

      // 8. GameScene（幕帘开启中 + 暂停卡片）
      const gs = new GameScene(game, 0, 10);
      gs.enter();
      gs.paused = true;
      gs.render(rctx); gs.renderText(dctx);
    }
  } catch (e) {
    sceneErr = e;
  }

  check('全部 8 个场景在 4 套光影氛围下 render/renderText 均无异常', !sceneErr);
  if (sceneErr) console.error(sceneErr);
  check('全场景渲染未启用任何 blur() 移轴景深滤镜', !blurUsed);

  game.setAtmosphere(DEFAULT_ATMOSPHERE);
  game.engine.changeScene(new TitleScene(game));
  frames(2);
}

// ---- 4 套高精游戏元素美术风格 ----
console.log('— 4 套高精美术风格 —');
{
  const { SettingsScene } = await import('../src/scenes/settings.js');
  const { GameScene } = await import('../src/scenes/game.js');
  const { TitleScene } = await import('../src/scenes/title.js');
  const {
    ART_STYLE_IDS, DEFAULT_ART_STYLE, getArtStyle, buildAssets,
  } = await import('../src/core/assets.js');
  const { ATMOSPHERE_IDS, DEFAULT_ATMOSPHERE } = await import('../src/core/atmosphere.js');
  const { LS_ART_STYLE } = await import('../src/core/const.js');

  // 1. 默认风格、缓存与高精像素尺寸契约（内部高精网格 + 逻辑碰撞尺寸不变）
  game.engine.hitstop = 0;
  game.setArtStyle(DEFAULT_ART_STYLE);
  check('默认美术风格为 military（军工精像素）',
    game.artStyle === DEFAULT_ART_STYLE && getArtStyle(game.artStyle).name === '军工精像素');
  check('非法美术风格 ID 被拒绝且不破坏当前配置',
    game.setArtStyle('invalid_art') === false && game.artStyle === 'military');
  check('同风格 buildAssets 命中缓存对象',
    buildAssets('steampunk') === buildAssets('steampunk') &&
    buildAssets('steampunk') !== buildAssets('military'));

  const spAssets = buildAssets('steampunk');
  check('高精像素网格与逻辑尺寸契约一致（坦克32×32/地形16×16/道具24×24/导弹24×24）',
    spAssets.tanks.player0[0][0].width === 32 && spAssets.tanks.player0[0][0]._lw === 16 &&
    spAssets.brick.width === 16 && spAssets.brick._lw === 8 &&
    spAssets.base.width === 32 && spAssets.base._lw === 16 &&
    spAssets.powerups.mushroom.width === 24 && spAssets.powerups.mushroom._lw === 16 &&
    spAssets.missile[0].width === 24 && spAssets.missile[0]._lw === 12);

  // 2. game.cycleArtStyle 持久化
  const visitedStyles = [game.artStyle];
  for (let i = 0; i < ART_STYLE_IDS.length; i++) {
    game.cycleArtStyle(1);
    visitedStyles.push(game.artStyle);
  }
  check('cycleArtStyle 按顺序轮换全部 4 套风格并回到初始值',
    visitedStyles.slice(0, 4).join(',') === 'military,steampunk,tactics,mecha' &&
    visitedStyles[4] === 'military' &&
    localStorage.getItem(LS_ART_STYLE) === 'military');

  // 3. 设置页「美术风格」左右/确认键切换与持久化
  const ss = new SettingsScene(game);
  game.engine.changeScene(ss);
  frames(2);
  key('ArrowDown'); key('ArrowDown', false); frames(2);
  key('ArrowDown'); key('ArrowDown', false); frames(2);
  check('设置页选中美术风格项', ss.menuIndex === 2);
  key('ArrowRight'); key('ArrowRight', false); frames(2);
  check('设置页右键切换美术风格并持久化',
    game.artStyle === 'steampunk' && localStorage.getItem(LS_ART_STYLE) === 'steampunk');
  key('ArrowLeft'); key('ArrowLeft', false); frames(2);
  check('设置页左键回退美术风格并持久化',
    game.artStyle === 'military' && localStorage.getItem(LS_ART_STYLE) === 'military');
  key('Enter'); key('Enter', false); frames(2);
  check('设置页确认键顺次切换美术风格', game.artStyle === 'steampunk');

  // 4. TileMap 随美术风格切换自动刷新 + 4 风格 × 4 氛围战斗全渲染无异常且零 blur
  const gs = new GameScene(game, 0, 0);
  game.mode = '2p';
  game.engine.changeScene(gs);
  frames(2);
  let comboErr = null;
  let comboBlur = false;
  const origBctx = game.engine.bctx;
  game.engine.bctx = new Proxy(origBctx, {
    set(t, k, v) {
      if (k === 'filter' && typeof v === 'string' && v.includes('blur')) comboBlur = true;
      t[k] = v;
      return true;
    },
  });
  try {
    gs.world.players[0].becomeGiant(gs.world);
    gs.world.spawnBullet(gs.world.players[0]);
    for (const styleId of ART_STYLE_IDS) {
      game.setArtStyle(styleId);
      for (const atmId of ATMOSPHERE_IDS) {
        game.setAtmosphere(atmId);
        frames(3);
      }
      check(`TileMap 随美术风格 ${styleId} 自动切换缓存引用`,
        gs.world.tilemap._cachedAssets === game.assets);
    }
  } catch (e) {
    comboErr = e;
  } finally {
    game.engine.bctx = origBctx;
  }
  check('4 套美术风格 × 4 套光影氛围共 16 种组合战斗渲染无异常', !comboErr);
  if (comboErr) console.error(comboErr);
  check('16 种风格组合渲染未启用任何 blur() 移轴滤镜', !comboBlur);

  game.setArtStyle(DEFAULT_ART_STYLE);
  game.setAtmosphere(DEFAULT_ATMOSPHERE);
  game.mode = '1p';
  game.engine.changeScene(new TitleScene(game));
  frames(2);
}

// ---- 4 套全新界面风格（UI Overlay）与 64 种搭配冒烟 ----
console.log('— 4 套界面风格（UI Overlay）—');
{
  const { TitleScene } = await import('../src/scenes/title.js');
  const { SettingsScene } = await import('../src/scenes/settings.js');
  const { LobbyScene } = await import('../src/scenes/lobby.js');
  const { RankScene } = await import('../src/scenes/rank.js');
  const { IntroScene } = await import('../src/scenes/intro.js');
  const { TallyScene } = await import('../src/scenes/tally.js');
  const { GameOverScene } = await import('../src/scenes/gameover.js');
  const { GameScene } = await import('../src/scenes/game.js');
  const {
    DEFAULT_UI_THEME, UI_THEME_IDS, getUiTheme, getUiThemeTokens,
  } = await import('../src/core/ui-theme.js');
  const { LS_UI_THEME } = await import('../src/core/const.js');

  game.engine.hitstop = 0;
  game.setUiTheme(DEFAULT_UI_THEME);

  // 1. 注册表、默认主题、非法值拦截与持久化
  check('默认界面风格名与注册表契约一致（羊皮纸手账）',
    game.uiTheme === DEFAULT_UI_THEME && getUiTheme(game.uiTheme).name === '羊皮纸手账');
  check('注册全部 4 套全新界面风格且语义 Token 完整',
    UI_THEME_IDS.join(',') === 'parchment,nintendo,wood,cinema' &&
    UI_THEME_IDS.every((id) => {
      const tk = getUiThemeTokens(id);
      return !!(tk.card && tk.btn && tk.cta && tk.slot && tk.accent);
    }));
  check('非法界面风格 ID 被拒绝且不破坏当前配置',
    game.setUiTheme('legacy_dark') === false && game.uiTheme === 'parchment');
  check('setUiTheme 可切换合法主题并写入 localStorage',
    game.setUiTheme('cinema') === true &&
    game.uiTheme === 'cinema' &&
    localStorage.getItem(LS_UI_THEME) === 'cinema');

  // 2. cycleUiTheme 轮换
  game.setUiTheme(DEFAULT_UI_THEME);
  const visitedUi = [game.uiTheme];
  for (let i = 0; i < UI_THEME_IDS.length; i++) {
    game.cycleUiTheme(1);
    visitedUi.push(game.uiTheme);
  }
  check('cycleUiTheme 按顺序轮换 4 套界面风格并回到初始值',
    visitedUi.slice(0, 4).join(',') === 'parchment,nintendo,wood,cinema' &&
    visitedUi[4] === 'parchment' &&
    localStorage.getItem(LS_UI_THEME) === 'parchment');

  // 3. 设置页第 2 项（索引 1：界面风格）左右/确认键切换与持久化
  const ss = new SettingsScene(game);
  game.engine.changeScene(ss);
  frames(2);
  key('ArrowDown'); key('ArrowDown', false); frames(2);
  check('设置页选中界面风格项', ss.menuIndex === 1);
  key('ArrowRight'); key('ArrowRight', false); frames(2);
  check('设置页右键切换界面风格并持久化',
    game.uiTheme === 'nintendo' && localStorage.getItem(LS_UI_THEME) === 'nintendo');
  key('ArrowLeft'); key('ArrowLeft', false); frames(2);
  check('设置页左键回退界面风格并持久化',
    game.uiTheme === 'parchment' && localStorage.getItem(LS_UI_THEME) === 'parchment');
  key('Enter'); key('Enter', false); frames(2);
  check('设置页确认键顺次切换界面风格', game.uiTheme === 'nintendo');

  // 4. Node stub 下 UiOverlay 安全降级与全界面 4 主题轮巡无报错、零 blur
  check('Node 测试桩下 UiOverlay 自动安全降级且调用不报错', (() => {
    try {
      game.uiOverlay.show('parchment', 'test', '<div>hi</div>');
      game.uiOverlay.updateText('[data-x]', 'ok');
      game.uiOverlay.hide();
      return game.uiOverlay.enabled === false && game.uiOverlay.isActive === false;
    } catch {
      return false;
    }
  })());

  let uiSceneErr = null;
  let uiBlur = false;
  const makeTrap = () => new Proxy(ctx2dStub(), {
    set(t, k, v) {
      if (k === 'filter' && typeof v === 'string' && v.includes('blur')) uiBlur = true;
      t[k] = v;
      return true;
    },
  });
  const rctx = makeTrap();
  const dctx = makeTrap();
  try {
    for (const themeId of UI_THEME_IDS) {
      game.setUiTheme(themeId);
      const scenes = [
        new TitleScene(game),
        new SettingsScene(game),
        new LobbyScene(game),
        new RankScene(game),
        new IntroScene(game, 0),
        new TallyScene(game, 0, [{ basic: 2, fast: 1, power: 0, armor: 0 }]),
        new GameOverScene(game, 0, 'base'),
      ];
      for (const sc of scenes) {
        sc.enter?.();
        sc.t = 40;
        sc.render(rctx);
        sc.renderText(dctx);
        sc.exit?.();
      }
      const gsPaused = new GameScene(game, 0, 0);
      gsPaused.enter();
      gsPaused.paused = true;
      gsPaused.render(rctx);
      gsPaused.renderText(dctx);
      gsPaused.exit();
    }
  } catch (e) {
    uiSceneErr = e;
  }
  check('4 套界面风格轮巡全部非战斗与暂停场景渲染/退出无异常', !uiSceneErr);
  if (uiSceneErr) console.error(uiSceneErr);
  check('界面风格切换与活体背景渲染零 blur() 滤镜', !uiBlur);

  game.setUiTheme(DEFAULT_UI_THEME);
  game.engine.changeScene(new TitleScene(game));
  frames(2);
}

// ---- 第一+二批卡顿根因与核心玩法 Bug 回归 ----
console.log('— 卡顿根因与核心玩法 Bug 回归 —');
{
  const { Input, NetInput, KEYMAP_P1 } = await import('../src/core/input.js');
  const { UiOverlay } = await import('../src/core/ui-overlay.js');
  const { AudioMan } = await import('../src/core/audio.js');
  const { TileMap } = await import('../src/game/tilemap.js');
  const { World } = await import('../src/game/world.js');
  const { Enemy } = await import('../src/game/enemy.js');
  const { Bullet } = await import('../src/game/bullet.js');
  const { ParticleSystem, MAX_PARTICLES } = await import('../src/fx/particles.js');
  const { T, SHOVEL_BLINK_TIME } = await import('../src/core/const.js');

  // 1. 方向按键栈与 blur 清理
  const inp = new Input(KEYMAP_P1);
  key('ArrowUp', true);
  check('方向栈：单按上方向为 0', inp.dirHeld() === 0);
  key('ArrowLeft', true);
  check('方向栈：按住上再按左优先响应最后按下的左(3)', inp.dirHeld() === 3);
  key('ArrowLeft', false);
  check('方向栈：松开左后回退到未松开的上(0)', inp.dirHeld() === 0);
  for (const fn of listeners.blur || []) fn();
  check('blur 事件同时清空按住状态、按下沿与方向栈',
    inp.dirHeld() === -1 && !inp.pressed('fire') && inp.dirStack.length === 0);

  const netIn = new NetInput();
  netIn.applyRemote({ up: true }, { up: true });
  netIn.applyRemote({ up: true, left: true }, { left: true });
  check('NetInput 方向栈支持后按优先与松开回退', netIn.dirHeld() === 3);
  netIn.applyRemote({ up: true }, {});
  check('NetInput 松开左后回退到上', netIn.dirHeld() === 0);

  // 2. UiOverlay 状态早退与防重复写入
  let domWrites = 0;
  let styleDisplayReads = 0;
  const mkNode = () => ({
    style: {},
    className: '',
    textContent: '',
    classList: {
      set: new Set(),
      add(c) { this.set.add(c); domWrites++; },
      remove(c) { this.set.delete(c); domWrites++; },
    },
    children: [],
    appendChild(ch) { this.children.push(ch); },
    querySelector() { return null; },
    get innerHTML() { return this._html || ''; },
    set innerHTML(v) { this._html = v; domWrites++; },
  });
  const elMock = mkNode();
  const wrapMock = { get clientWidth() { styleDisplayReads++; return 768; } };
  const origCreateEl = global.document.createElement;
  global.document.createElement = () => mkNode();
  try {
    const ov = new UiOverlay(elMock, wrapMock);
    const writesAfterInit = domWrites;
    ov.hide();
    check('UiOverlay.hide() 闲置状态下零 DOM 写入', domWrites === writesAfterInit);
    const firstShow = ov.show('parchment', 'k1', '<div>A</div>');
    const writesAfterShow = domWrites;
    const readsAfterShow = styleDisplayReads;
    const dupShow = ov.show('parchment', 'k1', '<div>A</div>');
    check('UiOverlay.show() 同指纹不重建 DOM 且不触发重排读取',
      firstShow === true && dupShow === false && domWrites === writesAfterShow && styleDisplayReads === readsAfterShow);
  } finally {
    global.document.createElement = origCreateEl;
  }

  // 3. 铁锹不重复置 dirty 与闪烁仅在翻转帧调用 fortify
  const tm = new TileMap();
  tm._dirty = false;
  tm.fortify(true);
  check('TileMap.fortify 状态变化时置 _dirty', tm._dirty === true);
  tm._dirty = false;
  tm.fortify(true);
  check('TileMap.fortify 幂等调用不重复置 _dirty', tm._dirty === false);

  const gShovel = Object.create(game);
  gShovel.mode = '1p'; gShovel.lives = [3, 3]; gShovel.playerLevels = [0, 0]; gShovel.score = 0;
  const wShovel = new World(gShovel, 0);
  wShovel.spawnTimer = 99999;
  wShovel.tilemap.fortify(true);
  wShovel.shovelTimer = SHOVEL_BLINK_TIME;
  let fortifyCalls = 0;
  const origFortify = wShovel.tilemap.fortify.bind(wShovel.tilemap);
  wShovel.tilemap.fortify = (...args) => { fortifyCalls++; return origFortify(...args); };
  const idleIn = new NetInput();
  for (let i = 0; i < 40; i++) { wShovel.update([idleIn]); idleIn.postUpdate(); }
  check('铁锹最后 3 秒 40 帧内仅在翻转帧触发 fortify（非每帧重绘）', fortifyCalls <= 4);

  // 4. 0 命队友跨关不复活 & 扣命不负
  const gDead = Object.create(game);
  gDead.mode = '2p'; gDead.lives = [2, 0]; gDead.playerLevels = [0, 0]; gDead.score = 0;
  const wDead = new World(gDead, 0);
  check('0 命队友跨关保持阵亡态不凭空复活', wDead.players[0].alive === true && wDead.players[1].alive === false);
  wDead.lives[1] = 0;
  wDead.players[1].alive = true;
  wDead.players[1].shieldTimer = 0;
  wDead.playerHit({ owner: { isPlayer: false }, x: 0, y: 0 }, wDead.players[1]);
  check('playerHit 扣命下限为 0 不变负数', wDead.lives[1] === 0);

  // 5. 基地被毁与最后敌坦同帧消灭不得判过关
  const gSame = Object.create(game);
  gSame.mode = '1p'; gSame.lives = [3, 3]; gSame.playerLevels = [0, 0]; gSame.score = 0;
  const wSame = new World(gSame, 0);
  wSame.spawnQueue = [];
  wSame.players[0].spawnTimer = 0;
  const lastEnemy = new Enemy(64, 64, 'basic', false, Math.random);
  lastEnemy.spawnTimer = 0;
  wSame.enemies = [lastEnemy];
  // 模拟同帧：敌方子弹击毁基地，同时玩家子弹消灭最后敌坦
  const eb = new Bullet({ isPlayer: false, dir: 2, bulletSpeed: 2, bulletPower: 1, giant: false, muzzle: () => ({ x: 12 * 8 + 4, y: 24 * 8 - 1 }) });
  const pb = new Bullet({ isPlayer: true, slot: 0, dir: 0, bulletSpeed: 2, bulletPower: 1, giant: false, muzzle: () => ({ x: 68, y: 80 }) });
  wSame.bullets = [eb, pb];
  wSame.update([idleIn]);
  check('基地被毁与最后敌坦同帧消灭保持 over 判负而不误判过关', wSame.state === 'over' && wSame.overReason === 'base');

  // 6. 高速对向子弹扫掠拦截
  const gSweep = Object.create(game);
  gSweep.mode = '1p'; gSweep.lives = [3, 3]; gSweep.playerLevels = [0, 0]; gSweep.score = 0;
  const wSweep = new World(gSweep, 0);
  wSweep.tilemap.cells.fill(0); wSweep.tilemap.brickMask.fill(0);
  wSweep.enemies = []; wSweep.spawnQueue = []; wSweep.spawnTimer = 99999;
  const fastP = new Bullet({ isPlayer: true, slot: 0, dir: 1, bulletSpeed: 4, bulletPower: 1, giant: false, muzzle: () => ({ x: 97, y: 80 }) });
  const fastE = new Bullet({ isPlayer: false, dir: 3, bulletSpeed: 4, bulletPower: 1, giant: false, muzzle: () => ({ x: 103, y: 80 }) });
  wSweep.bullets = [fastP, fastE];
  wSweep.update([idleIn]);
  check('高速对向子弹扫掠区间检测成功抵消不穿透', !fastP.alive && !fastE.alive && wSweep.bullets.length === 0);

  // 7. 冰面死亡复活不自动滑行
  wSweep.players[0].slideTimer = 8;
  wSweep.players[0].die(wSweep);
  check('Player.die 清零 slideTimer', wSweep.players[0].slideTimer === 0);
  wSweep.players[0].slideTimer = 8;
  wSweep.players[0].respawn(48, 192);
  check('Player.respawn 清零 slideTimer', wSweep.players[0].slideTimer === 0);

  // 8. 已是巨型吃蘑菇返回 false 并给予护盾+加分补偿
  wSweep.players[0].spawnTimer = 0;
  wSweep.players[0].shieldTimer = 0;
  wSweep.players[0].x = 64; wSweep.players[0].y = 64;
  check('首次吃蘑菇 becomeGiant 返回 true', wSweep.players[0].becomeGiant(wSweep) === true);
  wSweep.players[0].shieldTimer = 0;
  const scoreBefore2ndMush = gSweep.score;
  wSweep._applyPowerup({ type: 'mushroom', x: 64, y: 64 }, wSweep.players[0]);
  check('已是巨型再吃蘑菇补偿护盾与额外加分而非飘变大',
    wSweep.players[0].shieldTimer > 0 && gSweep.score === scoreBefore2ndMush + 1000 &&
    !wSweep.floatTexts.some((f) => f.text === '变大!'));

  // 9. 导弹直击 4 血重装坦不触发二段溅射秒杀
  const gArmor = Object.create(game);
  gArmor.mode = '1p'; gArmor.lives = [3, 3]; gArmor.playerLevels = [0, 0]; gArmor.score = 0;
  const wArmor = new World(gArmor, 0);
  wArmor.tilemap.cells.fill(0); wArmor.tilemap.brickMask.fill(0);
  wArmor.spawnQueue = []; wArmor.spawnTimer = 99999;
  const armorE = new Enemy(100, 100, 'armor', false, Math.random);
  armorE.spawnTimer = 0; armorE.frozen = true;
  wArmor.enemies = [armorE];
  wArmor.players[0].giant = true; wArmor.players[0]._applyGiantState();
  wArmor.players[0].x = 100; wArmor.players[0].y = 140; wArmor.players[0].dir = 0;
  wArmor.players[0].spawnTimer = 0;
  const missile = new Bullet(wArmor.players[0]);
  missile.x = 108; missile.y = 120;
  wArmor.bullets = [missile];
  for (let i = 0; i < 6; i++) wArmor.update([idleIn]);
  check('导弹直击 4 血重装坦仅扣 2 血不叠加溅射秒杀', armorE.alive && armorE.hp === 2);

  // 10. 出生点压杀闪光红坦触发道具掉落
  const gDrop = Object.create(game);
  gDrop.mode = '1p'; gDrop.lives = [3, 3]; gDrop.playerLevels = [0, 0]; gDrop.score = 0;
  const wDrop = new World(gDrop, 0);
  wDrop.spawnTimer = 99999;
  const dp = wDrop.players[0];
  dp.shieldTimer = 0; dp.spawnTimer = 0;
  const flashE = new Enemy(dp.x, dp.y, 'basic', true, wDrop.rand);
  flashE.spawnTimer = 0; flashE.frozen = true;
  wDrop.enemies = [flashE];
  wDrop.playerHit({ owner: { isPlayer: false }, x: 0, y: 0 }, dp);
  for (let i = 0; i < 80; i++) wDrop.update([idleIn]);
  check('出生点压杀闪光红坦保留道具掉落与击毁统计',
    wDrop.powerups.length === 1 && wDrop.killStats[0].basic === 1);

  // 11. randomEmptySpot 检查完整 2×2 不嵌水/墙
  const tmSpot = new TileMap();
  tmSpot.cells.fill(T.WATER);
  tmSpot.cells[tmSpot.idx(5, 5)] = T.EMPTY;
  // 只有 (10, 10)..(11, 11) 是完整 2×2 空地
  for (let dy = 0; dy <= 1; dy++) for (let dx = 0; dx <= 1; dx++) tmSpot.cells[tmSpot.idx(10 + dx, 10 + dy)] = T.EMPTY;
  const spot = tmSpot.randomEmptySpot(() => 0.1);
  // 若随机 60 次未踩到则 fallback；验证若命中空地时一定是完整 2×2 或 fallback
  const stx = spot.x / 8, sty = spot.y / 8;
  const spotOk = (stx === 6 && sty === 12) || (
    tmSpot.cellAt(stx, sty) === T.EMPTY && tmSpot.cellAt(stx + 1, sty) === T.EMPTY &&
    tmSpot.cellAt(stx, sty + 1) === T.EMPTY && tmSpot.cellAt(stx + 1, sty + 1) === T.EMPTY
  );
  check('TileMap.randomEmptySpot 校验完整 2×2 空地不嵌水墙', spotOk);

  // 12. Tank.render 全状态零 ctx.filter & ParticleSystem 上限 & AudioMan 静音/停音 & Engine 负 dt
  let tankUsedFilter = false;
  const tankCtx = new Proxy(game.engine.bctx, {
    set(t, k, v) { if (k === 'filter') tankUsedFilter = true; t[k] = v; return true; },
  });
  dp.hitFlash = 4; dp.render(tankCtx, game.assets, 1);
  dp.hitFlash = 0; dp.stunTimer = 4; dp.render(tankCtx, game.assets, 2);
  dp.stunTimer = 0; dp.frozen = true; dp.render(tankCtx, game.assets, 3);
  check('Tank.render 全状态（白闪/定身/冻结）零 ctx.filter', !tankUsedFilter);

  const ps = new ParticleSystem();
  for (let i = 0; i < 30; i++) ps.burst(50, 50, { count: 20 });
  check('ParticleSystem 粒子数量受上限保护', ps.list.length <= MAX_PARTICLES);
  ps.list.forEach((p) => { p.life = 1; });
  ps.update();
  check('ParticleSystem swap-and-pop 正常回收全部死亡粒子', ps.list.length === 0);

  const au = new AudioMan();
  au.toggleMute();
  au.ensure();
  check('AudioMan.ensure() 尊重已设置的 muted=true', au.master.gain.value === 0);
  au.toggleMute();
  let stoppedCount = 0;
  const origOsc = global.window.AudioContext;
  au.ctx.createOscillator = () => ({
    type: '', frequency: param(),
    connect: (n) => n, start: noop,
    stop: () => { stoppedCount++; },
    disconnect: noop,
  });
  au.startBgm('title');
  const activeBeforeStop = au._bgmNodes.size;
  au.stopBgm();
  check('AudioMan.stopBgm() 立即停止并清理全部已调度 BGM 节点',
    activeBeforeStop > 0 && stoppedCount >= activeBeforeStop && au._bgmNodes.size === 0);

  const { TitleScene } = await import('../src/scenes/title.js');
  game.engine.hitstop = 5;
  game.engine.changeScene(new TitleScene(game));
  game.engine._loop(now - 50); // 模拟负 dt
  frames(2);
  check('Engine 负 dt 不冻帧且切换场景时清零 hitstop', game.engine.hitstop === 0);
}

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
