<div align="center">

**官方部署版本**

### [www.blueberrycloud.xyz](https://www.blueberrycloud.xyz)

加入 QQ 群 **372528198** 可获取免费注册码

</div>

---

# 班级小窝

班级小窝是一个面向班级日常管理的多班级系统，包含作业、请假、提醒、班级日志、工具箱、回声洞、设置与反馈。项目已从单文件 HTML 重构为**前后端分离**架构：

- 前端：React 18 + Vite + **MUI（Material UI）**，保留原有暖色主题、圆角、布局和交互风格。
- 后端：Node.js + Express + **MySQL Community 8.4**；另支持 `-local` 单机模式，使用 **SQLite 或 Supabase**。
- 账号体系：总管理员 / 班级主账号 / 班级管理员 / 普通账号 / 令牌登录客户端。
- 数据：云端模式保存到 MySQL；本机单机模式保存到 SQLite 或 Supabase；浏览器只保留本机缓存，服务器为权威数据源。

> 当前配置面向本机开发环境，使用 HTTP 和本地 MySQL，不是正式生产服务器。正式部署前请更换强密码、HTTPS、反向代理和独立数据库账号。

---

## 开源许可证

本项目采用 **GNU Affero General Public License v3.0 only（AGPL-3.0-only）** 发布。完整协议文本见根目录 [`LICENSE`](LICENSE)，版权与源码说明见 [`NOTICE`](NOTICE)。

- 你可以自由使用、研究、修改和分发本项目，但分发或提供网络服务时必须遵守 AGPL-3.0 的源代码开放要求。
- 如果你修改本项目并通过网络让其他用户使用，必须按 AGPL 第 13 条向这些用户提供对应的完整源代码。
- 第三方依赖仍适用其各自许可证，详见各依赖包。
- 项目按“现状”提供，不附带任何明示或默示担保。

源码仓库：<https://github.com/BlueberryXIA/ClassPanel>

---

## 目录结构

```text
班级小窝/
├─ backend/                     # Express + MySQL 后端
│  ├─ src/
│  │  ├─ app.js                # API 入口与中间件
│  │  ├─ server.js             # HTTP 启动
│  │  ├─ auth.js               # JWT / 班级管理员 / 普通账号 / 令牌客户端中间件
│  │  ├─ db.js                 # mysql2 连接池
│  │  ├─ routes/
│  │  │  ├─ auth.js            # 登录、令牌客户端登录、/me
│  │  │  ├─ classes.js         # 班级注册、状态读写、令牌、改密
│  │  │  └─ super.js           # 总管理员跨班级管理
│  │  └─ validation.js         # zod 参数校验
│  ├─ sql/schema.sql           # MySQL 表结构
│  ├─ scripts/
│  │  ├─ init-db.js            # 应用表结构
│  │  ├─ create-super-admin.js # 仅后端可用的总管理员注册
│  │  ├─ static-server.js      # 生产构建静态服务
│  │  └─ mysql-*.sh            # 独立 MySQL Community 8.4 开发实例
│  ├─ .env.example
│  └─ package.json
├─ frontend/                    # React + Vite + MUI
│  ├─ src/
│  │  ├─ App.jsx / main.jsx
│  │  ├─ state/AppContext.jsx  # 登录、服务器同步、全局状态与操作
│  │  ├─ pages/                # 登录、首页、总览、请假、提醒、日志、工具、设置、开发、总管理员
│  │  ├─ components/AppShell.jsx
│  │  ├─ data/                 # 常量、默认数据、课表
│  │  ├─ styles.css            # 从原单文件迁移的视觉样式
│  │  ├─ theme.js              # MUI 主题
│  │  └─ utils.js
│  ├─ index.html
│  └─ package.json
├─ legacy/local-backup/         # 旧版本地备份/Supabase 资料，仅归档
└─ README.md
```

---

## 快速开始（本机开发）

> 需要 Node.js 24+；本机单机模式使用 Node 内置的 `node:sqlite`。

### 1. 准备后端环境

```bash
cd backend
cp .env.example .env
# 编辑 .env：至少修改 JWT_SECRET、DB_PASSWORD
# JWT_SECRET 可用：node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npm install
```

### 2. 安装并启动 MySQL Community

