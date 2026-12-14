// 联机协议 v3 测试：服务端权威、延迟抖动、开火确认、恢复连接和真实服务器
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { NetInput } from '../src/core/input.js';
import { World } from '../src/game/world.js';
import { NetGameController, NetGameSession } from '../src/net/session.js';
import { pushSnapshot, serializeWorld } from '../src/net/sync.js';
import { GameRegistry, PROTOCOL_VERSION, RealtimeGameService } from '../server/runtime/realtime-service.js';
import { tankGameDefinition } from '../server/games/tank-match.js';
import { LeaderboardStore } from '../server/leaderboard.js';

const noop = () => {};
let pass = 0;
let fail = 0;

function check(name, condition) {
  if (condition) { pass++; console.log('  ✓', name); }
  else { fail++; console.log('  ✗', name); }
}

function makeSocket(onSend = null) {
  return {
    readyState: 1,
    messages: [],
    send(raw) {
      const message = JSON.parse(raw);
      this.messages.push(message);
      if (onSend) onSend(message);
    },
    terminate() { this.readyState = 3; },
  };
}

function lastMessage(socket, type) {
  return [...socket.messages].reverse().find((message) => message.t === type);
}

function makeGame() {
  const audio = {};
  for (const name of [
    'shoot', 'hitWall', 'hitSteel', 'hitTank', 'explodeSmall', 'explodeBig',
    'powerupSpawn', 'powerupPick', 'grenade', 'oneUp', 'shovel', 'freeze',
    'respawn', 'victory', 'gameOver', 'stageStart', 'pause',
  ]) audio[name] = noop;
  return {
    mode: 'net',
    engine: { frame: 0, addHitstop: noop, changeScene: noop },
    audio,
    input: new NetInput(),
    inputs: [new NetInput(), new NetInput()],
    assets: {},
    score: 0,
    hiScore: 0,
    lives: [3, 3],
    playerLevels: [0, 0],
    addScore(points) { this.score += points; },
    resetRun() { this.score = 0; this.lives = [3, 3]; this.playerLevels = [0, 0]; },
  };
}

console.log('— 通用实时对局运行时 —');
{
  let clock = 1_000;
  const registry = new GameRegistry().register(tankGameDefinition);
  registry.register({
    id: 'test-game',
    validateInput: () => true,
    createMatch: () => ({ marker: '独立适配器' }),
  });
  check('游戏注册表可以挂接其他游戏适配器', registry.get('test-game').createMatch().marker === '独立适配器');

  const service = new RealtimeGameService(registry, { now: () => clock, reconnectMs: 30_000 });
  const host = makeSocket();
  const guest = makeSocket();
  service.attach(host);
  service.attach(guest);
  service.handleMessage(host, { t: 'create', protocol: PROTOCOL_VERSION, game: 'tank' });
  const created = lastMessage(host, 'created');
  service.handleMessage(guest, { t: 'join', protocol: PROTOCOL_VERSION, code: created.code });
  const joined = lastMessage(guest, 'joined');
  check('创建与加入得到不同席位和恢复令牌',
    created.slot === 0 && joined.slot === 1 && created.token && joined.token && created.token !== joined.token);

  service.handleMessage(host, { t: 'command', epoch: created.epoch, command: 'ready', phaseId: 1 });
  service.handleMessage(guest, { t: 'command', epoch: joined.epoch, command: 'ready', phaseId: 1 });
  service.tick();
  const room = service.rooms.get(created.code);
  const match = room.match;
  check('双方准备后由服务器创建权威世界', match.phase === 'playing' && match.world instanceof World);

  match.world.players.forEach((player) => { player.spawnTimer = 0; });
  match.world.enemies = [];
  match.world.spawnQueue = [{ type: 'basic', hasPowerup: false }];
  match.world.spawnTimer = 99_999;
  const startX = match.world.players[1].x;
  service.handleMessage(guest, {
    t: 'input', epoch: joined.epoch, frames: [
      { seq: 1, held: { right: true }, fireSeq: 1, viewFrame: match.frame },
      { seq: 2, held: { right: true }, viewFrame: match.frame },
      { seq: 3, held: { right: true }, viewFrame: match.frame },
    ],
  });
  for (let i = 0; i < 4; i++) service.tick();
  const snap = lastMessage(guest, 'snap');
  const fireResults = guest.messages.filter((message) => message.t === 'fire-result' && message.fireSeq === 1);
  const hostHeardShot = host.messages.some((message) =>
    message.t === 'snap' && message.ev?.some((event) => event.name === 'shoot' && event.fireSeq === 1));
  const guestHeardShot = guest.messages.some((message) =>
    message.t === 'snap' && message.ev?.some((event) => event.name === 'shoot' && event.fireSeq === 1));
  check('输入按序逐条执行而不是只保留最后一条', match.world.players[1].x > startX + 3);
  check('快照只确认已经实际执行的输入序号', snap.ack === 3);
  check('每次开火都有且只有一个明确结果', fireResults.length === 1 && fireResults[0].accepted === true);
  check('同一次开火音效会发送给房间内双方', hostHeardShot && guestHeardShot);

  const beforeDisconnect = match.frame;
  service.handleClose(guest);
  for (let i = 0; i < 10; i++) service.tick();
  check('一方断线时权威对局继续推进', match.frame === beforeDisconnect + 10);

  clock += 1_000;
  const resumedSocket = makeSocket();
  service.attach(resumedSocket);
  service.handleMessage(resumedSocket, {
    t: 'resume', protocol: PROTOCOL_VERSION, code: created.code, token: joined.token,
  });
  const resumed = lastMessage(resumedSocket, 'resumed');
  const fullSnapshot = lastMessage(resumedSocket, 'snap');
  check('30 秒内可凭令牌恢复原席位', resumed?.slot === 1 && resumed.epoch === joined.epoch + 1);
  check('恢复后立即收到全量权威快照', fullSnapshot?.full === true && !!fullSnapshot.map);

  match.world.bullets = [];
  service.handleMessage(resumedSocket, {
    t: 'input', epoch: resumed.epoch, frames: [
      { seq: 1, held: {}, fireSeq: 1, viewFrame: match.frame },
    ],
  });
  service.tick();
  const resumedFire = resumedSocket.messages.find((message) =>
    message.t === 'fire-result' && message.epoch === resumed.epoch && message.fireSeq === 1);
  check('刷新恢复后开火序号从 1 重新开始也能正常发射', resumedFire?.accepted === true);

  service.handleClose(resumedSocket);
  clock += 30_001;
  service.tick();
  check('超时玩家被移除，另一名玩家仍可继续',
    service.rooms.has(created.code) && match.world.lives[1] === 0 && match.world.players[0].alive);
}

