// 共享 HD-2D 界面渲染原语：统一非战斗场景的《歧路旅人》古典 JRPG 舞台、画框、分隔线与菜单高亮
// 全部样式自动联动 getAtmosphere(game.atmosphere)，全程零 blur()，兼容 Node 测试桩
import { LOGICAL_W, LOGICAL_H } from './const.js';
import { getAtmosphere } from './atmosphere.js';
import { blit, createLayer } from './assets.js';

const dioramaCache = new Map();
const liveGroundCache = new Map();

function getLiveGround(atm) {
  if (liveGroundCache.has(atm.id)) return liveGroundCache.get(atm.id);
  const [c, g] = createLayer(LOGICAL_W, LOGICAL_H);

  // 全屏草地底色与微粒纹理
  g.fillStyle = atm.grass;
  g.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

  let seed = 23;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 480; i++) {
    const x = (rnd() * LOGICAL_W) | 0;
    const y = (rnd() * LOGICAL_H) | 0;
    g.fillStyle = rnd() < 0.5 ? atm.grass2 : atm.grass3;
    g.fillRect(x, y, 1, 1 + (rnd() < 0.35 ? 1 : 0));
  }

  // 十字石板古道（横贯中下部 + 纵贯右侧，兼顾主菜单左/右排版留白）
  const roadY = 166;
  for (let x = 0; x < LOGICAL_W; x += 16) {
    g.fillStyle = atm.pave;
    g.fillRect(x, roadY, 16, 18);
    g.fillStyle = atm.pave2;
    g.fillRect(x, roadY, 16, 1);
    g.fillRect(x + ((x * 3) % 10) + 2, roadY, 1, 18);
    g.fillStyle = atm.paveH;
    g.fillRect(x + 2, roadY + 3, 5, 1);
    g.fillRect(x + 9, roadY + 12, 4, 1);
  }
  const roadX = 180;
  for (let y = 0; y < LOGICAL_H; y += 16) {
    g.fillStyle = atm.pave;
    g.fillRect(roadX, y, 18, 16);
    g.fillStyle = atm.pave2;
    g.fillRect(roadX, y, 18, 1);
    g.fillStyle = atm.paveH;
    g.fillRect(roadX + 3, y + 4, 4, 1);
  }

  // 微弱野花点缀
  for (let i = 0; i < 22; i++) {
    const x = 6 + ((rnd() * (LOGICAL_W - 12)) | 0);
    const y = 6 + ((rnd() * (LOGICAL_H - 12)) | 0);
    g.fillStyle = atm.flowers[0];
    g.fillRect(x, y, 1, 1);
    g.fillStyle = atm.flowers[1];
    g.fillRect(x + 1, y, 1, 1);
  }

  liveGroundCache.set(atm.id, c);
  return c;
}

/**
 * 渲染铺满全屏（256×224）的 60fps 活体 HD-2D 战地背景（实时联动 game.artStyle 与 game.atmosphere）
 */