后端附带脚本会下载 **MySQL Community 8.4.5 minimal** 到 `backend/.mysql/`，不需要系统 root 权限，也不会使用系统 MariaDB：

```bash
cd backend
npm run mysql:setup     # 首次：下载、初始化数据目录、启动 3307、创建数据库和账号
npm run db:init         # 应用 schema
```

后续只需要：

```bash
npm run mysql:start     # 启动
npm run mysql:status    # 查看状态
npm run mysql:stop      # 停止
```

如果本机已有 MySQL Community，可跳过 `mysql:*` 脚本，直接在 `.env` 配置 `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME`，然后执行 `npm run db:init`。

### 3. 创建总管理员（只能通过后端）

```bash
cd backend
npm run super:create -- --username superadmin --password '请换成强密码' --name '总管理员'
```

前端没有任何注册总管理员的接口或按钮；该命令直接写入 MySQL。

### 4. 启动后端

```bash
cd backend
npm run dev
# API: http://127.0.0.1:3001/api
# 健康检查: http://127.0.0.1:3001/api/health
```

### 5. 启动前端

另开一个终端：

```bash
cd frontend
npm install
npm run dev
# 班级应用: http://127.0.0.1:5173/index.html
# 总管理员: http://127.0.0.1:5173/index.html#/super
```

首次使用：先打开总管理员控制台（`#/super`）创建注册码，然后在班级登录页进入「注册班级」，填写注册码、班级名称（最多 10 个字符）和管理员账号，注册成功后自动登录。

### 6. 生产式构建（本机）

```bash
cd frontend
npm run build
cd ../backend
npm run static
# 使用 frontend/dist 静态文件：http://127.0.0.1:5173
```

---

## 本机单机模式（SQLite / Supabase）

适合只在一台电脑上使用的场景，不需要安装 MySQL，也不需要总管理员账号。

```bash
# 第一次运行：构建前端并启动本机模式
cd backend
npm run local:build

# 之后前端没有改动时，直接启动
npm run local
```

也可以直接使用参数启动：

```bash
cd backend
node src/server.js -local
```

打开 `http://127.0.0.1:3001`：

- **第一次打开先选择存储方式**：
  - **本地 SQLite**：数据保存在本机，不需要数据库账号。
  - **Supabase**：连接 Supabase PostgreSQL，需要填写数据库地址、端口、库名、用户名、密码和是否使用 SSL。
- **存储方式写入本机配置后不可更改**；选择 Supabase 时会先测试连接，连接失败不会锁定。
- 选定存储方式后，才能创建本机唯一班级；创建后不再显示注册入口。
- 不显示总管理员控制台、注册码和总管理员相关入口；`/api/super` 在本机模式不可用。
- 选择 SQLite 时数据保存在 `backend/data/classpanel-local.sqlite`；选择 Supabase 时数据保存在远端 PostgreSQL，表名以 `classpanel_` 开头，首次连接会自动建表并开启 RLS，避免 anon key 直接读取。
- 存储选择保存在 `backend/data/local-storage.json`（权限 0600）；Supabase 密码仅保存在该本机配置文件中，不写入网页或 Git。
- Supabase 连接信息在 Supabase Dashboard → Connect 中查看，使用**数据库用户名/密码**，不是 Supabase 网站登录账号。
- 如需彻底重置本机数据，停止服务后删除 `backend/data/`；如果使用 Supabase，还需要在 Supabase 中手动清理 `classpanel_*` 表。
- 本机模式仍支持班级主账号、普通管理员、普通账号和只读权限。

云端 MySQL 模式保持不变：`cd backend && npm run dev`。

---

## 局域网访问

后端、Vite 开发前端和静态前端默认监听 `0.0.0.0`，同一局域网内的手机可以直接访问：

```bash
# 查看电脑局域网 IP
ipconfig        # Windows
ip addr         # Linux
```

访问地址示例：

```text
http://192.168.1.10:3001   # 单机模式：后端同时提供前端和 API
http://192.168.1.10:5173   # 独立静态前端，API 在 3001
```

后端默认允许私有网段来源跨域访问（`CORS_ALLOW_LAN=true`），并保留 `CORS_ORIGINS` 配置。局域网访问时请确认防火墙放行对应端口；不要把服务直接暴露到公网。

---

## Android 手机客户端

