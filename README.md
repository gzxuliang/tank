# 坦克大战 Battle City

红白机（FC）经典《坦克大战》的网页复刻版。原生 JavaScript + Canvas 实现，所有像素美术由代码程序化绘制，所有音效由 WebAudio 实时合成。支持**单人**、**本地双人**与**联网双人**合作闯关。

## 启动方式

Windows 下直接运行（自动探测可用端口、启动服务器并打开浏览器；默认从 `8000` 起自动顺延避开端口冲突，也可用 `-Port 8100` 指定起始端口）：

```powershell
powershell -ExecutionPolicy Bypass -File start-game.ps1
```

或在项目目录下运行：

```bash
npm install
npm start
```

然后浏览器打开终端打印的地址（默认 <http://localhost:8000>；未显式传入 `PORT` 环境变量且端口被占用时会自动顺延至首个空闲端口）。

> 服务器只有一个 `ws` 依赖，同时托管静态页面并运行权威对局。
> 局域网对战：好友浏览器直接打开 `http://<你的IP>:8000`。

## 公网部署

联机走同一台 Node 服务器（静态页面 + WebSocket + 权威对局同端口）。服务器已做公网加固：心跳清理死连接、空闲房间超时回收、每 IP 连接数限制、64KB 消息上限。

### 方式一：云 VPS（推荐）

**环境要求**：Node.js 18+（建议 20 LTS）、512MB 内存即可；唯一依赖是 `ws`。

```bash
git clone <本仓库> && cd tank
npm install
npm start          # 或 PORT=80 npm start
```

防火墙/安全组放行对应端口后，好友浏览器打开 `http://<服务器IP>:<端口>` 即可。常驻运行可用 pm2（`pm2 start server/server.js --name tank`）或 systemd。

**Docker（推荐，Windows 本机打包上传）**：项目自带 `Dockerfile`（node:20-alpine + 生产依赖）。在 Windows 开发机上一键部署：

```powershell
powershell -ExecutionPolicy Bypass -File deploy.ps1
```

脚本默认交互式：先列出之前缓存过的服务器（缓存存于 `%APPDATA%\TankDeploy\servers.json`，部署成功后自动写入，不提交仓库），可选择复用或录入新服务器；也可用参数跳过交互：

```powershell
powershell -ExecutionPolicy Bypass -File deploy.ps1 -Server root@1.2.3.4 -Port 9000
```

容器对外端口需在云服务器安全组放行对应 TCP 端口后外网可访问。

> 服务器上手动构建同样可行：`git clone <本仓库> && docker build -t tank . && docker run -d --name tank -p 8000:8000 --restart unless-stopped tank`，但要求服务器能访问 npm/Docker Hub。如果服务器 Docker 的 BuildKit 与旧版 runc 存在兼容性问题，可在远端构建时加 `DOCKER_BUILDKIT=0`。
>
> **排行榜数据保留**：全服排行榜保存在容器内 `/app/server/data/leaderboard.json`。若使用 `deploy.ps1` 重建容器，建议重建前执行 `docker cp tank:/app/server/data/leaderboard.json /tmp/tank-leaderboard-backup.json` 备份，启动新容器后再 `docker cp` 恢复并 `docker restart tank`；或手动运行容器时挂载宿主机卷 `-v /data/tank:/app/server/data`。

可用环境变量：`PORT`（端口，默认 8000；显式指定时严格绑定不自动顺延）、`MAX_CONN_PER_IP`（每 IP 连接上限，默认 20）、`ROOM_IDLE_MINUTES`（空闲房间存活分钟数，默认 30）、`LEADERBOARD_FILE`（排行榜 JSON 文件路径）、`TLS_CERT`/`TLS_KEY`（HTTPS/WSS 证书）。Docker 下用 `-e PORT=8000` 形式传入。

### 方式二：自定义域名 + HTTPS（推荐：Cloudflare Workers 网关 + 源站 Nginx）

因为联机需要 60Hz 持续运行的权威 Node 进程与全服排行榜持久化，推荐采用「**Cloudflare Workers Custom Domain 透明网关 → 源站 HTTPS Nginx → 源站 Docker 容器**」架构：

- Cloudflare 自动托管自定义域名 DNS 与免费边缘 HTTPS 证书，同时原生透传 WebSocket（`wss://`）；
- 静态页面、`/api/leaderboard` 与 `/ws` 联机全部回源到同一 `tank` 容器，后续只需更新容器代码即可自动同步，无需双边维护。