export function renderLiveSceneBg(ctx, game, frame = 0, opts = {}) {
  const atm = getAtmosphere(game?.atmosphere);
  const A = game?.assets;
  const t = frame / 60;

  // 1. 全屏草地与十字石板古道缓存
  ctx.drawImage(getLiveGround(atm), 0, 0, LOGICAL_W, LOGICAL_H);

  if (A) {
    // 2. 动态水塘（两帧波纹）
    const wf = (frame >> 5) & 1;
    for (let wy = 48; wy <= 64; wy += 8) {
      for (let wx = 112; wx <= 152; wx += 8) {
        blit(ctx, A.water[wf], wx, wy);
        if (atm.waterTint) {
          ctx.fillStyle = atm.waterTint;
          ctx.fillRect(wx, wy, 8, 8);
        }
      }
    }

    // 3. 立体砖墙、钢墙与基地神龛（含右下偏移长投影）
    const bricks = [
      [16, 32], [24, 32], [16, 40], [24, 40],
      [148, 104], [156, 104], [208, 104], [216, 104],
      [208, 40], [216, 40], [208, 48], [216, 48],
    ];
    const steels = [
      [32, 32], [208, 56], [216, 56],
    ];
    const baseX = 181, baseY = 124;

    ctx.fillStyle = atm.shadow;
    for (const [bx, by] of bricks) ctx.fillRect(bx + 2, by + 2, 8, 8);
    for (const [sx, sy] of steels) ctx.fillRect(sx + 2, sy + 2, 8, 8);
    ctx.fillRect(baseX + 2, baseY + 2, 16, 16);

    for (const [bx, by] of bricks) blit(ctx, A.brick, bx, by);
    for (const [sx, sy] of steels) blit(ctx, A.steel, sx, sy);
    blit(ctx, A.base, baseX, baseY);

    // 基地暖金圣光
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const pulse = 0.85 + 0.15 * Math.sin(frame * 0.08);
    const bg = ctx.createRadialGradient(baseX + 8, baseY + 8, 1, baseX + 8, baseY + 8, 22);
    bg.addColorStop(0, `rgba(255, 206, 98, ${(atm.baseGlowAlpha * pulse).toFixed(2)})`);
    bg.addColorStop(1, 'rgba(255, 120, 30, 0)');
    ctx.fillStyle = bg;
    ctx.fillRect(baseX - 14, baseY - 14, 44, 44);
    ctx.restore();

    // 4. 巡逻行驶的当前风格玩家金坦与红坦（带偏移阴影、暖色点光源与车灯）
    const tf = (frame >> 3) & 1;
    const u = (t % 9) / 9;
    const px = u < 0.5 ? 20 + u * 2 * 200 : 220 - (u - 0.5) * 2 * 200;
    const pdir = u < 0.5 ? 1 : 3;
    const py = 167;
    const ey = 20 + (Math.sin(t * 0.85) * 0.5 + 0.5) * 56;
    const edir = Math.cos(t * 0.85) >= 0 ? 2 : 0;
    const ex = 181;

    ctx.fillStyle = atm.shadow;
    ctx.fillRect(Math.round(px) + 2, py + 2.5, 16, 15);
    ctx.fillRect(ex + 2, Math.round(ey) + 2.5, 16, 15);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const pcx = px + 8, pcy = py + 8;
    const pg = ctx.createRadialGradient(pcx, pcy, 1, pcx, pcy, atm.auraRadius);
    pg.addColorStop(0, `rgba(255, 222, 146, ${atm.auraAlpha})`);
    pg.addColorStop(1, 'rgba(255, 170, 70, 0)');
    ctx.fillStyle = pg;
    ctx.fillRect(pcx - atm.auraRadius, pcy - atm.auraRadius, atm.auraRadius * 2, atm.auraRadius * 2);

    const hdx = pdir === 1 ? 14 : -14;
    const hg = ctx.createRadialGradient(pcx + hdx, pcy, 1, pcx + hdx, pcy, atm.headlightRadius);
    hg.addColorStop(0, `rgba(255, 236, 178, ${atm.headlightAlpha})`);
    hg.addColorStop(1, 'rgba(255, 200, 110, 0)');
    ctx.fillStyle = hg;
    ctx.fillRect(pcx + hdx - atm.headlightRadius, pcy - atm.headlightRadius, atm.headlightRadius * 2, atm.headlightRadius * 2);
    ctx.restore();

    blit(ctx, A.tanks.player3[pdir][tf], Math.round(px), py);
    blit(ctx, A.tanks.armor4[edir][tf], ex, Math.round(ey));

    // 5. 高草丛遮挡点缀
    const gf = (frame >> 5) & 1;
    const grasses = [[80, 112], [88, 112], [80, 120], [160, 184], [168, 184]];
    for (const [gx, gy] of grasses) blit(ctx, A.grass[gf], gx, gy);
  }

  // 6. 氛围环境微罩 + 可选色调（如结算暗红余烬）+ 体积光束 + 确定性微尘 + 太阳泛晕 + 暗角
  if (atm.ambient) {
    ctx.fillStyle = atm.ambient;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
  }
  if (opts.tint) {
    ctx.fillStyle = opts.tint;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
  }

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const ox = ((i * 86 + t * 3.5) % (LOGICAL_W + 70)) - 50;
    const gr = ctx.createLinearGradient(ox, 0, ox + 46, 120);
    gr.addColorStop(0, atm.ray);
    gr.addColorStop(1, atm.rayEnd);
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.moveTo(ox, 0);
    ctx.lineTo(ox + 26, 0);
    ctx.lineTo(ox + 148, LOGICAL_H);
    ctx.lineTo(ox + 122, LOGICAL_H);
    ctx.closePath();
    ctx.fill();
  }

  const emberMode = !!opts.embers;
  const dustRgb = emberMode ? '255, 138, 74' : atm.dust;
  const count = emberMode ? 26 : 22;
  for (let i = 0; i < count; i++) {
    const h1 = ((i * 73 + 19) % 97) / 97;
    const h2 = ((i * 137 + 41) % 89) / 89;
    const sp = 0.35 + ((i * 29) % 17) / 20;
    const driftX = emberMode ? Math.sin(t * 1.6 + i * 0.9) * 6 : t * 4.5 * sp;
    const driftY = emberMode ? -t * 11 * sp : -t * 3.2 * sp + Math.sin(t * 1.4 + i) * 3;
    const x = ((h1 * LOGICAL_W + driftX) % LOGICAL_W + LOGICAL_W) % LOGICAL_W;
    const y = ((h2 * LOGICAL_H + driftY) % LOGICAL_H + LOGICAL_H) % LOGICAL_H;
    const al = Math.max(0.14, 0.36 + 0.36 * Math.sin(t * 2.2 + i));
    ctx.fillStyle = `rgba(${dustRgb}, ${al.toFixed(2)})`;
    ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    if ((atm.dustGlow || emberMode) && i % 3 === 0) {
      ctx.fillStyle = `rgba(${dustRgb}, ${(al * 0.44).toFixed(2)})`;
      ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
    }
  }
  ctx.restore();

  const sg = atm.sunGlow;
  const sunGrad = ctx.createRadialGradient(
    LOGICAL_W * sg.xRatio, LOGICAL_H * sg.yRatio, 2,
    LOGICAL_W * sg.xRatio, LOGICAL_H * sg.yRatio, LOGICAL_W * sg.radiusRatio
  );
  sunGrad.addColorStop(0, sg.color0);
  sunGrad.addColorStop(1, sg.color1);
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

  const vig = ctx.createRadialGradient(
    LOGICAL_W / 2, LOGICAL_H / 2, LOGICAL_W * 0.34,
    LOGICAL_W / 2, LOGICAL_H / 2, LOGICAL_W * 0.74
  );
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, atm.vignetteEdge);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
}

