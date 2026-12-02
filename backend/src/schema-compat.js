const { config } = require("./config");
const { pool } = require("./db");

/**
 * 兼容升级：部署新版本前即使忘记执行 npm run db:init，
 * 也尽量在启动时补齐班组表的新字段，避免状态接口和大屏/总管理员面板
 * 因 Unknown column 直接返回 500。
 */
async function ensureRuntimeSchema() {
  const conn = await pool.getConnection();
  try {
    const [columns] = await conn.query(
      `SELECT COLUMN_NAME FROM information_schema.columns
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes'`,
      [config.db.database]
    );
    const names = new Set(columns.map((row) => row.COLUMN_NAME));
    const addColumn = async (name, definition) => {
      if (names.has(name)) return;
      await conn.query("ALTER TABLE classes ADD COLUMN " + definition);
      names.add(name);
      console.log(`[schema] 已补充 classes.${name}`);
    };

    await addColumn("max_students", "max_students INT UNSIGNED NOT NULL DEFAULT 60 AFTER status");
    await addColumn("max_teachers", "max_teachers INT UNSIGNED NOT NULL DEFAULT 15 AFTER max_students");
    await addColumn("homework_share_token", "homework_share_token CHAR(43) NULL AFTER max_teachers");
    await addColumn("homework_share_created_at", "homework_share_created_at DATETIME NULL AFTER homework_share_token");
    await addColumn("permanent_storage", "permanent_storage TINYINT(1) NOT NULL DEFAULT 0 AFTER homework_share_created_at");

    const [indexes] = await conn.query(
      `SELECT INDEX_NAME FROM information_schema.statistics
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND INDEX_NAME = 'uk_classes_homework_share'`,
      [config.db.database]
    );
    if (!indexes.length) {
      await conn.query("ALTER TABLE classes ADD UNIQUE INDEX uk_classes_homework_share (homework_share_token)");
      console.log("[schema] 已补充作业直连索引");
    }
  } finally {
    conn.release();
  }
}

module.exports = { ensureRuntimeSchema };
