// 输入管理器：键盘映射、按住状态、按下沿检测
// P1：光标键移动，空格/J 射击，Enter 确认，P 暂停
// P2：WASD 移动，F 射击（本地双人）
// M 静音为全局快捷键，在 main.js 单独处理

// P1 键位表（含菜单/暂停等全局动作）
export const KEYMAP_P1 = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Space: 'fire', KeyJ: 'fire',
  Enter: 'start', NumpadEnter: 'start',
  KeyP: 'pause',
};

// P2 键位表（仅移动与射击，菜单统一由 P1 操作）
export const KEYMAP_P2 = {
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  KeyF: 'fire',
};

const DIR_INDEX = { up: 0, right: 1, down: 2, left: 3 };
const DIR_KEYS = ['up', 'right', 'down', 'left'];

function pushDir(stack, action) {
  if (!(action in DIR_INDEX)) return;
  const i = stack.indexOf(action);
  if (i >= 0) stack.splice(i, 1);
  stack.push(action);
}

function removeDir(stack, action) {
  if (!(action in DIR_INDEX)) return;
  const i = stack.indexOf(action);
  if (i >= 0) stack.splice(i, 1);
}

function resolveDir(state, dirStack) {
  for (let i = dirStack.length - 1; i >= 0; i--) {
    const action = dirStack[i];
    if (state[action]) return DIR_INDEX[action];
  }
  for (const action of DIR_KEYS) {
    if (state[action]) return DIR_INDEX[action];
  }
  return -1;
}

// 统一清理所有输入源的按下沿，防止暂停/转场漏清 P2 等次级输入导致恢复首帧走火
export function flushInputs(game) {
  if (!game) return;
  const seen = new Set();
  if (game.input) {
    game.input.postUpdate();
    seen.add(game.input);
  }
  if (Array.isArray(game.inputs)) {
    for (const inp of game.inputs) {
      if (inp && !seen.has(inp)) {
        inp.postUpdate();
        seen.add(inp);
      }
    }
  }
}

export class Input {
  constructor(keymap = KEYMAP_P1) {
    this.keymap = keymap;
    this.state = {};      // 当前按住
    this.pressedSet = {}; // 本帧按下沿
    this.dirStack = [];   // 方向按键栈：最近按下的方向最优先，松开自动回退上一个未松开方向
    window.addEventListener('keydown', (e) => {
      const a = this.keymap[e.code];
      if (!a) return;
      e.preventDefault();
      if (!this.state[a]) {
        this.pressedSet[a] = true;
        pushDir(this.dirStack, a);
      }
      this.state[a] = true;
    });
    window.addEventListener('keyup', (e) => {
      const a = this.keymap[e.code];
      if (!a) return;
      e.preventDefault();
      this.state[a] = false;
      removeDir(this.dirStack, a);
    });
    // 失焦时清空按住状态、按下沿与方向栈，防止按键卡住
    window.addEventListener('blur', () => {
      this.state = {};
      this.pressedSet = {};
      this.dirStack.length = 0;
    });
  }

  down(action) { return !!this.state[action]; }
  pressed(action) { return !!this.pressedSet[action]; }

  // 当前按下的方向（0-3），无则 -1；斜向时取最近按下的方向
  dirHeld() {
    return resolveDir(this.state, this.dirStack);
  }

  // 每帧逻辑结束后调用，清除按下沿
  postUpdate() { this.pressedSet = {}; }
}

// 可编程输入：接口与 Input 一致，供测试与非键盘控制使用
export class NetInput {
  constructor() {
    this.state = {};
    this.pressedSet = {};
    this.dirStack = [];
  }

  down(action) { return !!this.state[action]; }
  pressed(action) { return !!this.pressedSet[action]; }

  dirHeld() {
    return resolveDir(this.state, this.dirStack);
  }

  // 应用远端发来的一帧输入：held 为按住状态表，edges 为本帧按下沿表
  applyRemote(held, edges) {
    const nextHeld = held || {};
    const nextEdges = edges || {};
    for (const d of DIR_KEYS) {
      if (!nextHeld[d]) removeDir(this.dirStack, d);
    }
    for (const d of DIR_KEYS) {
      if (nextHeld[d] && (nextEdges[d] || !this.dirStack.includes(d))) {
        pushDir(this.dirStack, d);
      }
    }
    this.state = { ...nextHeld };
    this.pressedSet = { ...nextEdges };
  }

  // 采集一帧输入快照
  static snapshotOf(input) {
    return {
      held: { ...input.state },
      edges: { ...input.pressedSet },
    };
  }

  postUpdate() { this.pressedSet = {}; }
}