console.log('— 联机全灭后同房间重开 —');
{
  const registry = new GameRegistry().register(tankGameDefinition);
  const service = new RealtimeGameService(registry);
  const host = makeSocket();
  const guest = makeSocket();
  service.attach(host);
  service.attach(guest);
  service.handleMessage(host, { t: 'create', protocol: PROTOCOL_VERSION, game: 'tank' });
  const created = lastMessage(host, 'created');
  service.handleMessage(guest, { t: 'join', protocol: PROTOCOL_VERSION, code: created.code });
  const joined = lastMessage(guest, 'joined');
  service.handleMessage(host, { t: 'command', epoch: created.epoch, command: 'ready', phaseId: 1 });
  service.handleMessage(guest, { t: 'command', epoch: joined.epoch, command: 'ready', phaseId: 1 });
  service.tick();

  // 第 1 关产生过输入历史：服务端席位序号随之单调递增，
  // 重开后客户端新会话必须延续序号而不是归零
  service.handleMessage(guest, {
    t: 'input', epoch: joined.epoch,
    frames: [{ seq: 1, held: { right: true }, viewFrame: 1 }, { seq: 2, held: { right: true }, viewFrame: 1 }],
  });
  service.tick();

  const match = service.rooms.get(created.code).match;
  const finishedWorld = match.world;
  finishedWorld.lives = [1, 1];
  for (const player of finishedWorld.players) {
    player.spawnTimer = 0;
    player.shieldTimer = 0;
    finishedWorld.playerHit({ x: 0, y: 0 }, player);
  }
  match.hitstop = 0;
  finishedWorld.stateTimer = 0;
  service.tick();
  check('双方全灭后服务端保留原房间并进入结束画面',
    match.phase === 'over' && service.rooms.has(created.code));

  const overPhaseId = match.phaseId;
  service.handleMessage(host, { t: 'command', epoch: created.epoch, command: 'ready', phaseId: overPhaseId });
  service.tick();
  const readyStatus = lastMessage(host, 'ready-status');
  check('准备状态必须由服务端确认，不能只以客户端发送成功为准',
    readyStatus?.phaseId === overPhaseId && readyStatus.slots.length === 1 && readyStatus.slots[0] === 0);
  service.handleMessage(guest, { t: 'command', epoch: joined.epoch, command: 'ready', phaseId: overPhaseId });
  service.tick();
  check('双方确认一次即可直接重新进入战斗',
    match.phase === 'playing' && match.stageIndex === 0 && match.lives[0] === 3 &&
    match.lives[1] === 3 && match.world !== finishedWorld);

  // 重开后客户端新会话延续序号（seq 3 起），输入应立即生效
  match.world.players.forEach((player) => { player.spawnTimer = 0; player.shieldTimer = 0; });
  const restartX = match.world.players[1].x;
  for (let i = 0; i < 4; i++) {
    service.handleMessage(guest, {
      t: 'input', epoch: joined.epoch,
      frames: [{ seq: 3 + i, held: { right: true }, viewFrame: match.frame }],
    });
    service.tick();
  }
  check('全灭重开后新会话的输入立即生效', match.world.players[1].x > restartX + 2);
}

