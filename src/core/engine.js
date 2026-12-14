// 引擎核心：固定时间步长主循环 + 场景栈 + 全局上下文
import { LOGICAL_W, LOGICAL_H, SCALE } from './const.js';

export class Engine {
  constructor(canvas) {
    // 直接在主显示画布上分层绘制：场景层通过 setTransform(SCALE) 映射 256×224，文字层 1:1 高清直出
    this.canvas = canvas;
    canvas.width = LOGICAL_W * SCALE;
    canvas.height = LOGICAL_H * SCALE;
    this.ctx = canvas.getContext('2d');
    // 默认关闭图像平滑，避免像素精灵绘制时高频翻转状态
    this.ctx.imageSmoothingEnabled = false;
    this.bctx = this.ctx;

    this.scene = null;          // 当前场景
    this.nextScene = null;      // 待切换场景
    this.acc = 0;
    this.last = 0;
    this.frame = 0;             // 全局帧计数（动画用）
    this.hitstop = 0;           // 顿帧剩余
    this.paused = false;
    this._rafScheduled = false;

    this.STEP = 1000 / 60;
    this._loop = this._loop.bind(this);
  }

  // 全局共享上下文（场景与实体通过它协作）
  attach(game) { this.game = game; }

  changeScene(scene) { this.nextScene = scene; }

  // 顿帧：命中强敌时冻结若干帧逻辑，增强打击感
  addHitstop(frames) { this.hitstop = Math.max(this.hitstop, frames); }

  start() {
    this._scheduleRaf();
    // 浏览器隐藏页面时 requestAnimationFrame 会被大幅降频。
    // 用固定间隔继续处理联机阶段消息和快照；权威世界始终由服务器推进。
    if (document.addEventListener) {
      const syncBackground = () => {
        if (document.hidden) {
          clearInterval(this._backgroundTimer);
          this._backgroundTimer = setInterval(() => this._loop(performance.now()), 16.7);
        } else {
          clearInterval(this._backgroundTimer);
        }
      };
      document.addEventListener('visibilitychange', syncBackground);
      if (document.hidden) syncBackground();
    }
  }

  // 前台 rAF 与后台定时器共用同一个调度闸门，防止切回页面后积累多个 rAF 主循环。
  _scheduleRaf() {
    if (this._rafScheduled) return;
    this._rafScheduled = true;
    requestAnimationFrame((now) => {
      this._rafScheduled = false;
      this._loop(now);
    });
  }

  _loop(now) {
    this._scheduleRaf();
    if (!this.last) this.last = now;
    let dt = now - this.last;
    this.last = now;
    if (dt < 0) dt = 0; // 防御混用定时器时间戳产生的负 dt
    // 59.94Hz/微抖动对齐到固定步长，避免周期性 0-tick / 2-tick 微顿挫
    if (Math.abs(dt - this.STEP) <= 0.5) dt = this.STEP;
    if (dt > 250) dt = 250; // 切后台回来不追帧
    this.acc += dt;

    // 每帧最多追 4 个逻辑帧：机器跟不上时丢弃积压，
    // 防止「越慢越追、越追越慢」的死亡螺旋
    let steps = 0;
    while (this.acc >= this.STEP && steps < 4) {
      this.acc -= this.STEP;
      this._tick();
      steps++;
    }
    if (steps === 4 && this.acc >= this.STEP) this.acc = 0;

    // 没有新的逻辑帧就不重绘（高刷新率屏幕下省一半渲染开销）
    if (steps > 0 || !this._didRender) {
      this._render();
      this._didRender = true;
    }
  }

  _tick() {
    if (this.nextScene) {
      if (this.scene && this.scene.exit) this.scene.exit();
      this.hitstop = 0; // 切换场景时重置顿帧残留
      this.scene = this.nextScene;
      this.nextScene = null;
      if (this.scene.enter) this.scene.enter();
    }
    this.frame++;
    if (this.hitstop > 0) {
      this.hitstop--;
      // 顿帧期间仍给场景一次可选通知。
      if (this.scene && this.scene.onHitstop) this.scene.onHitstop();
      return;
    } // 顿帧期间逻辑暂停
    if (this.scene && this.scene.update) this.scene.update();
  }

  _render() {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    // 场景逻辑坐标层（256×224 放大 SCALE 倍，直接绘制到显示层省去全图二次拷贝）
    this.bctx.save();
    this.bctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    if (this.scene && this.scene.render) this.scene.render(this.bctx);
    this.bctx.restore();
    // 高清文字层（HUD/菜单中文用系统字体，避免缩放模糊）
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.scene && this.scene.renderText) this.scene.renderText(this.ctx);
  }
}