源码和安装包位于 [`client/android/phone`](client/android/phone)：

- 首次打开填写服务器地址
- 加载完整网页版，四种登录方式与网页一致
- 包含网页版全部功能
- 不显示「总览 · 显示模式」
- 支持任意屏幕比例和横竖屏
- 原生处理返回键、文件导入、JSON 导出和外部链接

安装包：[ClassNest-Phone-1.0.0.apk](client/android/phone/ClassNest-Phone-1.0.0.apk)

- 包名 / Application ID：`classpanel.blueberrycloud.xyz`
- 签名证书：`CN=classpanel.blueberrycloud.xyz, OU=ClassPanel, O=BlueberryCloud, C=CN`
- 公钥证书：[signing/classpanel-blueberrycloud.crt](client/android/phone/signing/classpanel-blueberrycloud.crt)

Android 侧服务器地址填写网页访问地址。更多构建说明见 [`client/android/phone/README.md`](client/android/phone/README.md)。

---

## 公开作业查看

登录页第一个入口为「作业查看」，无需账号、令牌或其他凭据：

1. 选择班级；
2. 查看该班近三日作业（含今天、昨天、前天）；
3. 上次选择的班级写入浏览器 Cookie，下次打开登录页时默认选中「作业查看」并预选该班级，但仍需点击查看，不会自动进入。

公开接口只返回启用班级的名称和作业的必要字段，不返回学生、请假、提醒、账号等班级数据：

```text
GET /api/public/classes
GET /api/public/classes/:classId/homeworks
```

---

## 用户协议与登录确认

登录班级账号、注册班级、总管理员登录和大屏客户端令牌登录时，必须勾选同意《用户协议》。

协议主要内容：

- 本项目为开源项目，按现状提供，是否使用和如何部署由使用者自行判断并承担风险。
- 项目含大量 AI 辅助编写内容，可能存在错误、兼容性或安全缺陷，使用前应自行审查和备份。
- 不要填写身份证号、住址、联系方式、健康信息等敏感个人隐私。
- 使用独立且不常用的密码，不要复用邮箱、支付、社交账号等重要密码。
- 遵守法律法规、学校规定和未成年人信息保护要求，部署者负责访问控制与备份。
- 作者和贡献者不对数据丢失、服务中断或账号泄露等承担赔偿责任。

协议正文位于 [`frontend/src/components/UserAgreement.jsx`](frontend/src/components/UserAgreement.jsx)。本协议是风险提示和使用约定，不构成法律意见。

---

## 数据库字段自动兼容

后端启动时会检查并补齐班级表的新字段，包括人数上限、作业直连和永久保存标记，避免升级后忘记执行迁移导致：

- 前端提示“服务器状态异常”，但本地缓存仍可操作
- 总管理员面板班级列表为空
- 班级状态接口返回 500

即使如此，正式升级仍建议执行：

```bash
cd backend
npm run db:init
```

然后重启后端。大多数字段兼容可自动完成，但数据库账号权限不足或表结构损坏时仍需手动迁移。

---

## 公开作业查看

未登录用户查看作业时，不再显示班级列表，而是填写数字班级 ID：

- 输入框只接受数字
- 班级 ID 由班主任提供
- 输入后仍需点击「查看近三日作业」，不会自动进入
- 填写的 ID 保存在浏览器 Cookie 中
- 下次打开登录页会自动填回输入框
- 清除输入时同时清除缓存

---

## 删除班级

班级主账号可以在「开发 → 服务器与数据」中删除当前班级：

- 只有班级主账号显示删除入口
- 第一次点击弹出严重警告，说明全部数据将永久删除且不可撤销
- 第二次要求输入班级名称确认
- 确认后立即调用服务端删除接口
- 班级、管理员、学生/教师档案、作业、请假、提醒、留言、状态、令牌等数据级联删除
- 删除成功后自动退出登录并清除本机班级缓存

> 删除操作不可撤销，建议先导出本班数据备份。

---

## 学校与注册码

- 学校由超级管理员在「总管理员控制台 → 学校」创建。
- 创建班级注册码时必须选择学校，注册码会绑定该学校。
- 注册时输入注册码后，系统会自动查询并显示学校，学校不可由注册者修改。
- 班级创建后，学校以较小字体显示在班级名称后方。
- 旧版未绑定学校的注册码仍可使用，但注册后的班级不会显示学校标签；需要学校标签时请重新生成已绑定学校的注册码。
- 学校关联保存在 `classes.school_id` 和 `registration_codes.school_id`。