function getDioramaGround(atm) {
  if (dioramaCache.has(atm.id)) return dioramaCache.get(atm.id);
  const h = 44;
  const [c, g] = createLayer(LOGICAL_W, h);

  // 地平线过渡阴影与苍翠草地
  g.fillStyle = atm.grass3;
  g.fillRect(0, 0, LOGICAL_W, 4);
  g.fillStyle = atm.grass;
  g.fillRect(0, 4, LOGICAL_W, h - 4);

  // 确定性草地微粒纹理
  let seed = 31;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 240; i++) {
    const x = (rnd() * LOGICAL_W) | 0;
    const y = 4 + ((rnd() * (h - 4)) | 0);
    g.fillStyle = rnd() < 0.5 ? atm.grass2 : atm.grass3;
    g.fillRect(x, y, 1, 1 + (rnd() < 0.35 ? 1 : 0));
  }

  // 横贯底部石板古道
  const roadY = h - 22;
  for (let x = 0; x < LOGICAL_W; x += 16) {
    g.fillStyle = atm.pave;
    g.fillRect(x, roadY, 16, 15);
    g.fillStyle = atm.pave2;
    g.fillRect(x, roadY, 16, 1);
    g.fillRect(x + ((x * 3) % 10) + 2, roadY, 1, 15);
    g.fillStyle = atm.paveH;
    g.fillRect(x + 2, roadY + 3, 5, 1);
    g.fillRect(x + 9, roadY + 10, 4, 1);
  }
  g.fillStyle = atm.pave2;
  g.fillRect(0, roadY + 15, LOGICAL_W, 1);

  // 微弱野花点缀
  for (let i = 0; i < 14; i++) {
    const x = 6 + ((rnd() * (LOGICAL_W - 12)) | 0);
    const y = 5 + ((rnd() * 14) | 0);
    g.fillStyle = atm.flowers[0];
    g.fillRect(x, y, 1, 1);
    g.fillStyle = atm.flowers[1];
    g.fillRect(x + 1, y, 1, 1);
  }

  dioramaCache.set(atm.id, c);
  return c;
}

