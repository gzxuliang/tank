// 资源系统：4 套《歧路旅人》HD-2D 高精像素美术风格（军工精像素 / 蒸汽黄铜 / 明快战棋 / 战术机甲）
// 保持全部逻辑尺寸 _lw/_lh 与碰撞不变，内部离屏画布升级至 32×32 / 24×24 / 16×16 高精像素网格，按 styleId 缓存

const AS = 3; // 离屏静态图层超采样倍数

export const DEFAULT_ART_STYLE = 'military';

export const ART_STYLES = [
  { id: 'military', name: '军工精像素', desc: '合金弹头风 · 铆钉裙板与铸造装甲' },
  { id: 'steampunk', name: '蒸汽黄铜', desc: '歧路旅人古典风 · 黄铜鎏金与炉心' },
  { id: 'tactics', name: '明快战棋', desc: '高级战争风 · 利落轮廓与高辨识' },
  { id: 'mecha', name: '战术机甲', desc: '现代复合装甲与能量微光灯带' },
];

const ART_STYLE_MAP = Object.fromEntries(ART_STYLES.map((s) => [s.id, s]));
export const ART_STYLE_IDS = ART_STYLES.map((s) => s.id);

export function isValidArtStyle(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(ART_STYLE_MAP, id);
}

export function getArtStyle(id) {
  return isValidArtStyle(id) ? ART_STYLE_MAP[id] : ART_STYLE_MAP[DEFAULT_ART_STYLE];
}

export function nextArtStyleId(currentId, step = 1) {
  const idx = ART_STYLE_IDS.indexOf(currentId);
  const base = idx >= 0 ? idx : 0;
  const len = ART_STYLE_IDS.length;
  return ART_STYLE_IDS[((base + step) % len + len) % len];
}

// HD-2D 公共描边常量
export const HD_CONST = {
  out: '#22172e',
};

// 高精像素画布工厂：以 gw×gh 整数像素网格绘制，记录逻辑显示尺寸 _lw×_lh
function makeGridCanvas(lw, lh, gw, gh, fn) {
  const c = document.createElement('canvas');
  c.width = gw;
  c.height = gh;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  const R = (x, y, rw, rh, col) => {
    g.fillStyle = col;
    g.fillRect(Math.round(x), Math.round(y), Math.round(rw), Math.round(rh));
  };
  fn(g, R, gw, gh);
  c._lw = lw;
  c._lh = lh;
  return c;
}

// 通用矢量画布（出生法阵、护盾、HUD 图标等）
function makeCanvas(lw, lh, fn, smooth = false) {
  const c = document.createElement('canvas');
  c.width = lw * AS;
  c.height = lh * AS;
  const g = c.getContext('2d');
  g.scale(AS, AS);
  g.imageSmoothingEnabled = smooth;
  if (smooth) g.imageSmoothingQuality = 'high';
  fn(g);
  c._lw = lw;
  c._lh = lh;
  return c;
}

// 按精灵的逻辑尺寸贴图（关闭平滑保证像素粒粒分明、不糊边）
export function blit(ctx, img, x, y) {
  if (ctx.imageSmoothingEnabled) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, x, y, img._lw, img._lh);
    ctx.imageSmoothingEnabled = true;
  } else {
    ctx.drawImage(img, x, y, img._lw, img._lh);
  }
}

// 创建离屏缓存图层（返回 [画布, 逻辑坐标上下文]），用于静态层预渲染
export function createLayer(lw, lh, smooth = false) {
  const c = document.createElement('canvas');
  c.width = lw * AS;
  c.height = lh * AS;
  const g = c.getContext('2d');
  g.scale(AS, AS);
  g.imageSmoothingEnabled = smooth;
  if (smooth) g.imageSmoothingQuality = 'high';
  c._lw = lw;
  c._lh = lh;
  return [c, g];
}

function rotate90(src, times) {
  if (times === 0) return src;
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.translate(src.width / 2, src.height / 2);
  g.rotate((Math.PI / 2) * times);
  g.drawImage(src, -src.width / 2, -src.height / 2);
  c._lw = src._lw;
  c._lh = src._lh;
  return c;
}

function circle(g, x, y, r) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
}