**步骤 1：源站 Nginx 增加反代路径（支持 WebSocket）**

在源站已有 HTTPS（443 端口）的 Nginx 配置中追加独立反代块，指向本机容器映射端口（例如 `<容器宿主机端口>`）：

```nginx
location ^~ /_tank-origin/ {
    proxy_pass http://127.0.0.1:<容器宿主机端口>/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $http_connection;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
}
```

执行 `nginx -t && nginx -s reload` 生效，并验证 `https://<源站域名>/_tank-origin/api/leaderboard` 返回 `200`。

**步骤 2：部署 Cloudflare Workers 自定义域名网关**

项目 `cloudflare/` 目录已提供脱敏网关源码（`worker.js`）与示例配置（`wrangler.example.jsonc`）：

```bash
cd cloudflare
cp wrangler.example.jsonc wrangler.jsonc   # wrangler.jsonc 已在 .gitignore 中，不会提交仓库
```

编辑本地 `cloudflare/wrangler.jsonc`，填入你自己的：
- `account_id`（Cloudflare 账户 ID）
- `vars.ORIGIN_BASE_URL`（例如 `https://<源站域名>/_tank-origin`）
- `routes[0].pattern`（对外访问的自定义域名，例如 `tank.game.example.com`）

登录 Wrangler 后一键发布：

```bash
npx wrangler login
npx wrangler deploy
```

> 首次绑定二级以上子域名时，Cloudflare 自动签发边缘证书通常需等待 1～3 分钟；生效后访问 `http://<自定义域名>/` 会自动 `301` 跳转至 `https://<自定义域名>/`，前端会自动通过同源 `wss://<自定义域名>/ws` 建立联机。

**其他直接配置 HTTPS 的做法**：

- 源站直连 nginx 反代（配合 certbot 签证书），反代时带上 WebSocket 升级头：
  `proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade";`
- 或直接让 Node 加载证书：`TLS_CERT=/path/fullchain.pem TLS_KEY=/path/privkey.pem npm start`

### 方式三：无公网 IP —— 内网穿透

本机跑着游戏，用 frp、cloudflared tunnel 等工具把 8000 端口暴露出去，好友访问穿透后的地址即可，无需改代码。

### 页面与服务器分离（可选）

页面可以托管在别处（如 GitHub Pages），通过 URL 参数指定 Node 权威服务器：

```
https://<页面地址>/?server=wss://<服务器地址>
```

地址合法时会记住在 localStorage（`tank_server`），之后免参数直连；大厅界面底部会显示当前连接的服务器。

## 操作

| 玩家 | 移动 | 射击 |
| --- | --- | --- |
| P1（黄） | 光标键（方向键） | 空格 / J |
| P2（绿） | W A S D | F |

通用：Enter 确认 · 鼠标点击交互 · P 暂停 · M 静音 · T 切换光影（菜单支持鼠键双控，对战由各自按键操作）

## 画面、界面风格、美术与光影氛围

采用《歧路旅人》HD-2D 像素立体视觉风格（全图 100% 锐利，零 `blur()` 移轴模糊），配备立体砖/钢块面与右下长投影、草地石板纹理、主角车灯/点光源、加色发光与体积光束。非战斗界面与暂停遮罩采用 **60fps 活体 HD-2D 战地 + 等比高清 HTML/CSS 覆盖层** 呈现，支持鼠标点击与键盘双控。

- **4 套全新界面风格**（可在「设置」自由切换，自动保存至 `tank_ui_theme`，与美术/光影自由组合共 **64 种搭配**）：
  - **羊皮纸手账**（默认）：亮暖纸艺、墨水排印与朱砂火漆印章
  - **明快立体**：Switch 重制风奶油白卡、3D 立体按压按钮与撞色点缀
  - **复古木牌**：暖橡木边框、手工木匾质感与高光按键
  - **极简电影**：全屏活体视野、克制暗色面板、瑞士排版与战术橙高亮

- **4 套高精游戏元素美术风格**（可在「设置」菜单自由切换，自动记住选择，并配实时精灵预览条）：
  - **军工精像素**（默认）：合金弹头风，铆钉裙板、铸造装甲、风化红砖与金鹰石雕堡垒
  - **蒸汽黄铜**：歧路旅人古典风，黄铜鎏金、蒸汽排气管、砂岩古砖与水晶神龛
  - **明快战棋**：高级战争风，利落 3 阶色块与高辨识轮廓、亮银十字钢与灌木球
  - **战术机甲**：现代复合反应装甲、能量发光灯带、钛合金钢与全息指挥塔
  - 全部风格均拥有 4 种敌坦专属独立车型、1~3 级强化外观与蘑菇巨型重甲形态。