console.log('— 跨关后的输入与开火延续 —');
{
  // 客户端：战斗会话跨关延续输入/开火序号（服务端席位序号整场单调，归零会被全部丢弃）
  const clientGame = makeGame();
  const fakeClient = { on: () => () => {}, command: () => true };
  const controller = new NetGameController(clientGame, fakeClient, { code: '0000', slot: 0, token: 't', epoch: 1 });
  const mkScene = () => ({ world: new World(clientGame, 0), stageIndex: 0, paused: false });
  const s1 = new NetGameSession(clientGame, mkScene(), controller);
  controller.currentSession = s1; // 正常流程由 createGameSession 挂到 controller
  s1.seq = 41; s1.fireSeq = 7;
  controller._onPhase({ phaseId: 2, phase: 'playing', stageIndex: 1 });
  const s2 = new NetGameSession(clientGame, mkScene(), controller);
  controller.currentSession = s2;
  check('战斗会话跨关延续输入与开火序号', s2.seq === 41 && s2.fireSeq === 7);
  s2.onResumed();
  controller._onPhase({ phaseId: 3, phase: 'playing', stageIndex: 1 });
  const s3 = new NetGameSession(clientGame, mkScene(), controller);
  check('断线恢复后序号重新归零与服务端对齐', s3.seq === 0 && s3.fireSeq === 0);
  s3.destroy();

  // 服务端：跨关清空滞留队列，第 2 关输入与开火照常执行
  const registry = new GameRegistry().register(tankGameDefinition);
  const service = new RealtimeGameService(registry);
  const host = makeSocket();
  const guest = makeSocket();
  service.attach(host);
  service.attach(guest);
  service.handleMessage(host, { t: 'create', protocol: PROTOCOL_VERSION, game: 'tank' });
  const created = lastMessage(host, 'created');
  service.handleMessage(guest, { t: 'join', protocol: PROTOCOL_VERSION, code: created.code });
  const joined = lastMessage(guest, 'joined');
  const readyBoth = () => {
    const phaseId = service.rooms.get(created.code).match.phaseId;
    service.handleMessage(host, { t: 'command', epoch: created.epoch, command: 'ready', phaseId });
    service.handleMessage(guest, { t: 'command', epoch: joined.epoch, command: 'ready', phaseId });
    service.tick();
  };
  readyBoth(); // 开幕 -> 第 1 关

  const match = service.rooms.get(created.code).match;
  const seat = () => service.rooms.get(created.code).seats[1];
  match.world.players.forEach((player) => { player.spawnTimer = 0; player.shieldTimer = 0; });
  match.world.enemies = [];
  match.world.spawnTimer = 99_999;

  // 第 1 关：连发输入并开火一次，制造 ack/lastQueuedSeq/lastFireSeq 历史与滞留队列
  let seq = 0, fireSeq = 0;
  for (let i = 0; i < 30; i++) {
    service.handleMessage(guest, {
      t: 'input', epoch: joined.epoch, frames: [
        { seq: ++seq, held: { right: true }, fireSeq: i === 0 ? ++fireSeq : null, viewFrame: match.frame },
        { seq: ++seq, held: { right: true }, viewFrame: match.frame },
      ],
    });
    service.tick();
  }
  check('第 1 关输入按限速执行并积压部分队列', seat().ack > 0 && seat().queue.length > 0);

  // 强制通关：结算 -> 开幕 -> 第 2 关
  match.world.spawnQueue = [];
  match.world.state = 'clear';
  match.world.stateTimer = 0;
  service.tick();
  const sawTally = match.phase === 'tally';
  readyBoth();
  const sawIntro = match.phase === 'intro' && match.stageIndex === 1;
  readyBoth();
  check('通关后依次进入结算、开幕和第 2 关',
    sawTally && sawIntro && match.phase === 'playing' && match.stageIndex === 1);
  check('阶段间隙滞留的旧输入被清空', seat().queue.length === 0);

  // 第 2 关开头不发输入：坦克不应因上一关的旧输入自行漂移
  match.world.players.forEach((player) => { player.spawnTimer = 0; player.shieldTimer = 0; });
  match.world.enemies = [];
  match.world.spawnTimer = 99_999;
  const parkedX = match.world.players[1].x;
  for (let i = 0; i < 10; i++) service.tick();
  check('第 2 关开头坦克不再自行漂移', Math.abs(match.world.players[1].x - parkedX) < 0.01);

  // 客户端新会话延续序号继续发输入：移动与开火都正常（清空地形避免关卡布局干扰）
  guest.messages.length = 0;
  const me = match.world.players[1];
  me.x = 32; me.y = 100; me.dir = 1;
  match.world.tilemap.cells.fill(0);
  match.world.tilemap.brickMask.fill(0);
  const stage2X = me.x;
  for (let i = 0; i < 6; i++) {
    service.handleMessage(guest, {
      t: 'input', epoch: joined.epoch, frames: [
        { seq: ++seq, held: { right: true }, fireSeq: i === 0 ? ++fireSeq : null, viewFrame: match.frame },
        { seq: ++seq, held: { right: true }, viewFrame: match.frame },
      ],
    });
    service.tick();
  }
  const stage2Fire = guest.messages.filter((m) => m.t === 'fire-result' && m.fireSeq === fireSeq);
  check('第 2 关输入继续按序执行', me.x > stage2X + 3);
  check('第 2 关开火继续被接受', stage2Fire.length === 1 && stage2Fire[0].accepted === true);
}