// ---- 4 套风格高精 32×32 坦克配色表 ----
// 保留玩家金黄 / P2 翠绿 / 升级识别 / 4 种敌坦 / 护甲 4 血绿→黄→橙→红分级 / 闪光红坦辨识度
const TANK_PALS = {
  military: {
    out: '#1e1626',
    player0: { b: '#d89b32', l: '#f7d26a', d: '#8c5a18', t: '#47404f', td: '#25202c', acc: '#c9412e', tur: null, glow: '#ffe794', lv: 0 },
    player1: { b: '#d89b32', l: '#f7d26a', d: '#8c5a18', t: '#47404f', td: '#25202c', acc: '#80cc48', tur: '#94d854', glow: '#e8ff9c', lv: 1 },
    player2: { b: '#e2a636', l: '#ffe078', d: '#8c5a18', t: '#47404f', td: '#25202c', acc: '#44c2d4', tur: '#48c8d8', glow: '#b8f4ff', lv: 2 },
    player3: { b: '#e8ae38', l: '#ffea8c', d: '#986218', t: '#47404f', td: '#25202c', acc: '#e85028', tur: '#f88844', glow: '#fff4b8', lv: 3 },
    ally0:   { b: '#499e42', l: '#8ce072', d: '#255c28', t: '#3b4a42', td: '#1e2924', acc: '#e8c448', tur: null, glow: '#c8ffad', lv: 0 },
    ally1:   { b: '#499e42', l: '#8ce072', d: '#255c28', t: '#3b4a42', td: '#1e2924', acc: '#a0e050', tur: '#94d854', glow: '#c8ffad', lv: 1 },
    ally2:   { b: '#52ad4a', l: '#98eb7e', d: '#255c28', t: '#3b4a42', td: '#1e2924', acc: '#44c2d4', tur: '#48c8d8', glow: '#b8f4ff', lv: 2 },
    ally3:   { b: '#5cbb54', l: '#a6f58c', d: '#28642c', t: '#3b4a42', td: '#1e2924', acc: '#f07442', tur: '#f88844', glow: '#ffe0a8', lv: 3 },
    basic:   { b: '#9c9689', l: '#d2ccb8', d: '#5e5950', t: '#3f3d44', td: '#222026', acc: '#70685c', tur: null, glow: null, lv: 0 },
    fast:    { b: '#cfd8e4', l: '#f5f9ff', d: '#7a8799', t: '#353c48', td: '#1b1f29', acc: '#4488d8', tur: null, glow: null, lv: 0 },
    power:   { b: '#3e9c82', l: '#86e2c2', d: '#215a4c', t: '#304442', td: '#182424', acc: '#e8b848', tur: null, glow: null, lv: 0 },
    armor1:  { b: '#469e42', l: '#88e078', d: '#245824', t: '#364438', td: '#1a241c', acc: '#d4e858', tur: null, glow: null, lv: 0 },
    armor2:  { b: '#bfa834', l: '#f4e070', d: '#6e5c18', t: '#443e30', td: '#242018', acc: '#fff288', tur: null, glow: null, lv: 0 },
    armor3:  { b: '#c8722c', l: '#f8aa60', d: '#743c14', t: '#463830', td: '#241b16', acc: '#ffe078', tur: null, glow: null, lv: 0 },
    armor4:  { b: '#b84234', l: '#f28268', d: '#6c201a', t: '#44353a', td: '#23191e', acc: '#f0c450', tur: null, glow: null, lv: 0 },
    flash:   { b: '#e23a3a', l: '#ff9688', d: '#84161a', t: '#54262c', td: '#2c1016', acc: '#fff080', tur: '#ff8888', glow: '#ff9070', lv: 0 },
  },
  steampunk: {
    out: '#20141c',
    player0: { b: '#c98e3a', l: '#f8d882', d: '#784b1c', t: '#4c3832', td: '#261a18', acc: '#b8322a', tur: null, glow: '#ffcf68', lv: 0 },
    player1: { b: '#c98e3a', l: '#f8d882', d: '#784b1c', t: '#4c3832', td: '#261a18', acc: '#70c44e', tur: '#8ed268', glow: '#e0ff9a', lv: 1 },
    player2: { b: '#d4983f', l: '#ffe28e', d: '#784b1c', t: '#4c3832', td: '#261a18', acc: '#44c2d4', tur: '#54cde0', glow: '#a8f4ff', lv: 2 },
    player3: { b: '#dca244', l: '#fff0a4', d: '#86541e', t: '#4c3832', td: '#261a18', acc: '#e03e28', tur: '#f27848', glow: '#ffe994', lv: 3 },
    ally0:   { b: '#428c62', l: '#88d8a2', d: '#22523a', t: '#3b423c', td: '#1c221e', acc: '#e2b850', tur: null, glow: '#98f5c4', lv: 0 },
    ally1:   { b: '#428c62', l: '#88d8a2', d: '#22523a', t: '#3b423c', td: '#1c221e', acc: '#94dc5a', tur: '#8ed268', glow: '#b8ffbc', lv: 1 },
    ally2:   { b: '#49996b', l: '#94e4ae', d: '#22523a', t: '#3b423c', td: '#1c221e', acc: '#44c2d4', tur: '#54cde0', glow: '#a8f4ff', lv: 2 },
    ally3:   { b: '#52a676', l: '#a2f0ba', d: '#255a40', t: '#3b423c', td: '#1c221e', acc: '#e04832', tur: '#f27848', glow: '#ffd69a', lv: 3 },
    basic:   { b: '#786e68', l: '#b4a89e', d: '#48403c', t: '#362e30', td: '#1c1618', acc: '#c89242', tur: null, glow: null, lv: 0 },
    fast:    { b: '#9aa4b2', l: '#dce4ef', d: '#586270', t: '#363a44', td: '#1a1d24', acc: '#d49e48', tur: null, glow: null, lv: 0 },
    power:   { b: '#3d7d74', l: '#7cc8ba', d: '#1f4944', t: '#2f3d3c', td: '#162020', acc: '#e0a848', tur: null, glow: '#84f0dc', lv: 0 },
    armor1:  { b: '#3d7e4e', l: '#78c488', d: '#1f482a', t: '#343c34', td: '#181e18', acc: '#d6bc58', tur: null, glow: '#98f0a4', lv: 0 },
    armor2:  { b: '#a88f38', l: '#e6ca68', d: '#5c4c18', t: '#3e382e', td: '#1e1a14', acc: '#ffe478', tur: null, glow: '#ffea8a', lv: 0 },
    armor3:  { b: '#b05e30', l: '#eb9860', d: '#643216', t: '#40302c', td: '#201614', acc: '#ffbf5e', tur: null, glow: '#ffb870', lv: 0 },
    armor4:  { b: '#8e3836', l: '#d4746a', d: '#521c1e', t: '#3e2c30', td: '#201418', acc: '#e8ba58', tur: null, glow: '#ff8a58', lv: 0 },
    flash:   { b: '#d83834', l: '#ff907a', d: '#7a181a', t: '#502428', td: '#2a1014', acc: '#ffe98a', tur: '#ff8874', glow: '#ff8450', lv: 0 },
  },
  tactics: {
    out: '#182034',
    player0: { b: '#f2b824', l: '#fff078', d: '#c07410', t: '#485266', td: '#282e3d', acc: '#e84438', tur: null, glow: '#fff290', lv: 0 },
    player1: { b: '#f2b824', l: '#fff078', d: '#c07410', t: '#485266', td: '#282e3d', acc: '#70dc48', tur: '#88e858', glow: '#dcff98', lv: 1 },
    player2: { b: '#f6c228', l: '#fff48a', d: '#c07410', t: '#485266', td: '#282e3d', acc: '#38d0f2', tur: '#4cd8f8', glow: '#a8f6ff', lv: 2 },
    player3: { b: '#ffca2c', l: '#ffffa0', d: '#c87c10', t: '#485266', td: '#282e3d', acc: '#ff5238', tur: '#ff7840', glow: '#fff8b8', lv: 3 },
    ally0:   { b: '#3cc452', l: '#90f88c', d: '#1e7e34', t: '#3c504a', td: '#202e2c', acc: '#ffd638', tur: null, glow: '#a6ff9e', lv: 0 },
    ally1:   { b: '#3cc452', l: '#90f88c', d: '#1e7e34', t: '#3c504a', td: '#202e2c', acc: '#9cf454', tur: '#88e858', glow: '#b8ff9e', lv: 1 },
    ally2:   { b: '#42ce5a', l: '#9eff98', d: '#1e7e34', t: '#3c504a', td: '#202e2c', acc: '#38d0f2', tur: '#4cd8f8', glow: '#a8f6ff', lv: 2 },
    ally3:   { b: '#4ad862', l: '#aaffaa', d: '#22883a', t: '#3c504a', td: '#202e2c', acc: '#ff643c', tur: '#ff7840', glow: '#ffe29c', lv: 3 },
    basic:   { b: '#8e98ac', l: '#cad4e6', d: '#586278', t: '#3c4456', td: '#202634', acc: '#62708a', tur: null, glow: null, lv: 0 },
    fast:    { b: '#dce6f4', l: '#ffffff', d: '#8fa2be', t: '#3e4a60', td: '#222a3a', acc: '#3498f8', tur: null, glow: null, lv: 0 },
    power:   { b: '#24b494', l: '#7cf2d2', d: '#12705e', t: '#2e4848', td: '#1a2c2e', acc: '#ffd240', tur: null, glow: null, lv: 0 },
    armor1:  { b: '#38bc48', l: '#8cf288', d: '#1e742c', t: '#324a3a', td: '#1a2820', acc: '#d8f458', tur: null, glow: null, lv: 0 },
    armor2:  { b: '#e0c028', l: '#fff478', d: '#987612', t: '#444632', td: '#24261a', acc: '#ffffff', tur: null, glow: null, lv: 0 },
    armor3:  { b: '#eb7a28', l: '#ffba68', d: '#9c4412', t: '#4a3832', td: '#281c18', acc: '#ffe668', tur: null, glow: null, lv: 0 },
    armor4:  { b: '#d8423e', l: '#ff8878', d: '#8c1c20', t: '#4a323e', td: '#281822', acc: '#ffd648', tur: null, glow: null, lv: 0 },
    flash:   { b: '#ff3c46', l: '#ff9ca0', d: '#a61422', t: '#5a2434', td: '#30101c', acc: '#fff270', tur: '#ff9094', glow: '#ff8088', lv: 0 },
  },
  mecha: {
    out: '#111622',
    player0: { b: '#3e4a5e', l: '#7c8ca6', d: '#232a38', t: '#29303d', td: '#151922', acc: '#ffb830', tur: null, glow: '#ffd666', lv: 0 },
    player1: { b: '#3e4a5e', l: '#7c8ca6', d: '#232a38', t: '#29303d', td: '#151922', acc: '#80f458', tur: '#547858', glow: '#b4ff90', lv: 1 },
    player2: { b: '#44526a', l: '#889bb8', d: '#232a38', t: '#29303d', td: '#151922', acc: '#38e8ff', tur: '#46748a', glow: '#98f6ff', lv: 2 },
    player3: { b: '#48566e', l: '#96a8c4', d: '#273042', t: '#29303d', td: '#151922', acc: '#ffd244', tur: '#7c5646', glow: '#fff08c', lv: 3 },
    ally0:   { b: '#34524c', l: '#6ca094', d: '#1e332f', t: '#263634', td: '#131d1c', acc: '#38f0a4', tur: null, glow: '#84ffca', lv: 0 },
    ally1:   { b: '#34524c', l: '#6ca094', d: '#1e332f', t: '#263634', td: '#131d1c', acc: '#94ff62', tur: '#4c7050', glow: '#b8ff98', lv: 1 },
    ally2:   { b: '#395b55', l: '#76ae9f', d: '#1e332f', t: '#263634', td: '#131d1c', acc: '#38e8ff', tur: '#46748a', glow: '#98f6ff', lv: 2 },
    ally3:   { b: '#3f665f', l: '#82beae', d: '#223a35', t: '#263634', td: '#131d1c', acc: '#ffb842', tur: '#745646', glow: '#ffe498', lv: 3 },
    basic:   { b: '#525a6a', l: '#8c96a8', d: '#303642', t: '#262b36', td: '#14171f', acc: '#70b8ff', tur: null, glow: '#70b8ff', lv: 0 },
    fast:    { b: '#6e7c92', l: '#b4c4dc', d: '#3d4758', t: '#28303e', td: '#141922', acc: '#38e4ff', tur: null, glow: '#7ef2ff', lv: 0 },
    power:   { b: '#2d5c5c', l: '#62a4a2', d: '#1a3a3c', t: '#203236', td: '#101b1e', acc: '#50ff9c', tur: null, glow: '#80ffbc', lv: 0 },
    armor1:  { b: '#2e5842', l: '#5ca07a', d: '#1a3626', t: '#223228', td: '#121a15', acc: '#58ff74', tur: null, glow: '#92ff9e', lv: 0 },
    armor2:  { b: '#5c542c', l: '#9e9254', d: '#383218', t: '#302c20', td: '#1a1810', acc: '#ffea54', tur: null, glow: '#fff48c', lv: 0 },
    armor3:  { b: '#64422c', l: '#aa7654', d: '#3c2418', t: '#32241c', td: '#1c120e', acc: '#ff9638', tur: null, glow: '#ffb870', lv: 0 },
    armor4:  { b: '#563642', l: '#966272', d: '#321e28', t: '#2d2028', td: '#181016', acc: '#ff4458', tur: null, glow: '#ff6e7c', lv: 0 },
    flash:   { b: '#782636', l: '#c8586a', d: '#44121c', t: '#3a1a24', td: '#200c14', acc: '#ffea54', tur: '#9c3648', glow: '#ff7060', lv: 0 },
  },
};

