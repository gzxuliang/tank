// 联网对战大厅：底层活体 HD-2D 战地 + 4 套 UI 风格覆盖层（创建/加入房间、4 格金属卡槽、鼠键双控）
// 配对成功后：创建者使用 P1、加入者使用 P2；完整游戏逻辑统一在服务器运行
import { LOGICAL_W } from '../core/const.js';
import { getAtmosphere } from '../core/atmosphere.js';
import { getUiThemeTokens } from '../core/ui-theme.js';
import { escHtml } from '../core/ui-overlay.js';
import {
  renderLiveSceneBg, drawHd2dPanel, drawHd2dDivider, drawHd2dMenuRow,
} from '../core/hd2d-ui.js';
import { drawText } from '../core/text.js';
import { flushInputs } from '../core/input.js';
import { TitleScene } from './title.js';
import { NetClient, defaultServerUrl } from '../net/client.js';
import { NetGameController } from '../net/session.js';

export class LobbyScene {
  constructor(game) {
    this.game = game;
    this.t = 0;
    this.phase = 'menu';   // menu | wait | join-input | joining
    this.menuIndex = 0;
    this.code = '';        // 输入中的房间码
    this.roomCode = '';    // 创建成功的房间码
    this.error = '';
    this.client = null;
    this.created = null;
    this._digitHandler = null;
    this._clientUnsubs = [];
  }

  get items() { return ['创建房间', '加入房间', '返回标题']; }

  exit() {
    this._unhookDigits();
    this._clearClientListeners();
    if (this.client) {
      this.client.close();
      this.client = null;
    }
    this.game.uiOverlay?.hide();
  }

  _clearClientListeners() {
    for (const unsub of this._clientUnsubs) unsub();
    this._clientUnsubs = [];
  }

  _hookDigits() {
    this._unhookDigits();
    this._digitHandler = (e) => {
      if (this.phase !== 'join-input') return;
      if (/^Digit[0-9]$/.test(e.code) || /^Numpad[0-9]$/.test(e.code)) {
        if (this.code.length < 4) this.code += e.code.slice(-1);
      } else if (e.code === 'Backspace') {
        this.code = this.code.slice(0, -1);
      }
    };
    window.addEventListener('keydown', this._digitHandler);
  }

  _unhookDigits() {
    if (this._digitHandler) window.removeEventListener?.('keydown', this._digitHandler);
    this._digitHandler = null;
  }

  _connect(asHost) {
    this.error = '';
    this._clearClientListeners();
    if (this.client) {
      this.client.close();
      this.client = null;
    }
    const client = new NetClient(defaultServerUrl());
    this.client = client;
    this._clientUnsubs.push(
      client.on('created', (m) => {
        this.roomCode = m.code;
        this.created = m;
        this.phase = 'wait';
      }),
      client.on('peer-joined', (m) => this._startGame(m)),
      client.on('joined', (m) => this._startGame(m)),
      client.on('error', (m) => {
        this.error = m.msg || '加入失败';
        this.phase = 'menu';
        this._clearClientListeners();
        client.close();
        if (this.client === client) this.client = null;
      }),
      client.on('socket-error', () => {
        this.error = '无法连接服务器';
        this.phase = 'menu';
        this._clearClientListeners();
        client.close();
        if (this.client === client) this.client = null;
      }),
    );
    const offOpen = client.on('open', () => {
      offOpen();
      if (asHost) client.createRoom();
      else client.joinRoom(this.code);
    });
    this._clientUnsubs.push(offOpen);
    client.connect();
  }

  _startGame(welcome) {
    // 移交连接控制权前先退订全部大厅监听器并置空 this.client，防止 exit() 误关闭或重连时残留回调
    this._clearClientListeners();
    const client = this.client;
    this.client = null;
    const controller = new NetGameController(this.game, client, welcome || this.created);
    controller.activate();
  }

  _activateMenu(idx) {
    this.game.audio.pause();
    if (idx === 0) {
      this.phase = 'joining';
      this._connect(true);
    } else if (idx === 1) {
      this.phase = 'join-input';
      this.code = '';
      this._hookDigits();
    } else {
      this.game.engine.changeScene(new TitleScene(this.game));
    }
  }

  _submitJoin() {
    if (this.code.length !== 4) return;
    this.game.audio.pause();
    this.phase = 'joining';
    this._unhookDigits();
    this._connect(false);
  }

  _cancelToMenu() {
    this._clearClientListeners();
    if (this.client) { this.client.close(); this.client = null; }
    this._unhookDigits();
    this.phase = 'menu';
  }