- **4 套实时可切换光影氛围**（与 4 套界面风格、4 套美术风格自由组合，共 64 种搭配）：
  - **暖色夕照**（默认）：苍翠林地、温暖琥珀石板与金色斜向光束
  - **晨雾微光**：清透冷绿草地、淡灰青石板与冷蓝微光
  - **月夜篝火**：深邃幽蓝林地、萤火虫微粒与高亮度主角车灯/基地圣火
  - **炽红黄昏**：暮红晚霞战地、暖暗石板与漂浮火星微粒

可在「设置」菜单中左右切换，或随时按 **T** 键一键轮换光影氛围。

## 模式

- **单人游戏**：经典一人守基地
- **本地双人**：同键盘合作，P1 方向键、P2 WASD
- **联网对战**：一人创建房间得 4 位房间码，好友输入房间码加入；房主为 P1、加入者为 P2

双人规则（仿 FC 原版）：两人各自独立命数与升级，道具谁捡归谁；一人阵亡另一人继续战斗，全员命数耗尽或基地被毁才判负；过关结算按 P1/P2 分列击毁统计。

## 玩法（忠于 FC 原版）

- **目标**：保卫底部老鹰基地，歼灭每关 20 辆敌方坦克；基地被毁或命数耗尽则游戏结束
- **地形**：砖墙（可被子弹逐块打穿）/ 钢墙（三星后可击穿）/ 草丛（隐蔽）/ 水面（挡车不挡弹）/ 冰面（打滑）
- **敌方坦克 4 型**：普通 / 快速 / 火力 / 装甲（4 段变色）
- **闪光红坦**：击毁掉落随机道具——⭐升级 · 🛡无敌 · 💣清屏 · 🚜加命 · 🔧基地钢墙 · ⏱冻结敌坦
- **升级**：吃星三级强化——快速弹 → 同屏双弹 → 击穿钢墙（跨关保留）
- **流程**：标题 → 关卡开幕 → 战斗 → 战果结算 → 下一关，共 10 个手工设计关卡
- 最高分与关卡进度自动保存（localStorage）

## 技术要点

- 固定时间步长主循环（60Hz）+ 场景栈（标题/大厅/开幕/战斗/结算/结束）
- 26×26 格地图，砖墙 1/4 格精细破坏；分层渲染（草丛遮挡坦克）
- 程序化像素图集：坦克履带动画、水面波纹、出生法阵、护盾气泡
- 打击感：爆炸粒子、屏幕震动、顿帧（hit-stop）、受击白闪、得分飘字
- WebAudio 合成全套 8-bit 音效与标题 BGM
- 联机：**服务器权威 + 客户端预测 + 权威纠偏**——Node 服务端 60Hz 运行完整世界、30Hz 发送快照；
  两端浏览器都立即预测自己的移动和开火，只在预测与权威结果不一致时重放未确认输入；
  远端实体采用 4～10 帧自适应插值，服务端按玩家看到的历史帧判定子弹命中

## 目录结构

```
src/
├── main.js            # 入口
├── core/              # 引擎：主循环/场景栈/输入(双键位表+NetInput)/音频/像素图集/界面主题与覆盖层/文字
├── css/               # 样式：4 套界面风格覆盖层（768×672 等比画板，零 blur）
├── scenes/            # 场景：标题/设置/大厅/排行榜/开幕/战斗/结算/结束
├── game/              # 玩法：世界/地形/坦克/敌坦AI/子弹/道具/关卡
├── net/               # 联机：WebSocket 客户端/双端统一会话/快照同步
└── fx/                # 特效：粒子/爆炸震动/飘字
server/
├── server.js          # Node 入口：静态托管 + 排行榜 API + WebSocket
├── leaderboard.js     # 排行榜存储与 HTTP 接口
├── runtime/           # 可复用实时对局内核
└── games/             # 游戏适配器（坦克规则）
cloudflare/
├── worker.js                  # Cloudflare Workers 透明域名网关（脱敏，从环境变量读源站）
└── wrangler.example.jsonc     # Wrangler 自定义域名示例模板（本地 wrangler.jsonc 已忽略）
test/
├── smoke.mjs          # 本地玩法与快照冒烟测试
└── net-v2.mjs         # 延迟抖动、恢复连接和真实服务器测试
```

运行测试：

```bash
npm test
```