console.log('— 玩家坦克子弹与快照平滑 —');
{
  const authority = new World(makeGame(), 0);
  const mirror = new World(makeGame(), 0);
  authority.players.forEach((player) => { player.alive = true; player.spawnTimer = 0; });
  mirror.players.forEach((player) => { player.alive = true; player.spawnTimer = 0; });
  authority.players[1].x = 128;
  authority.players[1].y = 64;
  mirror.players[1].x = 16;
  mirror.players[1].y = 64;
  pushSnapshot(mirror, serializeWorld(authority, { hf: 10 }), 0);
  check('活动中的远端坦克不因一份相隔很远的快照突然跳位', mirror.players[1].x === 16);

  const world = new World(makeGame(), 0);
  const [shooter, teammate] = world.players;
  world.tilemap.bulletHit = () => ({ result: null });
  shooter.x = 32; shooter.y = 64; shooter.dir = 1;
  teammate.x = 52; teammate.y = 64;
  shooter.spawnTimer = 0; shooter.shieldTimer = 0;
  teammate.spawnTimer = 0; teammate.shieldTimer = 0;
  world.lives = [3, 1];
  world.spawnBullet(shooter);
  world.bullets[0].update(world);
  // FC 原版规则：误伤不致死不扣命，改为定身
  check('玩家子弹命中队友后消失但不再致死', teammate.alive && world.bullets[0]?.alive === false);
  check('误伤改为定身且不扣命', teammate.stunTimer > 0 && world.lives[1] === 1);

  // 快照携带定身状态，客机镜像照抄
  const stunMirror = new World(makeGame(), 0);
  pushSnapshot(stunMirror, serializeWorld(world, { hf: 11 }), 0);
  check('快照同步定身状态', stunMirror.players[1].stunTimer === teammate.stunTimer);
}

console.log('— 250ms 往返延迟与 60ms 抖动 —');
{
  const registry = new GameRegistry().register(tankGameDefinition);
  const service = new RealtimeGameService(registry);
  const host = makeSocket();
  const guest = makeSocket();
  service.attach(host);
  service.attach(guest);
  service.handleMessage(host, { t: 'create', protocol: PROTOCOL_VERSION, game: 'tank' });
  const created = lastMessage(host, 'created');
  service.handleMessage(guest, { t: 'join', protocol: PROTOCOL_VERSION, code: created.code });
  const joined = lastMessage(guest, 'joined');
  service.handleMessage(host, { t: 'command', epoch: created.epoch, command: 'ready', phaseId: 1 });
  service.handleMessage(guest, { t: 'command', epoch: joined.epoch, command: 'ready', phaseId: 1 });
  service.tick();

  const match = service.rooms.get(created.code).match;
  match.world.players.forEach((player) => { player.spawnTimer = 0; });
  match.world.enemies = [];
  match.world.spawnQueue = [{ type: 'basic', hasPowerup: false }];
  match.world.spawnTimer = 99_999;

  let simulationFrame = 0;
  let upstreamDelivery = 0;
  let downstreamDelivery = 0;
  const upstream = [];
  const downstream = [];
  const delays = [6, 9, 7, 8]; // 单向平均 7.5 帧，往返约 250ms；波动范围约 50ms
  const handlers = new Map();
  let acceptedFireResults = 0;
  const browserClient = {
    on(type, handler) {
      let set = handlers.get(type);
      if (!set) { set = new Set(); handlers.set(type, set); }
      set.add(handler);
      return () => set.delete(handler);
    },
    emit(type, message) {
      if (type === 'fire-result' && message.accepted) acceptedFireResults++;
      for (const handler of handlers.get(type) || []) handler(message);
    },
    sendInputs(epoch, frames) {
      const at = Math.max(simulationFrame + delays[simulationFrame % delays.length], upstreamDelivery + 1);
      upstreamDelivery = at;
      upstream.push({ at, message: { t: 'input', epoch, frames } });
    },
  };
  guest.messages.length = 0;
  guest.send = (raw) => {
    const message = JSON.parse(raw);
    const at = Math.max(simulationFrame + delays[(simulationFrame + 1) % delays.length], downstreamDelivery + 1);
    downstreamDelivery = at;
    downstream.push({ at, message });
  };

  const clientGame = makeGame();
  const scene = { world: new World(clientGame, 0), stageIndex: 0, paused: false };
  scene.world.externalPlayerControl = true;
  const controller = { client: browserClient, slot: 1, epoch: joined.epoch, status: 'connected' };
  const session = new NetGameSession(clientGame, scene, controller);
  const initial = { ...match.snapshot(1, true), ack: 0, epoch: joined.epoch, full: true };
  match.afterSnapshot();
  browserClient.emit('snap', initial);

  const beforeDuplicateAck = scene.world.players[1].x;
  scene.world.players[1].x += 32;
  browserClient.emit('snap', { ...initial, sf: initial.sf + 2, hf: initial.hf + 2 });
  check('确认号未变化的重复快照不会把本地坦克强行拉回旧位置',
    scene.world.players[1].x === beforeDuplicateAck + 32);
  scene.world.players[1].x = beforeDuplicateAck;

  let previousX = scene.world.players[1].x;
  let maxBacktrack = 0;
  let immediateFire = false;
  for (simulationFrame = 1; simulationFrame <= 180; simulationFrame++) {
    clientGame.engine.frame++;
    const moving = simulationFrame <= 28;
    clientGame.input.applyRemote(moving ? { right: true } : {}, simulationFrame === 5 ? { fire: true } : {});
    session.update();
    if (simulationFrame === 5) immediateFire = scene.world.bullets.some((bullet) => bullet.id < 0);
    clientGame.input.postUpdate();

    for (let i = upstream.length - 1; i >= 0; i--) {
      if (upstream[i].at <= simulationFrame) {
        service.handleMessage(guest, upstream[i].message);
        upstream.splice(i, 1);
      }
    }
    service.tick();
    for (let i = downstream.length - 1; i >= 0; i--) {
      if (downstream[i].at <= simulationFrame) {
        const { message } = downstream[i];
        browserClient.emit(message.t, message);
        downstream.splice(i, 1);
      }
    }

    const x = scene.world.players[1].x;
    if (moving) maxBacktrack = Math.max(maxBacktrack, previousX - x);
    previousX = x;
  }

  check('高延迟下按键后本地坦克立即前进且不会前后反复', maxBacktrack < 0.01);
  check('按下开火的同一帧立即出现预测子弹', immediateFire);
  check('服务端对这次开火只返回一次成功确认', acceptedFireResults === 1);
  check('输入全部确认后预测位置与权威位置一致',
    Math.abs(scene.world.players[1].x - match.world.players[1].x) < 0.01);
  check('远端插值缓冲按抖动在 4 到 10 帧内调整', session.interpDelay >= 4 && session.interpDelay <= 10);

  const predictedBullet = {
    id: -99,
    alive: true,
    localPredicted: true,
    ownerId: scene.world.players[1].id,
    clientFireSeq: 99,
    clientFireEpoch: joined.epoch,
  };
  scene.world.bullets.push(predictedBullet);
  session.predictedFires.set(99, predictedBullet);
  browserClient.emit('fire-result', {
    t: 'fire-result', epoch: joined.epoch, fireSeq: 99, accepted: true, bulletId: 9999,
  });
  check('服务端允许开火后预测子弹立即绑定权威编号', predictedBullet.id === 9999);

  const endedSnapshot = {
    ...match.snapshot(1, false),
    sf: session.lastAppliedServerFrame + 2,
    hf: session.lastAppliedServerFrame + 2,
    bu: [],
    ack: session.seq,
    epoch: joined.epoch,
  };
  browserClient.emit('snap', endedSnapshot);
  check('权威子弹已命中消失时本地预测子弹不会继续穿行', !scene.world.bullets.includes(predictedBullet));
  session.destroy();
}

