# 班级小窝 Windows 大屏客户端

面向教室一体机 / 大屏的 Electron 客户端，支持 1080p、2K、4K 以及更高分辨率。

## 功能

- 启动默认全屏
- 使用服务器地址 + 班级令牌登录
- 登录前必须阅读并勾选同意用户协议
- 展示全屏总览（今日作业、请假、每日提醒）
- 添加作业时可附加图片，图片统一横向显示在作业面板底部
- 右下角悬浮控制区提供「最小化到托盘」「切换班级」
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

班级管理员可以在网页端「设置 → 班级登录令牌」创建令牌，每个班级最多同时保留 3 个有效令牌。

也可以在服务器端控制台生成：

```bash
cd backend
npm run token:create -- --class "班级名称" --label "教室大屏" --days 0
```

客户端输入服务器地址（例如 `http://192.168.1.10:3001`）和生成的令牌。

## 实时连接

客户端登录后先通过 HTTP 读取一次完整班级状态，然后建立 WebSocket 连接：

```text
ws://<服务器地址>/api/ws?token=<班级显示令牌>&classId=<班级ID>
```

管理员保存作业、提醒或实时通知后，服务端立即向该班级的大屏推送完整状态：

- 作业和通知无需等待轮询即可刷新
- 新通知立即调用 Windows 消息通知接口弹出
- 通知显示在「每日提醒」面板最顶部
- 每行勾选按钮可关闭通知，关闭状态保存在本机
- 断线后按 2、4、8、16、30 秒退避自动重连，重连成功后重新拉取一次状态
- 服务端每 30 秒进行 WebSocket 心跳检测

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
