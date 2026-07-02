# MaxMini VPN ✦

一个简约、高效、稳定的 PC 代理客户端（类 v2rayN），基于 **Electron + React + TypeScript**，
以 **sing-box** 为内核。主色调为 **藏蓝 + 珊瑚橙**，logo 为星芒。

> STARBEAM VPN — 一键连接 · 规则分流 · 全局加速 · 节点风险评估

## ✨ 功能

- **配置导入**：订阅链接、分享链接（`vmess:// vless:// trojan:// ss:// hysteria2:// tuic://`）、
  base64 订阅、Clash YAML、本地文件，自动识别格式并转换为 sing-box 出站。
- **代理模式**：规则（Rule）/ 全局（Global）/ 直连（Direct），基于 sing-box `clash_mode` 实时切换。
- **系统代理**：连接时自动设置操作系统代理（Windows 注册表 / macOS networksetup / Linux gsettings）。
- **TUN 模式**：虚拟网卡全局接管流量（Windows 走 wintun，需管理员权限）。
- **节点管理**：延迟测速、自动选优（urltest）、手动切换、搜索过滤。
- **节点风险评估**：解析节点 IP，查询地理位置与机房 / 代理 / 移动网络等风险信号，给出 0–100 风险分。
- **实时监控**：流量曲线、活动连接、内核日志（均来自 sing-box 内置 clash-api）。
- **自动更新**：基于 electron-updater 对接 GitHub Releases，后台静默检查 + 设置页手动「检查更新」+ 发现新版本提示并可下载安装。
- **诊断与日志**：内核 / 应用日志落地 `core.log` 并按大小轮转；一键「导出诊断包」（脱敏配置 + 日志 + 版本信息，uuid / 密码 / 订阅地址自动打码）。
- **界面**：简约深色、无边框自定义标题栏、系统托盘常驻（星芒品牌图标，随系统明暗自动切换）。

## 🏗️ 架构

```
src/
├── shared/          共享类型 + IPC 契约（主进程与渲染进程唯一真源）
├── main/            Electron 主进程
│   ├── index.ts        窗口 / 托盘 / 生命周期 / 事件转发
│   ├── ipc.ts          全部 IPC handler
│   ├── store.ts        JSON 文件持久化（无第三方依赖）
│   ├── logger.ts       日志总线
│   ├── core/
│   │   ├── singbox.ts     sing-box 进程管理（启停 / 日志 / 流量 / 模式）
│   │   ├── config-gen.ts  生成 sing-box JSON 配置
│   │   ├── clash-api.ts   clash-api 客户端（测速 / 切换 / 流量 / 日志流）
│   │   ├── downloader.ts  内核自动下载解压
│   │   └── paths.ts       路径解析
│   ├── profiles/
│   │   ├── parsers.ts      分享链接 / base64 / Clash YAML → 出站
│   │   └── subscription.ts 订阅 / 文本 / 文件导入
│   ├── system/proxy.ts  系统代理（Win/mac/Linux）
│   └── risk/assess.ts   节点 IP 风险评估
├── preload/         contextBridge 安全桥（window.maxmini）
└── renderer/        React UI
    ├── pages/          仪表盘 / 节点 / 订阅 / 连接 / 日志 / 设置
    ├── components/     Logo(星芒) / 侧栏 / 标题栏 / 流量图 …
    ├── store.ts        zustand 全局状态
    └── styles/theme.css 藏蓝 + 珊瑚橙主题
```

设计上参考并融合了 clash-verge-rev / Clash for Windows（clash-api 驱动 UI、TUN、规则集）
与 v2rayN（分享链接协议、订阅体系）的优点。

## 🚀 开发

```bash
npm install
npm run dev        # 启动开发环境（electron-vite）
npm run typecheck  # 类型检查
npm test           # 单元测试（vitest：协议解析 + 配置生成）
npm run gen-icons  # 由星芒 SVG 重新生成 build/ 与托盘图标（需 cairosvg）
```

首次运行请到 **设置 → 内核 → 下载内核**，或手动放置 `sing-box` 到 `resources/bin/`。

CI（`.github/workflows/ci.yml`）在每次 push / PR 上跑 typecheck + test + build。

## 📦 打包

```bash
npm run build:win     # Windows (NSIS 安装包)
npm run build:linux   # Linux (AppImage)
npm run build:mac     # macOS (dmg)
```

打包前 `prebuild:*` 钩子会自动运行 `scripts/fetch-core.mjs`，按目标平台下载 sing-box 内核到
`resources/bin/` 并内嵌进安装包，用户无需再手动下载内核。TUN 模式在 Windows 下会在连接时
弹出 UAC 请求管理员权限（一键以管理员身份重启），关闭 TUN 则以普通权限运行。

## ⚠️ 说明

- 目标平台为 **Windows**（系统代理走注册表，TUN 走 wintun）；代码整体跨平台，Linux/macOS 亦可运行。
- TUN 模式在 Windows 下需要以管理员身份运行应用。
- 风险评估默认使用 ip-api.com 免费接口（限速 45 次/分钟），可在 `src/main/risk/assess.ts`
  替换为 IPQualityScore / Scamalytics 等更专业的服务。

## 📄 License

MIT