console.log('— 排行榜存储 —');
{
  const lbFile = path.join(os.tmpdir(), `tank-lb-${process.pid}-${Date.now()}.json`);
  const store = new LeaderboardStore(lbFile);
  store.load();
  check('空榜查询为空', store.list().length === 0);
  check('提交合法成绩上榜', store.submit({ name: '阿伟', score: 3000, stage: 4, mode: '1p', cleared: false }).rank === 1);
  check('同名更高分刷新最佳', store.submit({ name: '阿伟', score: 5000, stage: 5, mode: '1p' }).improved === true && store.list()[0].score === 5000);
  check('同名低分不覆盖最佳', store.submit({ name: '阿伟', score: 100, stage: 1, mode: '1p' }).improved === false && store.list()[0].score === 5000);
  check('他人成绩独立入榜次席', store.submit({ name: '彬彬', score: 4000, stage: 3, mode: '2p' }).rank === 2);
  check('非法输入被拒绝', !store.submit({ name: '  ', score: 10, stage: 1, mode: '1p' }).ok
    && !store.submit({ name: 'x', score: -1, stage: 1, mode: '1p' }).ok
    && !store.submit({ name: 'x', score: 1.5, stage: 1, mode: '1p' }).ok
    && !store.submit({ name: 'x', score: 10, stage: 1, mode: 'coop' }).ok);
  await store.flush();
  const reload = new LeaderboardStore(lbFile);
  reload.load();
  check('成绩持久化到文件并可重载', reload.list().length === 2 && reload.list()[0].name === '阿伟');
  fs.writeFileSync(lbFile, '{{{');
  const broken = new LeaderboardStore(lbFile);
  broken.load();
  check('损坏的榜单文件被容忍', broken.list().length === 0);
  const small = new LeaderboardStore(path.join(os.tmpdir(), `tank-lb-small-${process.pid}-${Date.now()}.json`), { max: 3 });
  for (const [n, s] of [['a', 100], ['b', 200], ['c', 300]]) small.submit({ name: n, score: s, stage: 1, mode: '1p' });
  const over = small.submit({ name: 'd', score: 50, stage: 1, mode: '1p' });
  check('榜单按容量截断且溢出者无名次', small.list(10).length === 3 && over.rank === null);
}