// ---- 高精 32×32 坦克绘制工厂（4 套风格 × 全车型）----
function drawTankSprite(styleId, role, frame = 0, big = false) {
  const palSet = TANK_PALS[styleId] || TANK_PALS[DEFAULT_ART_STYLE];
  const pal = palSet[role];
  const out = palSet.out;
  const off = frame ? 2 : 0;

  const isHeavy = role.startsWith('armor') || big;
  const isFast = role === 'fast';
  const isPower = role === 'power';
  const isPlayer = role.startsWith('player') || role.startsWith('ally');
  const turBody = pal.tur || pal.b;

  return makeGridCanvas(16, 16, 32, 32, (g, R) => {
    // 1. 军工精像素（合金弹头风）
    if (styleId === 'military') {
      const tw = isHeavy ? 7 : (isFast ? 5 : 6);
      const lx = isHeavy ? 1 : (isFast ? 4 : 2);
      const rx = 32 - lx - tw;
      R(lx, 4, tw, 24, out); R(rx, 4, tw, 24, out);
      R(lx + 1, 5, tw - 2, 22, pal.t); R(rx + 1, 5, tw - 2, 22, pal.t);
      for (let y = 5 + off; y < 26; y += 4) {
        R(lx + 1, y, tw - 2, 2, pal.td); R(rx + 1, y, tw - 2, 2, pal.td);
        R(lx + 1, y, 1, 1, '#7c7484'); R(rx + tw - 2, y, 1, 1, '#7c7484');
      }
      R(lx, 4, tw, 3, pal.d); R(rx, 4, tw, 3, pal.d);
      R(lx + 1, 4, tw - 2, 1, pal.l); R(rx + 1, 4, tw - 2, 1, pal.l);

      const bx = lx + tw - 1, bw = rx - bx + 1;
      R(bx, 5, bw, 22, out);
      R(bx + 1, 6, bw - 2, 20, pal.b);
      R(bx + 1, 6, bw - 2, 3, pal.l);
      R(bx + 1, 6, 2, 20, pal.l);
      R(bx + bw - 3, 6, 2, 20, pal.d);
      R(bx + 1, 23, bw - 2, 3, pal.d);
      for (let y = 21; y <= 24; y += 2) R(bx + 3, y, bw - 6, 1, out);
      R(bx + 2, 6, 2, 2, '#fff7cc'); R(bx + bw - 4, 6, 2, 2, '#fff7cc');
      R(bx + 2, 9, bw - 4, 2, pal.acc);
      if (isHeavy) {
        R(lx + 1, 8, 2, 16, pal.b); R(rx + tw - 3, 8, 2, 16, pal.b);
        for (let y = 10; y <= 22; y += 4) { R(lx + 1, y, 1, 1, pal.l); R(rx + tw - 2, y, 1, 1, pal.l); }
      }

      const barrelW = big ? 6 : (isPower || isHeavy || pal.lv >= 2 ? 4 : 3);
      const barrelLen = isPower ? 15 : (big ? 13 : 12);
      const barrelX = 16 - Math.floor(barrelW / 2);
      R(barrelX - 1, 1, barrelW + 2, barrelLen + 2, out);
      R(barrelX, 2, barrelW, barrelLen, pal.d);
      R(barrelX, 2, Math.max(1, barrelW - 1), barrelLen, turBody);
      R(barrelX, 2, 1, barrelLen, pal.l);
      R(barrelX - 2, 1, barrelW + 4, 3, out);
      R(barrelX - 1, 2, barrelW + 2, 1, pal.l);

      const tx = isHeavy ? 9 : (isFast ? 11 : 10);
      const tw2 = 32 - tx * 2;
      R(tx, 10, tw2, 12, out);
      R(tx + 1, 11, tw2 - 2, 10, turBody);
      R(tx + 1, 11, tw2 - 2, 2, pal.l);
      R(tx + 1, 11, 2, 10, pal.l);
      R(tx + tw2 - 3, 12, 2, 9, pal.d);
      R(tx + 2, 19, tw2 - 4, 2, pal.d);
      R(13, 13, 6, 5, out); R(14, 14, 4, 3, pal.l); R(15, 15, 2, 2, pal.d);
      if (big || pal.lv >= 3) {
        R(15, 14, 2, 3, '#fff9d6'); R(14, 15, 4, 1, '#fff9d6');
      }
      if (isPlayer) R(tx + tw2 - 2, 18, 1, 8, '#e8e2d8');
      return;
    }

    // 2. 蒸汽黄铜机械（歧路旅人古典风）
    if (styleId === 'steampunk') {
      const tw = isHeavy ? 7 : (isFast ? 5 : 6);
      const lx = isHeavy ? 1 : (isFast ? 4 : 2);
      const rx = 32 - lx - tw;
      R(lx, 5, tw, 22, out); R(rx, 5, tw, 22, out);
      R(lx + 1, 6, tw - 2, 20, pal.t); R(rx + 1, 6, tw - 2, 20, pal.t);
      for (let y = 6 + off; y < 25; y += 4) {
        R(lx + 1, y, tw - 2, 2, pal.td); R(rx + 1, y, tw - 2, 2, pal.td);
        R(lx + 2, y + 2, 2, 1, '#c89b4a'); R(rx + 2, y + 2, 2, 1, '#c89b4a');
      }
      const bx = lx + tw - 1, bw = rx - bx + 1;
      R(bx, 5, bw, 22, out);
      R(bx + 1, 6, bw - 2, 20, pal.b);
      R(bx + 1, 6, bw - 2, 2, '#f0cc72'); R(bx + 1, 24, bw - 2, 2, '#8c6428');
      R(bx + 1, 6, 2, 20, pal.l); R(bx + bw - 3, 6, 2, 20, pal.d);
      if (isHeavy) {
        for (let sx = bx + 1; sx < bx + bw - 1; sx += 4) {
          R(sx, 2, 2, 4, out); R(sx, 3, 1, 2, '#f0d488');
        }
      }
      R(bx + 2, 23, 3, 5, out); R(bx + 3, 24, 1, 3, '#e0b058');
      R(bx + bw - 5, 23, 3, 5, out); R(bx + bw - 4, 24, 1, 3, '#e0b058');
      if (frame) { R(bx + 2, 28, 2, 2, 'rgba(255,245,220,.55)'); R(bx + bw - 4, 29, 2, 2, 'rgba(255,245,220,.45)'); }

      const barrelW = big ? 6 : (isPower || pal.lv >= 2 ? 4 : 3);
      const barrelLen = isPower ? 14 : 12;
      const bx0 = 16 - Math.floor(barrelW / 2);
      R(bx0 - 1, 1, barrelW + 2, barrelLen, out);
      R(bx0, 2, barrelW, barrelLen - 2, pal.lv >= 1 ? turBody : '#c89642');
      R(bx0, 2, 1, barrelLen - 2, '#fff0b0');
      R(bx0 - 2, 1, barrelW + 4, 3, out);
      R(bx0 - 1, 2, barrelW + 2, 1, '#f8dc8a');

      const tx = isFast ? 10 : 9;
      const tw2 = 32 - tx * 2;
      R(tx, 10, tw2, 12, out);
      R(tx + 1, 11, tw2 - 2, 10, turBody);
      R(tx + 2, 11, tw2 - 4, 2, pal.l);
      R(tx + 1, 12, 2, 8, pal.l);
      R(tx + tw2 - 3, 12, 2, 8, pal.d);
      R(tx + 2, 19, tw2 - 4, 2, pal.d);
      R(tx + 2, 12, 1, 1, '#fff3c0'); R(tx + tw2 - 3, 12, 1, 1, '#fff3c0');
      R(tx + 2, 19, 1, 1, '#b8883a'); R(tx + tw2 - 3, 19, 1, 1, '#b8883a');
      R(14, 14, 4, 4, out);
      R(15, 15, 2, 2, pal.acc);
      R(15, 15, 1, 1, '#fff6cc');
      if (big || pal.lv >= 3) {
        R(15, 13, 2, 1, '#fff6cc'); R(15, 18, 2, 1, '#fff6cc');
      }
      return;
    }

    // 3. 明快战棋像素（高级战争风）
    if (styleId === 'tactics') {
      const tw = isHeavy ? 7 : (isFast ? 5 : 6);
      const lx = isHeavy ? 2 : (isFast ? 4 : 3);
      const rx = 32 - lx - tw;
      R(lx, 5, tw, 23, out); R(rx, 5, tw, 23, out);
      R(lx + 1, 6, tw - 2, 21, pal.t); R(rx + 1, 6, tw - 2, 21, pal.t);
      for (let y = 6 + off; y < 26; y += 4) {
        R(lx + 1, y, tw - 2, 2, pal.td); R(rx + 1, y, tw - 2, 2, pal.td);
        R(lx + 2, y + 2, tw - 4, 1, '#9eb0cc'); R(rx + 2, y + 2, tw - 4, 1, '#9eb0cc');
      }
      const bx = lx + tw - 2, bw = rx - bx + 2;
      R(bx, 6, bw, 20, out);
      R(bx + 1, 7, bw - 2, 18, pal.b);
      R(bx + 1, 7, bw - 2, 3, pal.l);
      R(bx + 1, 22, bw - 2, 3, pal.d);
      R(bx + 3, 9, bw - 6, 2, pal.acc);

      const bw2 = big ? 6 : (isPower || isHeavy || pal.lv >= 2 ? 5 : 4);
      const bx0 = 16 - Math.floor(bw2 / 2);
      const blen = isPower ? 14 : 12;
      R(bx0 - 1, 1, bw2 + 2, blen, out);
      R(bx0, 2, bw2, blen - 2, turBody);
      R(bx0, 2, 2, blen - 2, pal.l);
      R(bx0 + bw2 - 1, 2, 1, blen - 2, pal.d);
      R(bx0 - 1, 2, bw2 + 2, 2, pal.acc);

      const tx = isFast ? 10 : 8;
      const tw2 = 32 - tx * 2;
      R(tx, 10, tw2, 13, out);
      R(tx + 1, 11, tw2 - 2, 11, turBody);
      R(tx + 2, 11, tw2 - 4, 3, pal.l);
      R(tx + 1, 19, tw2 - 2, 3, pal.d);
      R(tx + 3, 13, 3, 2, '#ffffff');
      if (big || isHeavy || pal.lv >= 3) {
        R(14, 15, 4, 4, out); R(15, 16, 2, 2, '#fff598');
      }
      return;
    }

    // 4. 战术机甲微缩（现代装甲 + 能量灯带）
    const tw = isHeavy ? 7 : (isFast ? 5 : 6);
    const lx = isHeavy ? 1 : (isFast ? 4 : 2);
    const rx = 32 - lx - tw;
    R(lx, 4, tw, 24, out); R(rx, 4, tw, 24, out);
    R(lx + 1, 5, tw - 2, 22, pal.t); R(rx + 1, 5, tw - 2, 22, pal.t);
    for (let y = 5 + off; y < 26; y += 4) {
      R(lx + 1, y, tw - 2, 2, pal.td); R(rx + 1, y, tw - 2, 2, pal.td);
    }
    R(lx + tw - 2, 7, 2, 18, pal.d); R(rx, 7, 2, 18, pal.d);
    R(lx + tw - 2, 10, 1, 12, pal.acc); R(rx + 1, 10, 1, 12, pal.acc);

    const bx = lx + tw - 1, bw = rx - bx + 1;
    R(bx, 4, bw, 24, out);
    R(bx + 1, 5, bw - 2, 22, pal.b);
    R(bx + 2, 5, bw - 4, 4, pal.l);
    R(bx + 1, 22, bw - 2, 5, pal.d);
    R(bx + 2, 9, bw - 4, 1, out); R(15, 5, 2, 4, out);
    R(bx + 2, 6, 3, 2, pal.acc); R(bx + bw - 5, 6, 3, 2, pal.acc);

    const bw3 = big ? 6 : (isPower || pal.lv >= 2 ? 4 : 3);
    const bx0 = 16 - Math.floor(bw3 / 2);
    const blen = isPower ? 15 : 14;
    R(bx0 - 1, 0, bw3 + 2, blen, out);
    R(bx0, 1, bw3, blen - 2, pal.d);
    R(bx0, 1, 1, blen - 2, pal.l);
    R(15, 2, 2, blen - 5, pal.acc);

    const tx = isFast ? 10 : 9;
    const tw2 = 32 - tx * 2;
    R(tx, 10, tw2, 13, out);
    R(tx + 1, 11, tw2 - 2, 11, turBody);
    R(tx + 2, 11, tw2 - 4, 3, pal.l);
    R(tx + 1, 19, tw2 - 2, 3, pal.d);
    R(13, 14, 6, 3, out);
    R(14, 15, 4, 1, pal.glow || pal.acc);
    if (big || pal.lv >= 3) R(13, 18, 6, 2, pal.acc);
  });
}

