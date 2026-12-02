const { config } = require("./config");
const { createApp } = require("./app");
const realtime = require("./realtime");

let closeDatabase = async () => {};
if (config.local) {
  const local = require("./local/store");
  closeDatabase = async () => local.closeLocalStore();
} else {
  const { pool } = require("./db");
  closeDatabase = async () => pool.end();
}

let server = null;
let retentionStop = null;

async function start() {
  if (!config.local) {
    try {
      const { ensureRuntimeSchema } = require("./schema-compat");
      await ensureRuntimeSchema();
    } catch (error) {
      console.error("[schema] 启动时检查数据库字段失败：", error.message);
      console.error("[schema] 如果班级状态或总管理员面板异常，请执行 npm run db:init 后重启。");
    }
  }

  const app = createApp();
  if (!config.local) {
    const { query } = require("./db");
    const { startRetentionWorker } = require("./retention");
    retentionStop = startRetentionWorker(query);
  }
  server = app.listen(config.port, config.host, () => {
    const shownHost = config.host === "0.0.0.0" ? "局域网可访问" : config.host;
    if (config.local) {
      console.log(`[classpanel] 本机单机模式已启动：http://127.0.0.1:${config.port}（${shownHost}）`);
      console.log(`[classpanel] 存储：首次打开选择 SQLite 或 Supabase · 配置 ${config.localConfigPath}`);
      console.log(`[classpanel] 前端目录：${config.frontendDist}`);
    } else {
      console.log(`[classpanel] API 已启动：http://127.0.0.1:${config.port}/api（${shownHost}）`);
      console.log(`[classpanel] 环境：${config.env} · MySQL ${config.db.host}:${config.db.port}/${config.db.database}`);
    }
  });
  realtime.attach(server);
}

async function shutdown(signal) {
  console.log(`\n[classpanel] 收到 ${signal}，正在关闭…`);
  if (retentionStop) retentionStop();
  realtime.close();
  if (!server) process.exit(0);
  server.close(async () => {
    try {
      await closeDatabase();
    } catch (_) {
      /* ignore */
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

start().catch((error) => {
  console.error("[classpanel] 启动失败：", error);
  process.exit(1);
});