---

## 班级名称规则

- 班级名称只能包含中文字符、中文/英文括号和短横线（减号）。
- 最多 12 个字符，按 Unicode 字符数计算。
- 不再允许数字、英文字母、空格等其他字符。
- 同一学校内班级名称不能重复；不同学校可以使用相同名称。
- 中文括号和英文括号在比对时视为相同字符，例如 `一（二）班` 与 `一(二)班` 视为同名。
- 注册、班级设置改名和总管理员改名都会执行相同规则。
- 数据库使用归一化后的 `name_key` 做学校内唯一约束。

> 升级前已有的班级名称不会被强制改写；但如果班级管理员或总管理员修改名称，新名称必须符合以上规则。

---

## 主题颜色

主题切换后会同步更新 MUI 和原生表单控件的颜色：

- 滑动条轨道、滑块和选中状态
- 普通按钮、描边按钮、幽灵按钮
- MUI `TextField`、`Select` 输入框边框和聚焦颜色
- 原生 `input`、`textarea`、`select` 的边框、背景和 focus 光晕
- 复选框、单选框、开关
- 导航、日历选中日期、页面图标等品牌色

主题由 `uiPrefs.theme` 驱动，MUI 主题使用同一套 `accent / soft / border / paper` 颜色，避免只改 CSS 背景而控件仍保持暖橙色。

---

## 总览图片下载

任何已登录班级账号都可以在「总览」页一键生成当前总览图片：

- 页头按钮「🖼 生成总览图」
- 显示模式下顶部工具栏「🖼 总览图」
- 由后端读取班级数据后渲染，不再使用浏览器截图
- 输出 **JPEG**，文件名包含班级名和查看日期
- 后端自动排版：班级/学校、日期、作业、作业图片、提醒、请假和回声洞
- 使用动态高度和主题色，避免固定画布留下大片空白
- 图片接口需要登录态：`GET /api/classes/:classId/overview?date=YYYY-MM-DD&theme=warm`

后端使用 `@resvg/resvg-js` 栅格化 SVG，并通过 `jpeg-js` 编码 JPEG。服务器需要安装中文字体，例如 Ubuntu/Debian：

```bash
sudo apt install fonts-noto-cjk
fc-cache -fv
```

对应实现：

- [BoardPage.jsx](frontend/src/pages/BoardPage.jsx)
- [overview-image.js](backend/src/overview-image.js)

---

## 数据保留与导出

- 班级日常数据默认只保留最近 **30 天**。
- 涉及作业、请假、提醒、留言、通知、调课记录、应到名单和已解决反馈等带日期的历史记录。
- 学生档案、教师档案、班级设置、课程表、回声洞和未解决反馈不会被自动清理。
- 超级管理员可以在班级详情中开启“永久保存该班级所有数据”，开启后不再自动清理该班级历史记录。
- 关闭永久保存后，超过 30 天的历史记录会在班级访问或定时清理时删除。
- 班级管理员导出数据时，后端按当前登录班级返回，只能导出本班数据；不能通过参数导出其他班级。
- 导出文件名为 `班级名_备份_日期.json`。

---

## 作业列表直连

班级管理员可以在「设置 → 作业列表直连」生成只读分享链接。

- 打开链接后直接查看该班近三日作业
- 仅包含班级名称、日期、科目、作业标题、时长和截止日期
- 不包含账号、学生档案、课表、请假、提醒、回声洞等其他内容
- 链接使用随机令牌，任何拿到链接的人都可以访问
- 支持复制、浏览器预览、重新生成和关闭
- 重新生成会使旧链接立即失效；关闭后链接立即失效
- 公开页面带有“仅展示作业内容”提示，并使用 `no-referrer`

对应接口：

```text
GET  /api/classes/:classId/homework-share   # 管理员查看
POST /api/classes/:classId/homework-share   # 生成/重新生成
DELETE /api/classes/:classId/homework-share # 关闭
GET  /api/public/homework-share/:token      # 公开只读数据
```

---

## 回声洞一言

