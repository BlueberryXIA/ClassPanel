# 班级小窝 Windows 大屏客户端（Tauri）

这是大屏客户端的 Tauri 2 版本，目标是替代 Electron 版的体积和启动开销。

- 安装包约 3.4 MB（Electron 版约 117 MB）
- 使用系统 WebView2，不在安装包内附带 Chromium
- 启动默认全屏
- 服务器地址 + 班级令牌登录
- 登录前用户协议确认
- 系统托盘：显示/隐藏、检查更新、退出
- Windows 通知、实时 WebSocket 通知
- 上课/午休期间通知只显示在通知栏，下一段课间或午休结束后再弹 Windows 通知
- 本地课表 API：`http://127.0.0.1:32123/timetable`
- 总览作业区不滚动：先压缩行距，再缩小字体；仍放不下时切换双列
- PDF / Word / PPT / 图片阅读：打开文件、目录切换、页码、缩放
- PDF/Word 100% 横向铺满，PPT 100% 竖向铺满；放大后可双指平移
- 图片和无限白板支持双指手势
- PDF 懒加载，页面按可视区域异步渲染
- PDF / Word / PPT 批注层，保存时写回原文件
- Word 按分页符把多页批注锚定到对应页面；没有分页符的自动分页文档可能定位不完整
- 白板保存为带 200px 边框的 JPEG，使用原生文件保存对话框
- 白板背景可选白色、灰色、黑色、黑绿色
- 更新检查通过服务器 `/client-updates/tauri-latest.json`

## 目录

```text
large-screen-tauri/
├─ renderer/             # 与 Electron 版共用的大屏页面
├─ assets/               # 页面图标
├─ src-tauri/            # Rust/Tauri 主进程
│  ├─ src/lib.rs
│  ├─ tauri.conf.json
│  ├─ capabilities/
│  └─ icons/
└─ package.json
```

## 开发

需要 Rust、Tauri CLI 和 Linux/Windows 对应的 WebView 依赖。

```bash
npm install
npx tauri dev
```

## Windows 构建

推荐直接在 Windows 上构建：

```bash
npm install
npx tauri build
```

产物：

```text
src-tauri/target/release/bundle/nsis/班级小窝大屏_2.3.0_x64-setup.exe
```

Linux 交叉构建使用 `cargo-xwin`：

```bash
export PATH="$HOME/.cargo/bin:$PATH"
npx tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc
```

交叉构建需要可用的 `makensis`（NSIS）和 Wine；推荐在 Windows 或 GitHub Actions 的 Windows runner 上产出正式安装包。

## 更新

服务器放置：

```text
backend/client-updates/tauri-latest.json
backend/client-updates/ClassNest-LargeScreen-Tauri-Setup-2.3.0.exe
```

`tauri-latest.json` 包含版本、下载地址和 SHA-256。客户端从登录服务器检查并下载安装包。

## 与 Electron 版的关系

Electron 版仍保留在 `client/windows/large-screen`，作为旧版回退；新功能和大屏布局优先在 Tauri 版维护。

## Linux 打包

Linux 使用 `tauri.linux.conf.json` 将包名改为 ASCII 的 `ClassNest-LargeScreen`，避免 RPM 不接受中文包名。

需要系统提供：

```bash
sudo pacman -S --needed dpkg rpm-tools
```

构建：

```bash
npx tauri build --bundles deb,rpm,pacman
```

Deb / RPM 会直接生成；Pacman 先生成 tar.gz 和 PKGBUILD，需要再执行：

```bash
cd src-tauri/target/release/bundle/pacman
makepkg -f
```

如果在当前文件系统上 `makepkg` 报 `cp: failed to preserve ownership`，把生成的 PKGBUILD 中：

```bash
cp -a "$srcdir/data/." "$pkgdir/"
```

改为：

```bash
cp -a --no-preserve=ownership "$srcdir/data/." "$pkgdir/"
```

最终产物：

```text
dist/linux/ClassNest-LargeScreen_2.3.0_amd64.deb
dist/linux/ClassNest-LargeScreen-2.3.0-1.x86_64.rpm
dist/linux/class-nest-large-screen-bin-2.3.0-1-x86_64.pkg.tar.zst
```