// 底部微缩战地布景（用于 TitleScene 主菜单舞台）
function renderTitleDiorama(ctx, atm, frame, assets) {
  const baseY = LOGICAL_H - 44;
  ctx.drawImage(getDioramaGround(atm), 0, baseY, LOGICAL_W, 44);
  if (!assets) return;

  const brickPositions = [
    [8, LOGICAL_H - 16], [16, LOGICAL_H - 16], [8, LOGICAL_H - 8], [16, LOGICAL_H - 8],
    [LOGICAL_W - 24, LOGICAL_H - 16], [LOGICAL_W - 16, LOGICAL_H - 16],
    [LOGICAL_W - 24, LOGICAL_H - 8], [LOGICAL_W - 16, LOGICAL_H - 8],
  ];
  const steelPositions = [
    [24, LOGICAL_H - 16], [LOGICAL_W - 32, LOGICAL_H - 16],
  ];

  // 立体地块右下长投影
  ctx.fillStyle = atm.shadow;
  for (const [bx, by] of brickPositions) ctx.fillRect(bx + 2, by + 2, 8, 8);
  for (const [sx, sy] of steelPositions) ctx.fillRect(sx + 2, sy + 2, 8, 8);
  const shrineX = LOGICAL_W / 2 - 8;
  const shrineY = LOGICAL_H - 19;
  ctx.fillRect(shrineX + 2, shrineY + 2, 16, 16);

  // 实体砖墙 / 钢墙 / 基地神龛
  for (const [bx, by] of brickPositions) blit(ctx, assets.brick, bx, by);
  for (const [sx, sy] of steelPositions) blit(ctx, assets.steel, sx, sy);
  blit(ctx, assets.base, shrineX, shrineY);

  // 基地暖金微光
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const pulse = 0.85 + 0.15 * Math.sin(frame * 0.08);
  const bg = ctx.createRadialGradient(shrineX + 8, shrineY + 8, 1, shrineX + 8, shrineY + 8, 22);
  bg.addColorStop(0, `rgba(255, 206, 98, ${(atm.baseGlowAlpha * pulse).toFixed(2)})`);
  bg.addColorStop(1, 'rgba(255, 120, 30, 0)');
  ctx.fillStyle = bg;
  ctx.fillRect(shrineX - 14, shrineY - 14, 44, 44);
  ctx.restore();

  // P1 与敌坦对峙 + 偏移投影 + 主角车灯光晕
  const p1x = 40, p1y = LOGICAL_H - 35;
  const e1x = LOGICAL_W - 56, e1y = LOGICAL_H - 35;
  ctx.fillStyle = atm.shadow;
  ctx.fillRect(p1x + 2, p1y + 2.5, 16, 15);
  ctx.fillRect(e1x + 2, e1y + 2.5, 16, 15);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const pg = ctx.createRadialGradient(p1x + 8, p1y + 8, 1, p1x + 8, p1y + 8, atm.auraRadius);
  pg.addColorStop(0, `rgba(255, 222, 146, ${atm.auraAlpha})`);
  pg.addColorStop(1, 'rgba(255, 170, 70, 0)');
  ctx.fillStyle = pg;
  ctx.fillRect(p1x + 8 - atm.auraRadius, p1y + 8 - atm.auraRadius, atm.auraRadius * 2, atm.auraRadius * 2);

  const hg = ctx.createRadialGradient(p1x + 22, p1y + 8, 1, p1x + 22, p1y + 8, atm.headlightRadius);
  hg.addColorStop(0, `rgba(255, 236, 178, ${atm.headlightAlpha})`);
  hg.addColorStop(1, 'rgba(255, 200, 110, 0)');
  ctx.fillStyle = hg;
  ctx.fillRect(p1x + 22 - atm.headlightRadius, p1y + 8 - atm.headlightRadius, atm.headlightRadius * 2, atm.headlightRadius * 2);
  ctx.restore();

  const tread = (frame >> 3) & 1;
  blit(ctx, assets.tanks.player3[1][tread], p1x, p1y);
  blit(ctx, assets.tanks.armor1[3][tread], e1x, e1y);

  // 路缘高草丛（随风摇曳）
  const sway = (frame >> 5) & 1;
  for (let x = 72; x <= LOGICAL_W - 80; x += 24) {
    if (x >= shrineX - 10 && x <= shrineX + 18) continue;
    blit(ctx, assets.grass[((x >> 3) + sway) & 1], x, LOGICAL_H - 21);
  }
}