当班级回声洞没有任何句子时，页面会从 [Hitokoto · 一言](https://hitokoto.cn/) 随机获取一句文学、影视、哲学或诗词内容：

- 每个浏览器每小时最多请求一次
- 结果缓存在本机 `localStorage`
- 获取失败时使用旧缓存；没有缓存则保留原空状态
- 首页回声洞卡片和工具箱回声洞都会显示一言
- 开发页已添加 Hitokoto 鸣谢和跳转链接

---

## Windows 大屏客户端

Tauri 2 版本源码位于 [`client/windows/large-screen-tauri`](client/windows/large-screen-tauri)，这是新的主客户端。

- 安装包约 **3.4 MB**，使用系统 WebView2，不再内置 Chromium
- 启动默认全屏
- 使用服务器地址和班级令牌登录
- 展示全屏总览：今日作业、请假、每日提醒
- 作业区不滚动：优先压缩行距，再缩小字体；仍放不下时切换双列
- 顶部按钮最小化到系统托盘；托盘可恢复、检查更新或退出
- 文档阅读支持 PDF/Word/PPT/图片、批注、目录切换和保存
- 管理员发送实时通知，大屏通过 WebSocket 接收
- 上课时间和午休时间只在大屏通知栏显示，不弹 Windows 通知；下课后/午休结束后再补弹
- 从登录服务器 `/client-updates/tauri-latest.json` 检查更新
- 支持 1080p、2K、4K 大屏字号适配

安装包：

[ClassNest-LargeScreen-Tauri-Setup-2.3.1.exe](client/windows/large-screen-tauri/dist/ClassNest-LargeScreen-Tauri-Setup-2.3.1.exe)

Linux 安装包：[deb](client/windows/large-screen-tauri/dist/linux/ClassNest-LargeScreen_2.3.1_amd64.deb)、[rpm](client/windows/large-screen-tauri/dist/linux/ClassNest-LargeScreen-2.3.1-1.x86_64.rpm)、[pkg.tar.zst](client/windows/large-screen-tauri/dist/linux/class-nest-large-screen-bin-2.3.1-1-x86_64.pkg.tar.zst)

开发运行：

```bash
cd client/windows/large-screen-tauri
npm install
npx tauri dev
```

构建请参考 [Tauri 客户端 README](client/windows/large-screen-tauri/README.md)。Linux 交叉构建依赖 `cargo-xwin`、NSIS 和 Wine；正式 Windows 包推荐在 Windows 或 GitHub Actions Windows runner 上构建。

旧 Electron 版仍保留在 [`client/windows/large-screen`](client/windows/large-screen) 作为回退，不再作为主发布版本。

---

## ClassIsland 课表同步插件

插件源码位于 [`classisland-plugin`](classisland-plugin)，安装包位于：

[classisland-plugin/cipx/ClassIsland.ClassNestSync.cipx](classisland-plugin/cipx/ClassIsland.ClassNestSync.cipx)

使用前需要先启动 Windows 大屏客户端并登录。客户端会在本机提供：

```text
http://127.0.0.1:32123/timetable
```

插件每 15 秒读取一次课表并同步到 ClassIsland：

| 班级小窝 | ClassIsland |
| --- | --- |
| 课程 | 课程 |
| 自习 | 课程，科目「自习」 |
| 课间 | 课间 |
| 午休 | 课间，课间名称「午休」 |

插件会创建 7 个以 `[班级小窝] 周X` 命名的课表，并自动按星期启用；重新同步只替换这些课表，不删除其他课表。详细说明见 [`classisland-plugin/README.md`](classisland-plugin/README.md)。

---

## 账号与权限

| 身份 | 入口 | 注册方式 | 能力 |
| --- | --- | --- | --- |
| 总管理员 | `#/super` | 仅后端 `npm run super:create` | 创建注册码；查看全部班级、搜索、改名、停用/启用、重置班级管理员密码、导出班级数据、删除班级 |
| 班级主账号 | 班级登录 | 注册新班级时创建的第一个班级管理员 | 管理本班全部业务；可注册/删除其他账号，可修改班级内所有账号的用户名、显示名称和密码；不可被删除或被其他管理员修改 |
| 班级管理员 | 班级登录 | 主账号或其他管理员注册 | 管理本班业务；可注册/删除其他管理员和普通账号；只能修改自己的账号信息 |
| 普通账号 | 班级账号登录 | 班级管理员注册 | 只能查看班级信息，不能修改作业、生日、课程表、提醒、请假、日志、设置等任何班级数据 |
| 令牌登录客户端 | 班级令牌 | 设置 → 班级登录令牌，或后端命令 | 仅用于班级电脑显示客户端；只读，不能修改班级数据；每个班级最多 3 个有效令牌 |

### 班级注册规则

- **必须填写总管理员创建的注册码**；注册码无效、已撤销、已过期或次数用完时不能注册。
- 班级名称必填，长度 1-10 个字符（服务端按 Unicode 字符数校验，数据库 `VARCHAR(10)`）。
- 必须同时填写管理员账号、密码；账号 3-32 位字母/数字/下划线，密码 6-72 位。
- 班级名称和管理员账号均唯一。
- 注册事务同时创建班级、班级管理员、初始班级数据，并原子消耗注册码次数；注册失败不会浪费次数。

### 班级账号体系

- 第一个注册的班级管理员自动成为**主账号**，数据库标记 `is_main = 1`。
- 主账号不可删除；其他管理员不能修改主账号的用户名、显示名称或密码。
- 主账号可以修改班级内所有账号的信息和密码。
- 班级管理员可以在「设置 → 账号管理」注册新的班级管理员或普通账号，并删除非主账号、非当前登录账号。
- 普通账号绑定班级，只能查看班级数据；后端会拒绝普通账号的班级状态写入请求。
- 管理员和普通账号统一使用登录页的「班级账号」入口，后端自动识别账号类型并应用原有权限。

### 注册码

- 仅总管理员可创建，位于 `#/super` 的「注册码」区域。
- 可设置备注、可用次数（1/2/5/10 次或不限次数）和有效期（1/7/30/90 天或永久）。
- 注册码为 16 位大写字母/数字，创建后可直接复制；可随时撤销。
- 注册码状态包括：可用、已用完、已过期、已撤销。

### 班级人数上限

- 每个班级默认最多 **60 位学生、15 位教师**。
- 班级管理员在「设置 → 学生档案 / 教师档案」中可以看到当前人数和上限，达到上限后不能继续新增。
- 后端保存班级状态时会强制校验上限，导入数据或直接调用接口也不能绕过。
- 超级管理员在「总管理员控制台 → 班级详情 → 人数上限」中可按班级修改学生、教师上限。
- 调低上限不会删除已有档案；已有超限数据仍可编辑或删除，但不能继续新增。

### 课程表

- 导航新增「课表」页面，包含「时刻表模板」「每周安排」「科目列表」「每日课程」四个部分。
- 时刻表模板可创建多个，每个模板由「课程」「课间」「自习」「午休」四种时刻组成，可自定义开始/结束时间和显示名称。
- 可以为周一至周日分别选择任意一个时刻表模板；默认不预置模板、不预置科目，全部由班级管理员自行创建。
- 科目列表可设置科目名称和授课老师；每日课程按当天模板的「课程」板块选择科目。
- 首页「今日课表」读取自定义课程表；未配置时显示「去课程表设置」入口。
- 课间和午休默认不显示在课程表列表中，只有当前时间进入对应时段时才临时显示。

### 令牌登录（班级电脑客户端）

- 班级管理员可在「设置 → 班级登录令牌」创建或删除大屏/客户端登录令牌。
- 每个班级最多同时保留 **3 个有效令牌**；已删除或已过期的令牌不占用名额。
- 令牌只用于班级电脑显示客户端，只读，不能修改班级数据。
- 也可以在服务器后端使用命令生成：

  ```bash
  cd backend
  npm run token:create -- --class "高三(4)班" --label "班级电脑" --days 0
  ```

  - `--days 0` 表示永久有效；也可填 1-3650 天。
  - 查看令牌：`npm run token:create -- --class "高三(4)班" --list`
  - 撤销令牌：`npm run token:create -- --class "高三(4)班" --revoke 令牌ID`

- 未来客户端使用 `POST /api/auth/token`，请求体 `{ "accessToken": "令牌" }`。
- 令牌账号角色为 `class_display`，只能读取班级数据，不能修改作业、生日、课程表等任何内容。

---

## 后端 API 摘要

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/class/login` | 班级管理员 / 普通账号登录 |
| POST | `/api/auth/super/login` | 总管理员登录 |
| POST | `/api/auth/token` | 班级电脑客户端令牌登录（`/auth/guest` 为兼容别名） |
| GET | `/api/auth/me` | 当前会话信息 |
| POST | `/api/classes/register` | 注册班级并创建管理员 |
| GET | `/api/classes/:id/state` | 读取班级数据 |
| PUT | `/api/classes/:id/state` | 保存班级数据（仅班级管理员） |
| GET/POST | `/api/classes/:id/tokens` | 查看 / 生成客户端令牌（管理员设置页，最多 3 个有效令牌） |
| DELETE | `/api/classes/:id/tokens/:tokenId` | 撤销令牌 |
| POST | `/api/classes/:id/password` | 修改当前账号密码 |
| GET | `/api/classes/:id/accounts` | 查看班级账号列表（管理员） |
| POST | `/api/classes/:id/accounts` | 注册班级管理员 / 普通账号 |
| PATCH | `/api/classes/:id/accounts/:type/:id` | 修改账号信息或密码（主账号可修改所有） |
| DELETE | `/api/classes/:id/accounts/:type/:id` | 删除账号（主账号不可删除） |
| GET | `/api/super/overview` | 总管理员统计 |
| GET | `/api/super/classes` | 全部班级列表 |
| GET | `/api/super/classes/:id` | 班级详情与令牌概况 |
| PATCH | `/api/super/classes/:id` | 改名 / 停用 / 启用 |
| POST | `/api/super/classes/:id/reset-admin-password` | 重置班级管理员密码 |
| DELETE | `/api/super/classes/:id` | 删除班级及关联数据 |
| GET | `/api/super/registration-codes` | 查看注册码列表 |
| POST | `/api/super/registration-codes` | 创建注册码（次数 / 有效期） |
| DELETE | `/api/super/registration-codes/:id` | 撤销注册码 |
| WS | `/api/ws?token=...&classId=...` | 大屏只读 WebSocket，实时推送班级状态 |

---

## 数据与安全

- 密码使用 `bcryptjs` 哈希保存；总管理员与班级管理员分别存表。
- 登录使用 JWT（Bearer Token）；令牌客户端每次请求额外校验数据库中的令牌状态。
- 总管理员账号只存在于 `super_admins` 表，前端没有注册接口；注册码必须由总管理员创建。
- 令牌客户端只能读取班级数据；普通账号同样只读，所有写接口由后端拒绝。
- 班级状态数据保存在 `class_states.payload`（MySQL JSON），服务端会移除 `adminPassword` 等敏感字段。
- 登录/注册/令牌接口有速率限制；CORS 只允许配置中的前端地址。
- 本机开发环境使用 HTTP 和本地 3307 MySQL；正式环境请使用 HTTPS、反向代理、强 JWT 密钥、独立数据库账号并限制 CORS。

---

## 从旧单文件版本迁移

旧版数据保存在浏览器 `localStorage`（`gaoer3_classroom_v2`）。迁移步骤：

1. 在旧页面「开发 → 导出全部数据」导出 JSON。
2. 注册新班级并以班级管理员登录。
3. 在「开发 → 导入数据」导入 JSON，确认后会自动推送到 MySQL。

旧版本的本地备份/Supabase 资料已归档到 `legacy/local-backup/`，新架构不再使用 Supabase。

---

## MySQL 8 认证报错

如果 `npm run db:init` 报：

```text
Server requested authentication using caching_sha2_password...
allowPublicKeyRetrieval...
```

这是 MySQL 8 默认认证插件在非 TLS 连接下的限制。使用本机或可信内网的 MySQL 时，在 `backend/.env` 增加：

```ini
DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true
```

然后重新执行：

```bash
cd backend
npm run db:init
```

该选项会让客户端接受服务器公钥，存在中间人风险；**不要对公网 MySQL 开启**。远程数据库应配置 TLS（`DB_SSL=true`），或使用受信任的服务器公钥。

如果使用的是 MySQL 8.0 且允许旧认证插件，也可以把数据库账号改成 `mysql_native_password`：

```sql
ALTER USER 'classpanel'@'127.0.0.1'
  IDENTIFIED WITH mysql_native_password BY '你的密码';
FLUSH PRIVILEGES;
```

MySQL 8.4 默认可能已禁用该插件，此时请使用上面的 `DB_ALLOW_PUBLIC_KEY_RETRIEVAL` 或 TLS 方案。

---

## 开发说明

- 数据库实例、数据目录和 `.env` 都在 `.gitignore` 中，不会提交。
- `backend/.mysql/` 是独立 MySQL Community 实例，端口 `3307`，不占用系统 MySQL/MariaDB 的 3306。
- 前端开发用 Vite 端口 `5173`，后端端口 `3001`；前端通过 `frontend/src/api.js` 自动推导 API 地址。
- 修改前端后运行 `npm run build`；后端 `npm run static` 只服务构建后的 `frontend/dist`。
- 应用内「开发」页展示版本、服务器状态、数据导入导出与更新日志。

## 更新日志

完整版本记录见应用内「开发」页；当前为 `v3.33`：

- 前后端分离：React + Vite + MUI 前端，Express + MySQL Community 后端。
- 多班级与总管理员控制台。
- 班级注册需要总管理员创建的注册码（次数 / 有效期 / 可撤销）。
- 班级注册（班级名称 ≤ 10 字符，同时创建管理员）。
- 令牌登录改为班级电脑客户端专用，网页不显示；通过后端 CLI 生成/撤销。
- 新增 `-local` 单机模式：SQLite 本地数据库、隐藏总管理员界面、仅允许首次创建一个班级。
- 修复 MUI 输入框被旧版全局样式覆盖、按钮图标不居中及课程表/作业页面文字贴边问题。
- 本机单机模式支持首次选择 SQLite 或 Supabase，选择后不可更改；Supabase 支持填写数据库连接信息。
- 修复日历日期格子重叠、总览双栏断点、小屏导航换行和不同缩放比例下的布局兼容性。
- 全屏展示页面适配 2K/4K 大屏，按 1920×1080、2560×1440、3840×2160 分级放大字号和侧栏。
- 新增 Windows 大屏客户端、托盘最小化与服务器自动更新。
- 保留原有暖色主题与主要业务功能。
- 提高次要文字、空状态、提示语和表单占位符对比度，改善浅色背景下的可读性。
- 新增自定义课程表：多模板、每周模板分配、科目与授课老师、每日课程选择；课间/午休仅到达时段时显示。
- 新增班级多账号体系：主账号、普通管理员、普通账号，主账号保护与账号管理。

### 本地 MySQL 开机自启

项目自带的 Local MySQL 不是系统 MariaDB，服务器重启后不会自动启动。可以安装 unit：

```bash
sudo cp backend/deploy/classpanel-mysql.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now classpanel-mysql.service
```

如果服务器用户名或项目路径不同，请先修改 unit 里的 `User`、`WorkingDirectory`、`PIDFile`、`ExecStart`、`ExecStop`。

查看状态：

```bash
systemctl status classpanel-mysql.service
cd backend && npm run mysql:status
```

如果是 `Access denied`，先确认 `.env` 与账号是否一致：

```bash
cd backend
set -a; . ./.env; set +a
.mysql/dist/mysql-8.4.5-linux-glibc2.28-x86_64-minimal/bin/mysql \
  --no-defaults -h127.0.0.1 -P"$DB_PORT" -u"$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" \
  -e "SELECT 1"
```

需要重置本地账号时，用 socket 以 root 登录：

```bash
cd backend
set -a; . ./.env; set +a
.mysql/dist/mysql-8.4.5-linux-glibc2.28-x86_64-minimal/bin/mysql \
  --no-defaults --protocol=socket --socket=.mysql/run/mysql.sock -uroot <<SQL
ALTER USER '$DB_USER'@'127.0.0.1' IDENTIFIED BY '$DB_PASSWORD';
ALTER USER '$DB_USER'@'localhost' IDENTIFIED BY '$DB_PASSWORD';
GRANT ALL PRIVILEGES ON \`$DB_NAME\`.* TO '$DB_USER'@'127.0.0.1';
GRANT ALL PRIVILEGES ON \`$DB_NAME\`.* TO '$DB_USER'@'localhost';
FLUSH PRIVILEGES;
SQL
```