console.log('— 真实 Node 服务器协议 —');
{
  const port = 18_000 + Math.floor(Math.random() * 2_000);
  const serverPath = fileURLToPath(new URL('../server/server.js', import.meta.url));
  const child = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      PORT: String(port),
      LEADERBOARD_RATE_MS: '0', // 测试关闭限速
      LEADERBOARD_FILE: path.join(os.tmpdir(), `tank-lb-it-${port}.json`), // 不污染仓库 server/data/
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });

  class Inbox {
    constructor(ws) {
      this.ws = ws;
      this.messages = [];
      this.waiters = [];
      ws.on('message', (raw) => {
        const message = JSON.parse(raw.toString());
        const index = this.waiters.findIndex((waiter) => waiter.predicate(message));
        if (index >= 0) {
          const [waiter] = this.waiters.splice(index, 1);
          clearTimeout(waiter.timer);
          waiter.resolve(message);
        } else this.messages.push(message);
      });
    }

    next(predicate, timeout = 3_000) {
      const index = this.messages.findIndex(predicate);
      if (index >= 0) return Promise.resolve(this.messages.splice(index, 1)[0]);
      return new Promise((resolve, reject) => {
        const waiter = { predicate, resolve, timer: null };
        waiter.timer = setTimeout(() => {
          const at = this.waiters.indexOf(waiter);
          if (at >= 0) this.waiters.splice(at, 1);
          reject(new Error('等待服务器消息超时'));
        }, timeout);
        this.waiters.push(waiter);
      });
    }
  }

  const open = () => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.once('open', () => resolve(new Inbox(ws)));
    ws.once('error', reject);
  });

  let error = null;
  try {
    await new Promise((resolve, reject) => {
      child.stdout.on('data', (data) => { if (String(data).includes('已启动')) resolve(); });
      child.once('exit', () => reject(new Error('服务器提前退出')));
      setTimeout(() => reject(new Error('服务器启动超时')), 5_000);
    });

    const host = await open();
    host.ws.send(JSON.stringify({ t: 'create', protocol: PROTOCOL_VERSION, game: 'tank' }));
    const created = await host.next((message) => message.t === 'created');
    check('真实服务器返回 4 位房间码和 P1 席位', /^\d{4}$/.test(created.code) && created.slot === 0);

    const guest = await open();
    guest.ws.send(JSON.stringify({ t: 'join', protocol: PROTOCOL_VERSION, code: created.code }));
    const joined = await guest.next((message) => message.t === 'joined');
    await host.next((message) => message.t === 'peer-joined');
    check('真实服务器把加入者分配到 P2 席位', joined.slot === 1 && !!joined.token);

    host.ws.send(JSON.stringify({ t: 'command', epoch: created.epoch, command: 'ready', phaseId: 1 }));
    guest.ws.send(JSON.stringify({ t: 'command', epoch: joined.epoch, command: 'ready', phaseId: 1 }));
    await guest.next((message) => message.t === 'phase' && message.phase === 'playing');
    guest.ws.send(JSON.stringify({
      t: 'input', epoch: joined.epoch,
      frames: [
        { seq: 1, held: { right: true }, viewFrame: 1 },
        { seq: 2, held: {}, fireSeq: 1, viewFrame: 1 },
      ],
    }));
    const fire = await guest.next((message) => message.t === 'fire-result' && message.fireSeq === 1);
    const snap = await guest.next((message) => message.t === 'snap' && message.ack === 2);
    check('真实服务器逐条确认输入并明确回应开火', snap.ack === 2 && typeof fire.accepted === 'boolean');

    guest.ws.close();
    const resumedClient = await open();
    resumedClient.ws.send(JSON.stringify({
      t: 'resume', protocol: PROTOCOL_VERSION, code: created.code, token: joined.token,
    }));
    const resumed = await resumedClient.next((message) => message.t === 'resumed');
    const full = await resumedClient.next((message) => message.t === 'snap' && message.full);
    check('真实服务器支持刷新页面后的席位恢复', resumed.slot === 1 && resumed.epoch === 2 && !!full.map);

    const invalid = await open();
    invalid.ws.send(JSON.stringify({ t: 'join', protocol: 1, code: created.code }));
    check('旧协议不会被静默兼容', (await invalid.next((message) => message.t === 'error')).t === 'error');

    const oversized = await open();
    const closed = new Promise((resolve) => oversized.ws.once('close', (code) => resolve(code)));
    oversized.ws.send(JSON.stringify({ t: 'input', frames: [{ data: 'x'.repeat(70 * 1024) }] }));
    check('超过 64KB 的消息仍会被断开', (await closed) === 1009);

    const api = `http://127.0.0.1:${port}`;
    const lb0 = await (await fetch(`${api}/api/leaderboard`)).json();
    check('排行榜接口返回榜单数组', Array.isArray(lb0.list));
    const posted = await fetch(`${api}/api/score`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '测试员', score: 12345, stage: 6, mode: '1p', cleared: false }),
    });
    check('真实服务器接受成绩上传', posted.status === 200 && (await posted.json()).rank === 1);
    const lb1 = await (await fetch(`${api}/api/leaderboard?limit=10`)).json();
    check('真实服务器榜单可查询', lb1.list.length === 1 && lb1.list[0].name === '测试员' && lb1.list[0].score === 12345);
    const bad = await fetch(`${api}/api/score`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: '{"name":"x","score":"很大","stage":1,"mode":"1p"}',
    });
    check('非法成绩返回 400', bad.status === 400);
    const huge = await fetch(`${api}/api/score`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(5000),
    });
    check('超大请求体返回 413', huge.status === 413);
    check('新增接口不影响静态托管', (await fetch(`${api}/index.html`)).status === 200);

    host.ws.close();
    resumedClient.ws.close();
    invalid.ws.close();
  } catch (caught) {
    error = caught;
  } finally {
    child.kill();
  }
  check('真实服务器集成测试无异常', !error);
  if (error) console.error(error);
}

