const fs = require("node:fs");
const path = require("node:path");
const mysql = require("mysql2/promise");
const mysqlCore = require("mysql2");
const { config } = require("../src/config");

async function migrateAccountSchema(conn) {
  // 旧版 class_admins 每个班级只允许一个管理员；升级为多账号体系
  const [mainCol] = await conn.query(
    "SELECT COLUMN_NAME FROM information_schema.columns WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'class_admins' AND COLUMN_NAME = 'is_main'",
    [config.db.database]
  );
  if (!mainCol.length) {
    await conn.query("ALTER TABLE class_admins ADD COLUMN is_main TINYINT(1) NOT NULL DEFAULT 0 AFTER display_name");
    console.log("[db:init] 已增加 class_admins.is_main");
  }
  const [classIdx] = await conn.query(
    "SELECT INDEX_NAME FROM information_schema.statistics WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'class_admins' AND INDEX_NAME = 'idx_class_admins_class'",
    [config.db.database]
  );
  if (!classIdx.length) {
    await conn.query("ALTER TABLE class_admins ADD INDEX idx_class_admins_class (class_id)");
  }
  const [uniqueIdx] = await conn.query(
    "SELECT INDEX_NAME FROM information_schema.statistics WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'class_admins' AND INDEX_NAME = 'uk_class_admins_class'",
    [config.db.database]
  );
  if (uniqueIdx.length) {
    await conn.query("ALTER TABLE class_admins DROP INDEX uk_class_admins_class");
    console.log("[db:init] 已移除 class_admins 单管理员唯一约束");
  }
  // 每个班级保留最早的管理员作为主账号
  const [classes] = await conn.query("SELECT class_id, MIN(id) AS id FROM class_admins GROUP BY class_id");
  for (const row of classes) {
    await conn.query(
      "UPDATE class_admins SET is_main = 1 WHERE id = ? AND NOT EXISTS (SELECT 1 FROM (SELECT 1 FROM class_admins m WHERE m.class_id = ? AND m.is_main = 1) x)",
      [row.id, row.class_id]
    );
  }
}

async function migrateClassLimits(conn) {
  const [columns] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.columns
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes'
        AND COLUMN_NAME IN ('max_students', 'max_teachers')`,
    [config.db.database]
  );
  const names = new Set(columns.map((row) => row.COLUMN_NAME));
  if (!names.has("max_students")) {
    await conn.query("ALTER TABLE classes ADD COLUMN max_students INT UNSIGNED NOT NULL DEFAULT 60 AFTER status");
    console.log("[db:init] 已增加 classes.max_students");
  }
  if (!names.has("max_teachers")) {
    await conn.query("ALTER TABLE classes ADD COLUMN max_teachers INT UNSIGNED NOT NULL DEFAULT 15 AFTER max_students");
    console.log("[db:init] 已增加 classes.max_teachers");
  }
}

async function migrateHomeworkShare(conn) {
  const [columns] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.columns
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes'
        AND COLUMN_NAME IN ('homework_share_token', 'homework_share_created_at')`,
    [config.db.database]
  );
  const names = new Set(columns.map((row) => row.COLUMN_NAME));
  if (!names.has("homework_share_token")) {
    await conn.query("ALTER TABLE classes ADD COLUMN homework_share_token CHAR(43) NULL AFTER max_teachers");
    console.log("[db:init] 已增加 classes.homework_share_token");
  }
  if (!names.has("homework_share_created_at")) {
    await conn.query("ALTER TABLE classes ADD COLUMN homework_share_created_at DATETIME NULL AFTER homework_share_token");
    console.log("[db:init] 已增加 classes.homework_share_created_at");
  }
  const [indexes] = await conn.query(
    "SELECT INDEX_NAME FROM information_schema.statistics WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND INDEX_NAME = 'uk_classes_homework_share'",
    [config.db.database]
  );
  if (!indexes.length) {
    await conn.query("ALTER TABLE classes ADD UNIQUE INDEX uk_classes_homework_share (homework_share_token)");
    console.log("[db:init] 已增加班级作业直连索引");
  }
}