// ---- 高精 16×16 立体地形绘制（逻辑尺寸 8×8，4 套风格独立造型）----
function drawTile(styleId, type, frame = 0) {
  const out = styleId === 'tactics' ? '#182034' : (styleId === 'mecha' ? '#111622' : '#22172e');
  return makeGridCanvas(8, 8, 16, 16, (g, R) => {
    if (type === 'brick') {
      if (styleId === 'military') {
        R(0, 0, 16, 16, out);
        R(1, 12, 14, 3, '#6e3222');
        R(1, 1, 14, 11, '#c8663c');
        R(1, 1, 14, 1, '#f0a672'); R(1, 1, 1, 11, '#e69460');
        R(1, 6, 14, 1, '#582418'); R(8, 1, 1, 5, '#582418'); R(4, 7, 1, 5, '#582418'); R(12, 7, 1, 5, '#582418');
        R(2, 2, 4, 2, '#d87a4a'); R(10, 8, 3, 2, '#a84c2c');
        R(12, 2, 2, 1, '#6a9646'); R(2, 10, 2, 1, '#588238');
      } else if (styleId === 'steampunk') {
        R(0, 0, 16, 16, out);
        R(1, 12, 14, 3, '#7e5a3a');
        R(1, 1, 14, 11, '#cfa46e');
        R(1, 1, 14, 1, '#f8deb0'); R(1, 1, 1, 11, '#e8c48c');
        R(1, 6, 14, 1, '#66462c'); R(7, 1, 1, 5, '#66462c'); R(11, 7, 1, 5, '#66462c'); R(4, 7, 1, 5, '#66462c');
        R(9, 2, 4, 2, '#e2be88'); R(2, 8, 2, 2, '#b48652');
      } else if (styleId === 'tactics') {
        R(0, 0, 16, 16, out);
        R(1, 12, 14, 3, '#a43e1e');
        R(1, 1, 14, 11, '#e67838');
        R(1, 1, 14, 2, '#ffb668');
        R(1, 6, 14, 1, '#7c2c16'); R(8, 1, 1, 5, '#7c2c16'); R(4, 7, 1, 5, '#7c2c16'); R(12, 7, 1, 5, '#7c2c16');
      } else {
        R(0, 0, 16, 16, out);
        R(1, 12, 14, 3, '#444c5c');
        R(1, 1, 14, 11, '#7d8798');
        R(1, 1, 14, 1, '#b8c4d6');
        R(1, 6, 14, 1, '#343b48'); R(8, 1, 1, 11, '#343b48');
        R(2, 9, 4, 2, '#e8a832'); R(10, 9, 4, 2, '#e8a832');
      }
      return;
    }

    if (type === 'steel') {
      if (styleId === 'military') {
        R(0, 0, 16, 16, out); R(1, 12, 14, 3, '#4e5a6e');
        R(1, 1, 14, 11, '#a2b0c4'); R(1, 1, 14, 1, '#edf4ff'); R(1, 1, 1, 11, '#dce6f5');
        R(3, 3, 10, 7, '#7c8a9e'); R(4, 4, 8, 5, '#b6c4d8');
        for (const [x, y] of [[2, 2], [13, 2], [2, 10], [13, 10]]) R(x, y, 1, 1, '#3a4456');
      } else if (styleId === 'steampunk') {
        R(0, 0, 16, 16, out); R(1, 12, 14, 3, '#3c3644');
        R(1, 1, 14, 11, '#6a6476'); R(1, 1, 14, 1, '#c8a664'); R(1, 11, 14, 1, '#8c6a34');
        R(3, 3, 10, 7, '#4c4658'); R(5, 5, 6, 3, '#c89e52'); R(6, 5, 4, 1, '#fff0b0');
      } else if (styleId === 'tactics') {
        R(0, 0, 16, 16, out); R(1, 12, 14, 3, '#6a7c96');
        R(1, 1, 14, 11, '#cedcf0'); R(1, 1, 14, 2, '#ffffff');
        R(7, 2, 2, 9, '#889ab6'); R(2, 6, 12, 2, '#889ab6');
        R(3, 3, 2, 2, '#ffffff'); R(11, 3, 2, 2, '#ffffff');
      } else {
        R(0, 0, 16, 16, out); R(1, 12, 14, 3, '#283446');
        R(1, 1, 14, 11, '#4c5e78'); R(1, 1, 14, 1, '#84a8d0');
        R(4, 3, 8, 7, '#34445a'); R(5, 4, 6, 5, '#5a7292');
        R(6, 6, 4, 1, '#58d8ff');
      }
      return;
    }

    if (type === 'water') {
      const f = frame ? 3 : 0;
      const w1 = styleId === 'mecha' ? '#1c4478' : (styleId === 'tactics' ? '#2486d8' : '#26629e');
      const w2 = styleId === 'mecha' ? '#2c64a8' : (styleId === 'tactics' ? '#44a8f4' : '#3a84be');
      const w3 = styleId === 'mecha' ? '#70e8ff' : '#a8e4ff';
      R(0, 0, 16, 16, out); R(0, 1, 16, 15, w1); R(0, 5, 16, 6, w2);
      for (let i = 0; i < 3; i++) R((i * 6 + f) % 13, 3 + i * 4, 4, 1, w3);
      R((4 + f) % 12, 6, 2, 1, '#fff4be');
      return;
    }

    if (type === 'grass') {
      const g1 = styleId === 'steampunk' ? '#3d6432' : (styleId === 'tactics' ? '#248c38' : (styleId === 'mecha' ? '#285a4c' : '#355c2c'));
      const g2 = styleId === 'steampunk' ? '#6a9642' : (styleId === 'tactics' ? '#58cc4c' : (styleId === 'mecha' ? '#448a72' : '#588c3e'));
      const g3 = styleId === 'steampunk' ? '#b8c860' : (styleId === 'tactics' ? '#a6f478' : (styleId === 'mecha' ? '#78d4aa' : '#96d064'));
      const sw = frame ? 1 : 0;
      // 底部微影使高草从地面浮起遮挡坦克
      R(1, 13, 14, 3, 'rgba(20, 14, 34, 0.36)');
      if (styleId === 'tactics') {
        R(1, 3, 14, 12, out); R(2, 4, 12, 10, g1);
        R(3 + sw, 4, 5, 5, g2); R(8 + sw, 6, 5, 5, g2); R(4, 9, 6, 4, g2);
        R(4 + sw, 5, 2, 2, g3); R(9 + sw, 7, 2, 2, g3);
      } else {
        for (let i = 0; i < 7; i++) {
          const bx = 1 + i * 2, h = 9 + ((i * 5) % 4);
          R(bx, 15 - h, 2, h, g1); R(bx + sw, 14 - h, 2, 4, g2); R(bx + sw, 14 - h, 1, 2, g3);
        }
        R(4, 8, 2, 1, styleId === 'mecha' ? '#68f4ff' : '#ffd86a');
        R(11, 10, 1, 1, styleId === 'mecha' ? '#68f4ff' : '#f28a9a');
      }
      return;
    }

    // ice
    R(0, 0, 16, 16, '#48749e'); R(1, 1, 14, 14, '#b8e0fa');
    R(1, 1, 14, 2, '#f0faff'); R(1, 1, 2, 14, '#e6f6ff');
    R(3, 5, 2, 2, '#ffffff'); R(5, 3, 2, 2, '#ffffff');
    R(9, 4, 1, 4, '#6aa0cc'); R(8, 8, 3, 1, '#6aa0cc'); R(10, 9, 1, 4, '#6aa0cc');
  });
}