/**
 * 渲染 HD-2D 统一舞台背景（氛围天空渐变 + 可选微缩战地 + 体积光束 + 确定性微粒 + 太阳/月光泛晕 + 暗角）
 */
export function renderHd2dBackdrop(ctx, atmInput, frame = 0, opts = {}) {
  const atm = atmInput || getAtmosphere();
  const t = frame / 60;
  const [top, mid, bottom] = atm.sceneBg;

  // 1. 氛围天空渐变
  const grad = ctx.createLinearGradient(0, 0, 0, LOGICAL_H);
  grad.addColorStop(0, top);
  grad.addColorStop(0.62, mid);
  grad.addColorStop(1, bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

  // 可选色调叠层（如 GameOverScene 暗红余烬氛围）
  if (opts.tint) {
    ctx.fillStyle = opts.tint;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
  }

  // 2. 可选底部活体微缩战地布景
  if (opts.diorama) {
    renderTitleDiorama(ctx, atm, frame, opts.assets);
  }

  // 3. 斜向体积光束（God Rays）
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const ox = ((i * 86 + t * 3.5) % (LOGICAL_W + 70)) - 50;
    const gr = ctx.createLinearGradient(ox, 0, ox + 46, 120);
    gr.addColorStop(0, atm.ray);
    gr.addColorStop(1, atm.rayEnd);
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.moveTo(ox, 0);
    ctx.lineTo(ox + 26, 0);
    ctx.lineTo(ox + 148, LOGICAL_H);
    ctx.lineTo(ox + 122, LOGICAL_H);
    ctx.closePath();
    ctx.fill();
  }

  // 4. 确定性漂浮微尘 / 萤火虫 / 火星粒子（仅依赖 frame，不影响任何游戏逻辑随机流）
  const emberMode = !!opts.embers;
  const dustRgb = emberMode ? '255, 138, 74' : atm.dust;
  const count = emberMode ? 26 : 22;
  for (let i = 0; i < count; i++) {
    const h1 = ((i * 73 + 19) % 97) / 97;
    const h2 = ((i * 137 + 41) % 89) / 89;
    const sp = 0.35 + ((i * 29) % 17) / 20;
    const driftX = emberMode ? Math.sin(t * 1.6 + i * 0.9) * 6 : t * 4.5 * sp;
    const driftY = emberMode ? -t * 11 * sp : -t * 3.2 * sp + Math.sin(t * 1.4 + i) * 3;
    const x = ((h1 * LOGICAL_W + driftX) % LOGICAL_W + LOGICAL_W) % LOGICAL_W;
    const y = ((h2 * LOGICAL_H + driftY) % LOGICAL_H + LOGICAL_H) % LOGICAL_H;
    const al = Math.max(0.14, 0.36 + 0.36 * Math.sin(t * 2.2 + i));
    ctx.fillStyle = `rgba(${dustRgb}, ${al.toFixed(2)})`;
    ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    if ((atm.dustGlow || emberMode) && i % 3 === 0) {
      ctx.fillStyle = `rgba(${dustRgb}, ${(al * 0.44).toFixed(2)})`;
      ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
    }
  }
  ctx.restore();

  // 5. 定向太阳/月光泛晕与柔和镜头暗角（零 blur）
  const sg = atm.sunGlow;
  const sx = LOGICAL_W * sg.xRatio;
  const sy = LOGICAL_H * sg.yRatio;
  const sr = LOGICAL_W * sg.radiusRatio;
  const sunGrad = ctx.createRadialGradient(sx, sy, 2, sx, sy, sr);
  sunGrad.addColorStop(0, sg.color0);
  sunGrad.addColorStop(1, sg.color1);
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

  const vig = ctx.createRadialGradient(
    LOGICAL_W / 2, LOGICAL_H / 2, LOGICAL_W * 0.32,
    LOGICAL_W / 2, LOGICAL_H / 2, LOGICAL_W * 0.72
  );
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, atm.vignetteEdge);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
}

