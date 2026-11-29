# 班级小窝 Android 手机客户端

原生 Android 壳 + 网页应用。首次启动填写服务器地址，之后进入网页版登录页；网页版包含四种登录方式：

- 作业查看
- 班级管理员
- 普通账号
- 注册班级

客户端加载完整网页版，因此作业、课表、请假、提醒、日志、工具、设置等功能与网页一致。原生层只负责服务器配置、WebView、文件选择/保存、返回键和外部链接。

## 不显示总览显示模式

WebView 加载页面后会注入：

```css
.display-mode-btn { display: none !important; }
```

因此手机端不显示「总览 · 显示模式」入口；其他功能保留。

## 屏幕兼容

- 使用响应式网页布局，不固定手机分辨率或宽高比
- WebView 使用 `viewport` / `device-width`
- 不锁定横竖屏；旋转时 Activity 不重建
- 设置页使用 `ScrollView`，短屏/横屏可滚动
- 已检查 320×480、360×640、360×800、412×915、480×320、800×1280、1280×720 视口无横向溢出

## 服务器地址

手机和服务器需要在同一局域网。示例：

```text
http://192.168.1.10:3001   # 单机模式，后端同时提供网页
http://192.168.1.10:5173   # 独立静态前端，API 在 3001
```

服务器地址保存在本机 SharedPreferences。页面根路由按返回键会弹出菜单，可刷新、修改服务器地址或退出。

局域网内使用的是 HTTP，Android 已允许明文流量；如使用自签名 HTTPS，证书校验会失败。

## 包名与签名

- Application ID / namespace：`classpanel.blueberrycloud.xyz`
- 签名密钥别名：`classpanel.blueberrycloud.xyz`
- 证书主题：`CN=classpanel.blueberrycloud.xyz, OU=ClassPanel, O=BlueberryCloud, C=CN`
- 证书 SHA-256：`FF:D2:EB:65:58:34:CA:87:91:DD:A2:E1:9A:C7:57:4D:38:FE:BA:39:77:39:EE:34:64:E8:82:71:1A:C4:9F:D0`

私钥和密码文件不提交仓库，请离线备份 `keystore/classpanel-blueberrycloud.jks` 与 `keystore.properties`。更换包名后与旧测试版不是同一个应用，需要先卸载旧版再安装。

## 构建

需要 JDK 17 和 Android SDK 35：

```bash
cd client/android/phone
./gradlew assembleDebug
./gradlew assembleRelease
```

本项目已生成可直接侧载的安装包：

```text
ClassNest-Phone-1.0.0.apk
```

Release 构建使用调试签名以便测试；正式发布请替换为自己的 keystore。

## 已包含的原生能力

- 首次启动服务器地址配置
- 登录会话 / Cookie / localStorage 持久化
- 文件导入选择器（例如备份恢复）
- JSON 备份导出保存到「下载/班级小窝」
- 外部链接交给系统浏览器
- 返回键优先网页后退，根页面弹出应用菜单
- 网络错误/HTTP 错误显示重试和修改服务器入口
