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
    await conn.query(`CREATE TABLE IF NOT EXISTS schools (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(100) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uk_schools_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);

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
    await addColumn("school_id", "school_id BIGINT UNSIGNED NULL AFTER status");
    await addColumn("name_key", "name_key VARCHAR(12) NULL AFTER name");
    await conn.query("UPDATE classes SET name_key = REPLACE(REPLACE(REPLACE(name, '（', '('), '）', ')'), '－', '-') WHERE name_key IS NULL OR name_key = ''");

    const [oldUnique] = await conn.query(
      "SELECT INDEX_NAME FROM information_schema.statistics WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND INDEX_NAME = 'uk_classes_name'",
      [config.db.database]
    );
    if (oldUnique.length) await conn.query("ALTER TABLE classes DROP INDEX uk_classes_name");

    const [codeCols] = await conn.query(
      `SELECT COLUMN_NAME FROM information_schema.columns
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'registration_codes' AND COLUMN_NAME = 'school_id'`,
      [config.db.database]
    );
    if (!codeCols.length) {
      await conn.query("ALTER TABLE registration_codes ADD COLUMN school_id BIGINT UNSIGNED NULL AFTER note");
      console.log("[schema] 已补充 registration_codes.school_id");
    }

    const [indexes] = await conn.query(
      `SELECT INDEX_NAME FROM information_schema.statistics
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND INDEX_NAME = 'uk_classes_homework_share'`,
      [config.db.database]
    );
    if (!indexes.length) {
      await conn.query("ALTER TABLE classes ADD UNIQUE INDEX uk_classes_homework_share (homework_share_token)");
      console.log("[schema] 已补充作业直连索引");
    }
    const [schoolIdx] = await conn.query(
      "SELECT INDEX_NAME FROM information_schema.statistics WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND INDEX_NAME = 'idx_classes_school'",
      [config.db.database]
    );
    if (!schoolIdx.length) await conn.query("ALTER TABLE classes ADD INDEX idx_classes_school (school_id)");
    const [codeSchoolIdx] = await conn.query(
      "SELECT INDEX_NAME FROM information_schema.statistics WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'registration_codes' AND INDEX_NAME = 'idx_registration_codes_school'",
      [config.db.database]
    );
    if (!codeSchoolIdx.length) await conn.query("ALTER TABLE registration_codes ADD INDEX idx_registration_codes_school (school_id)");
    const [classFk] = await conn.query(
      "SELECT CONSTRAINT_NAME FROM information_schema.table_constraints WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND CONSTRAINT_NAME = 'fk_classes_school'",
      [config.db.database]
    );
    if (!classFk.length) await conn.query("ALTER TABLE classes ADD CONSTRAINT fk_classes_school FOREIGN KEY (school_id) REFERENCES schools (id) ON DELETE SET NULL");
    const [codeFk] = await conn.query(
      "SELECT CONSTRAINT_NAME FROM information_schema.table_constraints WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'registration_codes' AND CONSTRAINT_NAME = 'fk_registration_codes_school'",
      [config.db.database]
    );
    if (!codeFk.length) await conn.query("ALTER TABLE registration_codes ADD CONSTRAINT fk_registration_codes_school FOREIGN KEY (school_id) REFERENCES schools (id) ON DELETE SET NULL");

    const [nameUnique] = await conn.query(
      "SELECT INDEX_NAME FROM information_schema.statistics WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND INDEX_NAME = 'uk_classes_school_name'",
      [config.db.database]
    );
    if (!nameUnique.length) {
      try {
        await conn.query("ALTER TABLE classes MODIFY COLUMN name_key VARCHAR(12) NOT NULL");
        await conn.query("ALTER TABLE classes ADD UNIQUE INDEX uk_classes_school_name (school_id, name_key)");
      } catch (error) {
        console.warn("[schema] 无法创建学校内班级名称唯一索引：", error.message);
      }
    }
  } finally {
    conn.release();
  }
}

module.exports = { ensureRuntimeSchema };