  update() {
    const input = this.game.input;
    this.t++;

    if (this.phase === 'menu') {
      if (input.pressed('up')) {
        this.menuIndex = (this.menuIndex + this.items.length - 1) % this.items.length;
        this.game.audio.hitWall();
      }
      if (input.pressed('down')) {
        this.menuIndex = (this.menuIndex + 1) % this.items.length;
        this.game.audio.hitWall();
      }
      if (input.pressed('start') || input.pressed('fire')) {
        this._activateMenu(this.menuIndex);
      }
    } else if (this.phase === 'join-input') {
      if (input.pressed('start') && this.code.length === 4) {
        this._submitJoin();
      }
      if (input.pressed('pause')) {
        this._cancelToMenu();
      }
    } else if (this.phase === 'wait' || this.phase === 'joining') {
      if (input.pressed('pause')) {
        this._cancelToMenu();
      }
    }
    flushInputs(this.game);
  }

  _buildOverlayHtml(T) {
    const act = (i) => (this.menuIndex === i ? ' active' : '');
    const serverUrl = escHtml(defaultServerUrl());
    const errHtml = this.error ? `<div class="ui-toast-notice">${escHtml(this.error)}</div>` : '';
    const topbar = T.id === 'nintendo' ? `
      <div class="n-topbar">
        <div style="display:flex;align-items:center;gap:8px">
          <span class="n-chip" style="background:#2684ff;color:#fff">⚡ 联网对战大厅</span>
          <span class="n-chip">${escHtml(this.game.username || '玩家')}</span>
        </div>
        <span class="n-chip" style="font-size:11px">${serverUrl}</span>
      </div>
    ` : '';

    let body = '';
    if (this.phase === 'menu') {
      body = `
        <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:10px;border-bottom:1.5px solid ${T.rowBorder}">
          <div>
            <div style="font-size:22px;font-weight:900">联网协同大厅</div>
            <div style="font-size:12px;color:${T.muted}">创建者担任 P1 房主，好友凭 4 位房间码加入为 P2</div>
          </div>
          <button type="button" class="${T.btn}${act(2)}" data-menu="2" style="padding:7px 14px;font-size:13px">← 返回</button>
        </div>
        ${errHtml}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
          <button type="button" class="${T.cta}${act(0)}" data-menu="0" style="padding:14px 16px;justify-content:center">创建房间（P1 房主）</button>
          <button type="button" class="${T.altBtn}${act(1)}" data-menu="1" style="padding:14px 16px;justify-content:center">输入房间码加入（P2）</button>
        </div>
        <div style="padding:10px 14px;background:${T.subBg};border-radius:6px;font-size:12px;color:${T.muted};display:flex;justify-content:space-between">
          <span>服务器：${serverUrl}</span>
          <span>方向键 / 鼠标选择</span>
        </div>
      `;
    } else if (this.phase === 'join-input') {
      const slots = [0, 1, 2, 3].map((i) => {
        const ch = escHtml(this.code[i] || '_');
        const focusCls = i === this.code.length ? ' focus' : '';
        return `<div class="${T.slot}${focusCls}">${ch}</div>`;
      }).join('');
      const keypad = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((d) =>
        `<button type="button" class="${T.btn}" data-digit="${d}" style="padding:6px 0;justify-content:center;font-family:Consolas,monospace">${d}</button>`
      ).join('');
      body = `
        <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:10px;border-bottom:1.5px solid ${T.rowBorder}">
          <span style="font-size:21px;font-weight:900">输入 4 位房间码</span>
          <button type="button" class="${T.btn}" data-act="cancel" style="padding:7px 14px;font-size:13px">← 返回</button>
        </div>
        <div style="display:flex;justify-content:center;gap:14px">${slots}</div>
        <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:6px">
          ${keypad}
          <button type="button" class="${T.btn}" data-act="back" style="grid-column:span 2;padding:6px 0;justify-content:center">退格</button>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px">
          <span style="font-size:12px;color:${T.muted}">可直接键盘输入数字，或点击上方数字键</span>
          <button type="button" class="${T.cta}" data-act="join" ${this.code.length === 4 ? '' : 'disabled style="opacity:.5;cursor:not-allowed"'}>确认加入 ▸</button>
        </div>
      `;
    } else if (this.phase === 'wait') {
      const slots = [0, 1, 2, 3].map((i) => `<div class="${T.slot} focus">${escHtml(this.roomCode[i] || '-')}</div>`).join('');
      body = `
        <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:10px;border-bottom:1.5px solid ${T.rowBorder}">
          <span style="font-size:21px;font-weight:900">房间已创建</span>
          <button type="button" class="${T.btn}" data-act="cancel" style="padding:7px 14px;font-size:13px">取消等待</button>
        </div>
        <div style="font-size:13px;color:${T.muted};text-align:center">将下方 4 位房间码发给战友，接入后自动进入战场</div>
        <div style="display:flex;justify-content:center;gap:14px">${slots}</div>
        <div style="padding:10px 16px;background:${T.subBg};border-radius:6px;display:flex;justify-content:space-between;font-size:12.5px;font-weight:800">
          <span>● P1 ${escHtml(this.game.username || '房主')}（已就绪）</span>
          <span style="color:${T.accent}">◌ 等待 P2 加入…</span>
        </div>
      `;
    } else {
      body = `
        <div style="text-align:center;padding:24px 0;display:flex;flex-direction:column;gap:16px;align-items:center">
          <div style="font-size:22px;font-weight:900">正在连接联机服务器…</div>
          <div style="font-size:12.5px;color:${T.muted}">${serverUrl}</div>
          <button type="button" class="${T.btn}" data-act="cancel">取消并返回</button>
        </div>
      `;
    }

    return `
      ${topbar}
      <div class="ui-center">
        <div class="${T.card}" style="width:610px;padding:24px 28px;display:flex;flex-direction:column;gap:16px">
          ${body}
        </div>
      </div>
    `;
  }