/**
 * 绘制古典双线 HD-2D 画框面板（半透明底板 + 外部投影 + 外框 + 内凹细线 + 四角 2×2 金属角饰）
 */
export function drawHd2dPanel(ctx, x, y, w, h, atmInput, opts = {}) {
  const atm = atmInput || getAtmosphere();
  const { radius = 2, shadow = true, fill = atm.hudBg, border = null } = opts;
  const accent = border || atm.accent || '#f8c820';

  ctx.save();
  // 外部立体投影
  if (shadow) {
    ctx.fillStyle = 'rgba(6, 4, 14, 0.56)';
    ctx.beginPath();
    ctx.roundRect(x + 2, y + 2.5, w, h, radius);
    ctx.fill();
  }

  // 半透明深色底板 + 顶部微亮光泽
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();

  const sheen = ctx.createLinearGradient(x, y, x, y + h);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.05)');
  sheen.addColorStop(0.35, 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
  ctx.fillStyle = sheen;
  ctx.fill();

  // 外细边框
  ctx.strokeStyle = atm.fieldBorder;
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // 内凹细线
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
  ctx.lineWidth = 0.5;
  ctx.strokeRect(x + 2, y + 2, Math.max(1, w - 4), Math.max(1, h - 4));

  // 四角 2×2 像素金属角饰
  const corners = [
    [x + 1, y + 1],
    [x + w - 3, y + 1],
    [x + 1, y + h - 3],
    [x + w - 3, y + h - 3],
  ];
  for (const [cx, cy] of corners) {
    ctx.fillStyle = accent;
    ctx.fillRect(cx, cy, 2, 2);
    ctx.fillStyle = '#fff8dc';
    ctx.fillRect(cx, cy, 1, 1);
  }
  ctx.restore();
}

/**
 * 绘制渐隐细金分隔线 + 中央 2×2 菱形小徽记
 */
export function drawHd2dDivider(ctx, x, y, w, atmInput) {
  const atm = atmInput || getAtmosphere();
  const accent = atm.accent || '#f8c820';

  ctx.save();
  const gr = ctx.createLinearGradient(x, y, x + w, y);
  gr.addColorStop(0, 'rgba(255, 255, 255, 0)');
  gr.addColorStop(0.25, atm.fieldBorder);
  gr.addColorStop(0.5, accent);
  gr.addColorStop(0.75, atm.fieldBorder);
  gr.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gr;
  ctx.fillRect(x, y, w, 0.8);

  // 中央小菱形徽记
  const mx = Math.round(x + w / 2);
  ctx.fillStyle = accent;
  ctx.fillRect(mx - 1, y - 0.6, 2, 2);
  ctx.fillStyle = '#fff8dc';
  ctx.fillRect(mx - 0.5, y - 0.2, 1, 1);
  ctx.restore();
}

/**
 * 绘制菜单选中行高亮条（横向渐变 + 左侧呼吸光柱）
 */
export function drawHd2dMenuRow(ctx, x, y, w, h, atmInput, selected, frame = 0) {
  if (!selected) return;
  const atm = atmInput || getAtmosphere();
  const accent = atm.accent || '#f8c820';

  ctx.save();
  const gr = ctx.createLinearGradient(x, y, x + w, y);
  gr.addColorStop(0, 'rgba(255, 244, 200, 0.20)');
  gr.addColorStop(0.65, 'rgba(255, 232, 170, 0.08)');
  gr.addColorStop(1, 'rgba(255, 232, 170, 0)');
  ctx.fillStyle = gr;
  ctx.fillRect(x, y, w, h);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fillRect(x, y, w, 0.6);

  // 左侧呼吸细光柱
  ctx.globalAlpha = 0.78 + 0.22 * Math.sin(frame * 0.12);
  ctx.fillStyle = accent;
  ctx.fillRect(x, y + 1, 2, Math.max(2, h - 2));
  ctx.restore();
}