// ---- 高精 32×32 基地与废墟（逻辑尺寸 16×16）----
function drawBase(styleId, dead = false) {
  const out = styleId === 'tactics' ? '#182034' : (styleId === 'mecha' ? '#111622' : '#22172e');
  return makeGridCanvas(16, 16, 32, 32, (g, R) => {
    if (dead) {
      R(2, 16, 28, 14, out); R(4, 18, 24, 10, '#3a3242');
      R(6, 14, 7, 8, '#544a5e'); R(15, 12, 9, 10, '#4a4054'); R(22, 16, 6, 8, '#544a5e');
      R(10, 22, 5, 2, '#c84828'); R(17, 24, 4, 2, '#ff8038');
      return;
    }
    if (styleId === 'military') {
      R(2, 2, 28, 28, out); R(3, 24, 26, 5, '#686058'); R(3, 3, 26, 21, '#b8ae9c');
      R(3, 3, 26, 2, '#ece4d2'); R(5, 5, 22, 17, '#282032');
      R(7, 9, 18, 4, '#f0c448'); R(9, 13, 14, 3, '#c89228'); R(13, 6, 6, 12, '#ffe078');
      R(14, 8, 4, 8, '#d83a2c'); R(11, 10, 10, 3, '#d83a2c'); R(15, 8, 2, 4, '#fff6cc');
    } else if (styleId === 'steampunk') {
      R(3, 2, 26, 28, out); R(4, 23, 24, 6, '#8e6c3c'); R(4, 3, 24, 20, '#e8d094');
      R(4, 3, 24, 2, '#fff8de'); R(6, 5, 20, 16, '#261a38');
      R(8, 8, 16, 10, '#46325e');
      R(10, 10, 12, 3, '#f8d262'); R(13, 6, 6, 13, '#ffe896');
      R(14, 9, 4, 6, '#e64238'); R(15, 10, 2, 2, '#ffffff');
    } else if (styleId === 'tactics') {
      R(2, 2, 28, 28, out); R(3, 24, 26, 5, '#305898'); R(3, 3, 26, 21, '#4c88e0');
      R(3, 3, 26, 2, '#92c8ff'); R(6, 6, 20, 15, '#1d3258');
      R(7, 9, 18, 4, '#ffd838'); R(10, 13, 12, 3, '#f0a418');
      R(13, 6, 6, 13, '#fff078'); R(14, 9, 4, 4, '#ff4438');
    } else {
      R(2, 2, 28, 28, out); R(3, 24, 26, 5, '#223044'); R(3, 3, 26, 21, '#3c506c');
      R(3, 3, 26, 2, '#78a8dc'); R(6, 6, 20, 15, '#121a2a');
      R(9, 8, 14, 11, '#1c3a56'); R(11, 10, 10, 7, '#38d8ff');
      R(13, 11, 6, 5, '#b8f8ff'); R(15, 12, 2, 3, '#ffffff');
    }
  });
}

