# 内核目录 / Core binaries

将 `sing-box` 可执行文件放在此目录：

- Windows: `sing-box.exe`
- macOS / Linux: `sing-box`

打包时会由 `prebuild:*` 钩子自动执行 `node scripts/fetch-core.mjs`，按目标平台下载
对应 sing-box 到本目录并内嵌进安装包（`electron-builder.yml` 的 extraResources）。
也可手动运行：

```bash
npm run fetch-core -- --platform win32 --arch x64   # 显式指定目标
node scripts/fetch-core.mjs --dry-run               # 仅打印下载地址
```

也可以在应用「设置 → 内核 → 下载内核」中自动下载（从 GitHub Releases 拉取当前平台对应版本并解压到用户数据目录）。

下载地址：https://github.com/SagerNet/sing-box/releases
