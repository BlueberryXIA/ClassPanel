# 班级小窝 Windows 大屏客户端

面向教室一体机 / 大屏的 Electron 客户端，支持 1080p、2K、4K 以及更高分辨率。

## 功能

- 启动默认全屏
- 使用服务器地址 + 班级令牌登录
- 展示全屏总览（今日作业、请假、每日提醒）
- 顶部按钮最小化到系统托盘
- 托盘双击或菜单恢复全屏
- 通过登录时填写的服务器自动检查并下载更新
- 应用、托盘和安装包使用班级小窝图标

## 开发运行

```bash
cd client/windows/large-screen
npm install
npm start
```

需要 Node.js 24+。

## 获取班级令牌

在服务器端控制台为班级生成只读令牌：

```bash
cd backend
npm run token:create -- --class "班级名称" --label "教室大屏" --days 0
```

客户端输入服务器地址（例如 `http://192.168.1.10:3001`）和生成的令牌。

## 实时通知

班级管理员可在网页端「设置 → 实时通知」发送通知。客户端每分钟轮询一次，收到新通知后：

- 调用 Windows 消息通知接口弹出通知；
- 显示在「每日提醒」面板最顶部；
- 每行的勾选按钮可关闭该通知，关闭状态保存在本机，刷新后不会重新出现。

通知标题留空时默认为「通知」。

## ClassIsland 课表同步

登录后客户端会在本机启动只读课表接口：

```text
http://127.0.0.1:32123/timetable
```

ClassIsland 插件位于 `classisland-plugin/`，安装 `.cipx` 后会自动读取该接口并同步课程表。自习同步为课程，午休同步为课间。

## 构建 Windows 安装包

建议在 Windows 上执行：

```bash
npm run build:win
```

产物在 `dist/`：

- `ClassNest-LargeScreen-Setup-<version>.exe`
- `latest.yml`
- `*.blockmap`

把这三个文件复制到服务器的 `backend/client-updates/`，客户端会从：

```text
<服务器地址>/client-updates/latest.yml
```

检查更新。发布新版本时请先更新 `package.json` 的 `version`，再重新构建。

## 图标

图标来自提供的原始插图，已生成：

- `assets/icon.ico`：Windows 安装包 / 窗口图标
- `assets/icon.png` / `icon-32.png`：托盘图标
- `assets/icon-512.png`：界面 Logo