// ---- 高精 24×24 道具徽章（逻辑尺寸 16×16，4 套风格专属底托）----
function drawPowerup(styleId, kind) {
  const out = styleId === 'tactics' ? '#182034' : (styleId === 'mecha' ? '#111622' : '#22172e');
  const plateBg = styleId === 'steampunk' ? '#2c1e34'
    : (styleId === 'mecha' ? '#142034' : (styleId === 'tactics' ? '#1e2c48' : '#241e2e'));
  const plateRim = styleId === 'steampunk' ? '#e8bc60'
    : (styleId === 'mecha' ? '#48d4ff' : (styleId === 'tactics' ? '#ffffff' : '#c8b896'));

  return makeGridCanvas(16, 16, 24, 24, (g, R) => {
    R(2, 2, 20, 20, out); R(3, 3, 18, 18, plateRim); R(4, 4, 16, 16, plateBg);
    R(3, 3, 18, 1, '#ffffff');
    if (kind === 'star') {
      R(11, 5, 2, 14, '#ffd438'); R(6, 10, 12, 3, '#ffd438'); R(8, 8, 8, 8, '#ffe668');
      R(7, 15, 4, 3, '#e89618'); R(13, 15, 4, 3, '#e89618'); R(10, 8, 3, 3, '#fff9cc');
    } else if (kind === 'helmet') {
      R(7, 6, 10, 9, '#d8e4f2'); R(8, 15, 8, 3, '#9cb0c8'); R(10, 18, 4, 1, '#788ca4');
      R(7, 6, 10, 2, '#ffffff'); R(11, 7, 2, 10, styleId === 'mecha' ? '#44e0ff' : '#3a68a8');
    } else if (kind === 'grenade') {
      R(8, 8, 8, 10, '#4c6244'); R(9, 9, 6, 8, '#6a8a58'); R(10, 6, 4, 2, '#d8b458');
      R(14, 5, 3, 2, '#ff7832'); R(16, 4, 2, 2, '#fff088');
    } else if (kind === 'life') {
      R(6, 9, 3, 9, '#8c6420'); R(15, 9, 3, 9, '#8c6420'); R(9, 10, 6, 7, '#f0c038');
      R(11, 6, 2, 6, '#ffe680'); R(10, 12, 4, 3, '#fff4b8');
    } else if (kind === 'shovel') {
      R(10, 5, 4, 2, '#e0a858'); R(11, 7, 2, 6, '#c48640');
      R(8, 13, 8, 5, '#c8d6e6'); R(9, 18, 6, 2, '#92a4b8'); R(9, 13, 2, 5, '#ffffff');
    } else if (kind === 'clock') {
      R(7, 6, 10, 12, '#e8c458'); R(8, 7, 8, 10, '#fff6dc');
      R(11, 8, 2, 5, '#241a30'); R(12, 12, 3, 1, '#d83c2c');
      R(10, 4, 4, 2, '#ffd872');
    } else if (kind === 'mushroom') {
      R(6, 6, 12, 7, '#e23a32'); R(8, 5, 8, 2, '#ff6a58');
      R(8, 7, 2, 2, '#fff8e8'); R(14, 8, 2, 2, '#fff8e8'); R(11, 10, 2, 2, '#fff8e8');
      R(9, 13, 6, 6, '#f6e4c4'); R(10, 14, 2, 4, '#ffffff');
    }
  });
}