async function migratePermanentStorage(conn) {
  const [columns] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.columns
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND COLUMN_NAME = 'permanent_storage'`,
    [config.db.database]
  );
  if (!columns.length) {
    await conn.query("ALTER TABLE classes ADD COLUMN permanent_storage TINYINT(1) NOT NULL DEFAULT 0 AFTER homework_share_created_at");
    console.log("[db:init] 已增加 classes.permanent_storage");
  }
}

async function migrateSchools(conn) {
  // schema.sql 会先创建 schools 表，这里为旧库补充关联字段、索引和外键。
  const [classCols] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.columns
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND COLUMN_NAME = 'school_id'`,
    [config.db.database]
  );
  if (!classCols.length) {
    await conn.query("ALTER TABLE classes ADD COLUMN school_id BIGINT UNSIGNED NULL AFTER status");
    console.log("[db:init] 已增加 classes.school_id");
  }
  const [codeCols] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.columns
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'registration_codes' AND COLUMN_NAME = 'school_id'`,
    [config.db.database]
  );
  if (!codeCols.length) {
    await conn.query("ALTER TABLE registration_codes ADD COLUMN school_id BIGINT UNSIGNED NULL AFTER note");
    console.log("[db:init] 已增加 registration_codes.school_id");
  }

  const [classIdx] = await conn.query(
    "SELECT INDEX_NAME FROM information_schema.statistics WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND INDEX_NAME = 'idx_classes_school'",
    [config.db.database]
  );
  if (!classIdx.length) {
    await conn.query("ALTER TABLE classes ADD INDEX idx_classes_school (school_id)");
  }
  const [codeIdx] = await conn.query(
    "SELECT INDEX_NAME FROM information_schema.statistics WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'registration_codes' AND INDEX_NAME = 'idx_registration_codes_school'",
    [config.db.database]
  );
  if (!codeIdx.length) {
    await conn.query("ALTER TABLE registration_codes ADD INDEX idx_registration_codes_school (school_id)");
  }

  const [classFk] = await conn.query(
    "SELECT CONSTRAINT_NAME FROM information_schema.table_constraints WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND CONSTRAINT_NAME = 'fk_classes_school'",
    [config.db.database]
  );
  if (!classFk.length) {
    await conn.query("ALTER TABLE classes ADD CONSTRAINT fk_classes_school FOREIGN KEY (school_id) REFERENCES schools (id) ON DELETE SET NULL");
  }
  const [codeFk] = await conn.query(
    "SELECT CONSTRAINT_NAME FROM information_schema.table_constraints WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'registration_codes' AND CONSTRAINT_NAME = 'fk_registration_codes_school'",
    [config.db.database]
  );
  if (!codeFk.length) {
    await conn.query("ALTER TABLE registration_codes ADD CONSTRAINT fk_registration_codes_school FOREIGN KEY (school_id) REFERENCES schools (id) ON DELETE SET NULL");
  }
}

async function migrateClassNameRules(conn) {
  const [cols] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.columns
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND COLUMN_NAME = 'name_key'`,
    [config.db.database]
  );
  if (!cols.length) {
    await conn.query("ALTER TABLE classes ADD COLUMN name_key VARCHAR(12) NULL AFTER name");
    console.log("[db:init] 已增加 classes.name_key");
  }
  await conn.query("UPDATE classes SET name_key = REPLACE(REPLACE(REPLACE(name, '（', '('), '）', ')'), '－', '-') WHERE name_key IS NULL OR name_key = ''");

  const [oldUnique] = await conn.query(
    "SELECT INDEX_NAME FROM information_schema.statistics WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND INDEX_NAME = 'uk_classes_name'",
    [config.db.database]
  );
  if (oldUnique.length) {
    await conn.query("ALTER TABLE classes DROP INDEX uk_classes_name");
    console.log("[db:init] 已移除全局班级名称唯一约束");
  }
  const [newUnique] = await conn.query(
    "SELECT INDEX_NAME FROM information_schema.statistics WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND INDEX_NAME = 'uk_classes_school_name'",
    [config.db.database]
  );
  if (!newUnique.length) {
    try {
      await conn.query("ALTER TABLE classes MODIFY COLUMN name_key VARCHAR(12) NOT NULL");
      await conn.query("ALTER TABLE classes ADD UNIQUE INDEX uk_classes_school_name (school_id, name_key)");
      console.log("[db:init] 已增加学校内班级名称唯一约束");
    } catch (error) {
      // 旧库可能存在仅括号不同的重复名称；先保留可用的普通索引，应用层继续校验。
      console.warn("[db:init] 无法创建学校内唯一索引，将改用普通索引：", error.message);
      const [plain] = await conn.query(
        "SELECT INDEX_NAME FROM information_schema.statistics WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes' AND INDEX_NAME = 'idx_classes_school_name'",
        [config.db.database]
      );
      if (!plain.length) await conn.query("ALTER TABLE classes ADD INDEX idx_classes_school_name (school_id, name_key)");
    }
  }
}

async function main() {
  const schemaPath = path.join(__dirname, "..", "sql", "schema.sql");
  const schema = fs.readFileSync(schemaPath, "utf8");
  const conn = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    multipleStatements: true,
    charset: "utf8mb4",
    ssl: config.db.ssl ? {} : undefined,
    authPlugins: config.db.allowPublicKeyRetrieval
      ? { caching_sha2_password: mysqlCore.authPlugins.caching_sha2_password({ overrideIsSecure: true }) }
      : undefined
  });
  try {
    await conn.query(schema);
    await migrateAccountSchema(conn);
    await migrateClassLimits(conn);
    await migrateHomeworkShare(conn);
    await migratePermanentStorage(conn);
    await migrateSchools(conn);
    await migrateClassNameRules(conn);
    console.log(`[db:init] schema 已应用到 ${config.db.host}:${config.db.port}/${config.db.database}`);
  } finally {
    await conn.end();
  }
}

main().catch((error) => {
  console.error("[db:init] 失败：", error.message);
  console.error("请确认 MySQL Community 已启动，且 backend/.env 数据库配置正确。");
  process.exit(1);
});