console.log('— 第一+二批联机修复回归 —');
{
  // 1. 未开局房主离开立即关闭房间，且房主离线拒绝加入
  const registry = new GameRegistry().register(tankGameDefinition);
  const service = new RealtimeGameService(registry);
  const host = makeSocket();
  const guest = makeSocket();
  service.attach(host);
  service.attach(guest);
  service.handleMessage(host, { t: 'create', protocol: PROTOCOL_VERSION, game: 'tank' });
  const created = lastMessage(host, 'created');
  service.handleClose(host);
  check('未开局房主断开后立即关闭房间', !service.rooms.has(created.code));
  service.handleMessage(guest, { t: 'join', protocol: PROTOCOL_VERSION, code: created.code });
  check('房主离线关闭后客机加入返回明确错误', lastMessage(guest, 'error')?.t === 'error');

  // 2. 第 10 关通关独立走 victory 收口（不误入 over），且失败重开重置 score
  const h2 = makeSocket();
  const g2 = makeSocket();
  service.attach(h2);
  service.attach(g2);
  service.handleMessage(h2, { t: 'create', protocol: PROTOCOL_VERSION, game: 'tank' });
  const c2 = lastMessage(h2, 'created');
  service.handleMessage(g2, { t: 'join', protocol: PROTOCOL_VERSION, code: c2.code });
  const j2 = lastMessage(g2, 'joined');
  const readyAll = (match) => {
    service.handleMessage(h2, { t: 'command', epoch: c2.epoch, command: 'ready', phaseId: match.phaseId });
    service.handleMessage(g2, { t: 'command', epoch: j2.epoch, command: 'ready', phaseId: match.phaseId });
    service.tick();
  };
  const room2 = service.rooms.get(c2.code);
  readyAll(room2.match);
  room2.match.stageIndex = 9; // 第 10 关
  room2.match.score = 8800;
  room2.match.world.spawnQueue = [];
  room2.match.world.state = 'clear';
  room2.match.world.stateTimer = 0;
  service.tick();
  check('第 10 关通关先进入 tally 阶段', room2.match.phase === 'tally');
  readyAll(room2.match);
  check('第 10 关结算确认后独立进入 victory 收口（不误入 over）', room2.match.phase === 'victory');
  readyAll(room2.match);
  check('victory 双方确认再战后重置第 1 关并清零分数',
    room2.match.phase === 'intro' && room2.match.stageIndex === 0 && room2.match.score === 0);

  // 失败重开重置分数防刷榜
  readyAll(room2.match);
  room2.match.score = 5400;
  room2.match._setPhase('over');
  readyAll(room2.match);
  check('失败重开 _restartStage 重置分数为 0', room2.match.phase === 'playing' && room2.match.score === 0);

  // 3. 房主离线超时被移除：解除暂停并转交暂停权；剩余玩家若已全灭触发 over
  let clock3 = 10_000;
  const srv3 = new RealtimeGameService(registry, { now: () => clock3, reconnectMs: 30_000 });
  const h3 = makeSocket();
  const g3 = makeSocket();
  srv3.attach(h3); srv3.attach(g3);
  srv3.handleMessage(h3, { t: 'create', protocol: PROTOCOL_VERSION, game: 'tank' });
  const c3 = lastMessage(h3, 'created');
  srv3.handleMessage(g3, { t: 'join', protocol: PROTOCOL_VERSION, code: c3.code });
  const j3 = lastMessage(g3, 'joined');
  srv3.handleMessage(h3, { t: 'command', epoch: c3.epoch, command: 'ready', phaseId: 1 });
  srv3.handleMessage(g3, { t: 'command', epoch: j3.epoch, command: 'ready', phaseId: 1 });
  srv3.tick();
  const m3 = srv3.rooms.get(c3.code).match;
  srv3.handleMessage(h3, { t: 'command', epoch: c3.epoch, command: 'pause' });
  srv3.tick();
  check('房主可正常暂停对局', m3.paused === true && m3.pauseOwner === 0);
  srv3.handleClose(h3);
  clock3 += 30_001;
  srv3.tick();
  const pauseFalseMsg = g3.messages.filter((m) => m.t === 'pause').pop();
  const ownerMsg = lastMessage(g3, 'pause-owner');
  check('房主离线超时自动解除暂停并广播 pause=false，移交暂停权给 P2',
    m3.paused === false && pauseFalseMsg?.ps === false && m3.pauseOwner === 1 && ownerMsg?.slot === 1);
  srv3.handleMessage(g3, { t: 'command', epoch: j3.epoch, command: 'pause' });
  srv3.tick();
  check('P2 获得暂停权后可正常暂停对局', m3.paused === true);

  // 4. 插值单调递增不倒退 + 预测子弹不复活 + 道具 tm 同步 + 同 phaseId 不重复提交
  const clientGame = makeGame();
  const handlers4 = new Map();
  const mockClient4 = {
    url: 'ws://127.0.0.1:8000/ws',
    on(type, fn) {
      let set = handlers4.get(type);
      if (!set) { set = new Set(); handlers4.set(type, set); }
      set.add(fn);
      return () => set.delete(fn);
    },
    emit(type, msg) { for (const fn of handlers4.get(type) || []) fn(msg); },
    sendInputs: noop,
    command: () => true,
    close: noop,
  };
  const ctrl4 = new NetGameController(clientGame, mockClient4, { code: '1234', slot: 0, token: 'tk', epoch: 1 });
  ctrl4.phaseId = 5;
  check('同 phaseId 首次允许记账提交', ctrl4.hasSubmittedScoreForPhase() === false);
  ctrl4.markScoreSubmittedForPhase();
  check('同 phaseId 重连不再重复提交榜单', ctrl4.hasSubmittedScoreForPhase() === true);
  ctrl4.phaseId = 6;
  check('新 phaseId 正常允许提交', ctrl4.hasSubmittedScoreForPhase() === false);

  const scene4 = { world: new World(clientGame, 0), stageIndex: 0, paused: false };
  scene4.world.externalPlayerControl = true;
  const session4 = new NetGameSession(clientGame, scene4, ctrl4);
  for (let hf = 1; hf <= 20; hf++) {
    pushSnapshot(scene4.world, serializeWorld(scene4.world, { hf }), 0);
  }
  session4.interpDelay = 4;
  session4._interpolate(scene4.world);
  const rf1 = session4.renderFrame;
  session4.interpDelay = 10; // 模拟抖动突然增大
  session4._interpolate(scene4.world);
  const rf2 = session4.renderFrame;
  check('网络抖动使 interpDelay 增大时 renderFrame 单调不倒退', rf2 >= rf1);

  // 预测子弹提前碰撞销毁后匹配快照不复活
  const retiredBullet = {
    id: -12,
    alive: true,
    localPredicted: true,
    ownerId: scene4.world.players[0].id,
    clientFireSeq: 12,
    clientFireEpoch: 1,
  };
  session4._retirePredictedBullet(retiredBullet);
  const snapWithRetired = {
    ...serializeWorld(scene4.world, { hf: 25 }),
    sf: 25,
    epoch: 1,
    ack: 0,
    bu: [{
      id: 777, x: 50, y: 50, dir: 0, spd: 4, pow: 1, isP: true, big: 0,
      own: scene4.world.players[0].id, fs: 12, fe: 1,
    }],
    pu: [{ id: 888, x: 32, y: 32, type: 'star', tm: 120 }],
  };
  mockClient4.emit('snap', snapWithRetired);
  check('本地提前碰撞销毁的预测子弹匹配到快照后不复活',
    !scene4.world.bullets.some((b) => b.id === 777));
  check('pu 快照同步剩余计时 tm 用于客户端闪烁预警',
    scene4.world.powerups[0]?.timer === 120);
  // 5. LobbyScene 开局退订全部监听器 + 近距复活直接 snap
  const { LobbyScene } = await import('../src/scenes/lobby.js');
  const lobbyGame = makeGame();
  lobbyGame.audio.stopBgm = noop;
  const lobby = new LobbyScene(lobbyGame);
  const fakeLobbyClient = {
    url: 'ws://127.0.0.1:8000/ws',
    handlers: new Map(),
    on(type, fn) {
      let s = this.handlers.get(type);
      if (!s) { s = new Set(); this.handlers.set(type, s); }
      s.add(fn);
      return () => s.delete(fn);
    },
    connect: noop,
    createRoom: noop,
    joinRoom: noop,
    close: noop,
  };
  lobby.client = fakeLobbyClient;
  lobby._clientUnsubs.push(
    fakeLobbyClient.on('error', () => { lobby.error = 'leaked'; }),
    fakeLobbyClient.on('open', () => { lobby.error = 'leaked-open'; }),
  );
  lobby._startGame({ code: '5678', slot: 0, token: 'tk2', epoch: 1 });
  lobby.exit();
  check('LobbyScene 开局与 exit 后无残留 error/open 大厅监听器',
    fakeLobbyClient.handlers.get('error').size === 0 &&
    fakeLobbyClient.handlers.get('open').size === 0 &&
    lobbyGame.net?.code === '5678');

  // 近距离复活（距离 <= 24px）仍直接 snap 到出生点不滑翔
  const authWorld = new World(makeGame(), 0);
  const mirWorld = new World(makeGame(), 0);
  authWorld.players[1].x = 144; authWorld.players[1].y = 192;
  authWorld.players[1].alive = true; authWorld.players[1].spawnTimer = 32;
  mirWorld.players[1].x = 136; mirWorld.players[1].y = 192; // 距出生点仅 8px
  mirWorld.players[1].alive = false; mirWorld.players[1].spawnTimer = 0;
  pushSnapshot(mirWorld, serializeWorld(authWorld, { hf: 30 }), 0);
  check('联机近距离复活（<=24px）立即 snap 落位不滑翔',
    mirWorld.players[1].x === 144 && mirWorld.players[1].y === 192);

  // 6. 房主超时离线且另一席位已阵亡无余命时补做全灭判定
  let clock4 = 20_000;
  const srv4 = new RealtimeGameService(registry, { now: () => clock4, reconnectMs: 30_000 });
  const h4 = makeSocket();
  const g4 = makeSocket();
  srv4.attach(h4); srv4.attach(g4);
  srv4.handleMessage(h4, { t: 'create', protocol: PROTOCOL_VERSION, game: 'tank' });
  const c4 = lastMessage(h4, 'created');
  srv4.handleMessage(g4, { t: 'join', protocol: PROTOCOL_VERSION, code: c4.code });
  const j4 = lastMessage(g4, 'joined');
  srv4.handleMessage(h4, { t: 'command', epoch: c4.epoch, command: 'ready', phaseId: 1 });
  srv4.handleMessage(g4, { t: 'command', epoch: j4.epoch, command: 'ready', phaseId: 1 });
  srv4.tick();
  const m4 = srv4.rooms.get(c4.code).match;
  m4.world.players[1].alive = false;
  m4.world.lives[1] = 0;
  m4.world.respawnTimers[1] = 0;
  srv4.handleClose(h4);
  clock4 += 30_001;
  srv4.tick();
  check('房主超时离线且 P2 已无余命时补判坦克全灭结束',
    m4.world.state === 'over' && m4.world.overReason === 'tank');

  session4.destroy();
}

console.log(`\n联机 v3 结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