// ---- 弹药与高精爆炸帧 ----
function drawBullet(styleId) {
  const out = styleId === 'tactics' ? '#182034' : (styleId === 'mecha' ? '#111622' : '#22172e');
  const outer = styleId === 'mecha' ? '#24a8e8' : '#f29a28';
  const mid = styleId === 'mecha' ? '#68f4ff' : '#fff098';
  // 子弹四向共用同一精灵，保持全向对称曳光球造型
  return makeGridCanvas(6, 6, 12, 12, (g, R) => {
    R(2, 2, 8, 8, out);
    R(3, 3, 6, 6, outer);
    R(4, 4, 4, 4, mid);
    R(5, 5, 2, 2, '#ffffff');
  });
}

function drawMissile(styleId) {
  const out = styleId === 'tactics' ? '#182034' : (styleId === 'mecha' ? '#111622' : '#22172e');
  const flame = styleId === 'mecha' ? '#48d8ff' : '#ff8e28';
  const core = styleId === 'mecha' ? '#d8fcff' : '#fff8c8';
  return makeGridCanvas(12, 12, 24, 24, (g, R) => {
    R(9, 3, 6, 14, out); R(10, 4, 4, 12, '#d4dee8'); R(10, 4, 2, 12, '#ffffff');
    R(10, 2, 4, 4, styleId === 'mecha' ? '#38d8ff' : '#e64234');
    R(7, 13, 3, 4, '#8898ac'); R(14, 13, 3, 4, '#8898ac');
    R(10, 17, 4, 4, flame); R(11, 17, 2, 3, core);
  });
}

function drawExplosionSmall(styleId, i) {
  const c0 = styleId === 'mecha' ? '#2498e8' : '#dc5429';
  const c1 = styleId === 'mecha' ? '#68e8ff' : '#f5aa3a';
  const c2 = styleId === 'mecha' ? '#ecfcff' : '#fff4b2';
  return makeGridCanvas(12, 12, 24, 24, (g, R) => {
    const rr = [5, 8, 6][i];
    const cols = [c0, c1, c2];
    for (let c = 0; c < 3; c++) {
      const r2 = Math.max(2, rr - c * 2);
      R(12 - r2, 12 - r2 + 1, r2 * 2, r2 * 2 - 2, cols[c]);
      R(12 - r2 + 1, 12 - r2, r2 * 2 - 2, r2 * 2, cols[c]);
    }
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + i * 0.6;
      const d = rr + 2;
      R(12 + Math.cos(a) * d - 1, 12 + Math.sin(a) * d - 1, 2, 2, c2);
    }
  });
}