  _syncOverlay() {
    const ov = this.game.uiOverlay;
    if (!ov?.enabled) return;
    const T = getUiThemeTokens(this.game.uiTheme);
    const key = `lobby|${this.phase}|${this.menuIndex}|${this.code}|${this.roomCode}|${this.error}|${this.game.username}`;
    ov.show(T.id, key, () => this._buildOverlayHtml(T), (root) => {
      root.querySelectorAll('[data-menu]').forEach((el) => {
        el.addEventListener('click', () => {
          const idx = parseInt(el.dataset.menu, 10);
          this.menuIndex = idx;
          this._activateMenu(idx);
        });
      });
      root.querySelectorAll('[data-digit]').forEach((el) => {
        el.addEventListener('click', () => {
          if (this.phase === 'join-input' && this.code.length < 4) this.code += el.dataset.digit;
        });
      });
      root.querySelector('[data-act="back"]')?.addEventListener('click', () => {
        if (this.phase === 'join-input') this.code = this.code.slice(0, -1);
      });
      root.querySelector('[data-act="join"]')?.addEventListener('click', () => this._submitJoin());
      root.querySelector('[data-act="cancel"]')?.addEventListener('click', () => this._cancelToMenu());
    });
  }

  render(ctx) {
    const frame = this.game.engine?.frame ?? this.t;
    renderLiveSceneBg(ctx, this.game, frame);
    this._syncOverlay();

    if (!this.game.uiOverlay?.isActive) {
      const atm = getAtmosphere(this.game.atmosphere);
      drawHd2dDivider(ctx, 56, 48, 144, atm);
      drawHd2dPanel(ctx, 26, 60, 204, 112, atm);
      if (this.phase === 'menu') {
        drawHd2dMenuRow(ctx, 34, 78 + this.menuIndex * 22, 188, 18, atm, true, frame);
      }
    }
  }

  renderText(dctx) {
    if (this.game.uiOverlay?.isActive) return;
    const cx = LOGICAL_W / 2;
    const atm = getAtmosphere(this.game.atmosphere);
    const accent = atm.accent || '#f8c820';

    drawText(dctx, '联 网 对 战', cx, 24, {
      size: 16, align: 'center', color: accent, glow: '#c04010',
    });
    if (this.phase === 'menu') {
      for (let i = 0; i < this.items.length; i++) {
        const sel = i === this.menuIndex;
        drawText(dctx, this.items[i], cx, 82 + i * 22, {
          size: 10, align: 'center', color: sel ? accent : '#cbc5d8',
        });
      }
    } else if (this.phase === 'join-input') {
      drawText(dctx, this.code.padEnd(4, '_').split('').join(' '), cx, 110, {
        size: 15, align: 'center', color: '#8ee0ff',
      });
    } else if (this.phase === 'wait') {
      drawText(dctx, this.roomCode.split('').join(' '), cx, 110, {
        size: 15, align: 'center', color: accent,
      });
    }
  }
}