function drawExplosionBig(styleId, i) {
  const c0 = styleId === 'mecha' ? '#2488d8' : '#d84a24';
  const c1 = styleId === 'mecha' ? '#60e4ff' : '#f8a632';
  const c2 = styleId === 'mecha' ? '#e8fcff' : '#fff8c0';
  return makeGridCanvas(32, 32, 32, 32, (g, R) => {
    const radii = [6, 10, 13, 8];
    const rr = radii[i];
    const cols = i === 3 ? ['#4c4456', '#7d5444', c1] : [c0, c1, c2];
    for (let c = 0; c < 3; c++) {
      const r2 = Math.max(2, rr - c * 2);
      R(16 - r2, 16 - r2 + 1, r2 * 2, r2 * 2 - 2, cols[c]);
      R(16 - r2 + 1, 16 - r2, r2 * 2 - 2, r2 * 2, cols[c]);
    }
    if (i < 3) {
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4 + i * 0.4;
        const d = rr + 2;
        R(16 + Math.cos(a) * d - 1, 16 + Math.sin(a) * d - 1, 2, 2, c2);
      }
    } else {
      R(8, 9, 5, 5, 'rgba(72, 60, 82, 0.6)');
      R(19, 11, 4, 4, 'rgba(72, 60, 82, 0.55)');
      R(12, 20, 5, 4, 'rgba(72, 60, 82, 0.5)');
    }
  });
}

// ---- 特效帧与 HUD 小图标 ----
function drawSpawnFrame(i) {
  return makeCanvas(16, 16, (g) => {
    const colors = ['#ffffff', '#48c8f0', '#f0a048', '#f0f048'];
    const s = (7 - i) / 7;
    g.save();
    g.translate(8, 8);
    g.rotate((i * Math.PI) / 8);
    g.scale(s, s);
    g.fillStyle = colors[i % 4];
    g.beginPath();
    g.moveTo(0, -7); g.lineTo(1.6, -1.6); g.lineTo(7, 0); g.lineTo(1.6, 1.6);
    g.lineTo(0, 7); g.lineTo(-1.6, 1.6); g.lineTo(-7, 0); g.lineTo(-1.6, -1.6);
    g.closePath();
    g.fill();
    g.restore();
  }, true);
}

function drawShieldFrame(f) {
  return makeCanvas(16, 16, (g) => {
    g.save();
    g.strokeStyle = f ? '#f0f8ff' : '#68d8f0';
    g.globalAlpha = 0.92;
    g.lineWidth = 1;
    g.lineCap = 'round';
    g.setLineDash([2.6, 2.2]);
    g.lineDashOffset = f * 2.4;
    circle(g, 8, 8, 7.1);
    g.stroke();
    g.restore();
  }, true);
}

function drawTankIcon(color, dark = '#22172e') {
  return makeGridCanvas(8, 8, 16, 16, (g, R) => {
    R(1, 3, 3, 11, dark); R(12, 3, 3, 11, dark);
    R(4, 3, 8, 11, color);
    R(6, 0, 4, 7, dark); R(7, 1, 2, 5, color);
    R(5, 6, 6, 5, dark); R(6, 7, 4, 3, color);
  });
}

function drawFlag(styleId) {
  const flagC = styleId === 'mecha' ? '#38d8ff' : (styleId === 'tactics' ? '#ffd838' : '#46d058');
  return makeGridCanvas(8, 8, 16, 16, (g, R) => {
    R(2, 1, 2, 14, '#e0e6f0');
    R(4, 2, 10, 7, '#22172e');
    R(4, 3, 9, 5, flagC);
    R(5, 3, 6, 2, '#ffffff');
  });
}

// ---- 按 styleId 缓存整套资源包，切换风格 0 卡顿 ----
const ASSETS_CACHE = new Map();

export function buildAssets(styleId = DEFAULT_ART_STYLE) {
  const sid = isValidArtStyle(styleId) ? styleId : DEFAULT_ART_STYLE;
  if (ASSETS_CACHE.has(sid)) return ASSETS_CACHE.get(sid);

  const palSet = TANK_PALS[sid];
  const A = { styleId: sid };

  // 坦克：各配色 × 4 方向 × 2 履带帧
  A.tanks = {};
  for (const name of Object.keys(palSet)) {
    if (name === 'out') continue;
    const up0 = drawTankSprite(sid, name, 0, false);
    const up1 = drawTankSprite(sid, name, 1, false);
    A.tanks[name] = [
      [up0, up1],
      [rotate90(up0, 1), rotate90(up1, 1)],
      [rotate90(up0, 2), rotate90(up1, 2)],
      [rotate90(up0, 3), rotate90(up1, 3)],
    ];
  }

  // 蘑菇巨型形态：粗重导弹炮管 + 炮塔星徽（仅玩家/盟友配色）
  A.tanksBig = {};
  for (const name of Object.keys(palSet)) {
    if (!/^(player|ally)/.test(name)) continue;
    const up0 = drawTankSprite(sid, name, 0, true);
    const up1 = drawTankSprite(sid, name, 1, true);
    A.tanksBig[name] = [
      [up0, up1],
      [rotate90(up0, 1), rotate90(up1, 1)],
      [rotate90(up0, 2), rotate90(up1, 2)],
      [rotate90(up0, 3), rotate90(up1, 3)],
    ];
  }

  // 地形与基地
  A.brick = drawTile(sid, 'brick');
  A.steel = drawTile(sid, 'steel');
  A.grass = [drawTile(sid, 'grass', 0), drawTile(sid, 'grass', 1)];
  A.water = [drawTile(sid, 'water', 0), drawTile(sid, 'water', 1)];
  A.ice = drawTile(sid, 'ice');
  A.base = drawBase(sid, false);
  A.baseDead = drawBase(sid, true);

  // 7 大道具徽章
  A.powerups = {
    star: drawPowerup(sid, 'star'),
    helmet: drawPowerup(sid, 'helmet'),
    grenade: drawPowerup(sid, 'grenade'),
    life: drawPowerup(sid, 'life'),
    shovel: drawPowerup(sid, 'shovel'),
    clock: drawPowerup(sid, 'clock'),
    mushroom: drawPowerup(sid, 'mushroom'),
  };

  // 特效与弹药
  A.spawn = [0, 1, 2, 3].map(drawSpawnFrame);
  A.shield = [drawShieldFrame(0), drawShieldFrame(1)];
  A.explSmall = [0, 1, 2].map((i) => drawExplosionSmall(sid, i));
  A.explBig = [0, 1, 2, 3].map((i) => drawExplosionBig(sid, i));

  A.bullet = drawBullet(sid);
  const missileUp = drawMissile(sid);
  A.missile = [0, 1, 2, 3].map((d) => rotate90(missileUp, d));

  // HUD 小图标
  A.enemyIcon = drawTankIcon(palSet.armor4.b, palSet.out);
  A.lifeIcon = drawTankIcon(palSet.player0.b, palSet.out);
  A.flagIcon = drawFlag(sid);

  ASSETS_CACHE.set(sid, A);
  return A;
}
