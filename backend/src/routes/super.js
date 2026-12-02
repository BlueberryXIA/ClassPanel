const express = require("express");
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const { query, withTransaction, isDuplicateError } = require("../db");
const { authenticate, requireRole } = require("../auth");
const { asyncHandler } = require("../http");
const { stateSummary, sanitizePayload } = require("../state");
const { classNameKey } = require("../class-name");
const { superClassUpdateSchema, resetPasswordSchema, registrationCodeCreateSchema, schoolCreateSchema, validateBody } = require("../validation");

const router = express.Router();

router.use(authenticate, requireRole("super_admin"));

router.get(
  "/overview",
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT
         (SELECT COUNT(*) FROM classes) AS classes_total,
         (SELECT COUNT(*) FROM classes WHERE status = 'active') AS classes_active,
         (SELECT COUNT(*) FROM classes WHERE status = 'disabled') AS classes_disabled,
         (SELECT COUNT(*) FROM class_admins) AS admins_total,
         (SELECT COUNT(*) FROM class_members) AS members_total,
         (SELECT COUNT(*) FROM access_tokens
           WHERE revoked = 0 AND (expires_at IS NULL OR expires_at > NOW())) AS tokens_active,
         (SELECT COUNT(*) FROM registration_codes
           WHERE revoked = 0 AND (expires_at IS NULL OR expires_at > NOW())
             AND (max_uses = 0 OR used_count < max_uses)) AS registration_codes_active`
    );
    res.json({ stats: rows[0] });
  })
);

router.get(
  "/schools",
  asyncHandler(async (req, res) => {
    const rows = await query("SELECT id, name, created_at FROM schools ORDER BY name ASC, id ASC");
    res.json({
      schools: rows.map((row) => ({
        id: Number(row.id),
        name: row.name,
        createdAt: row.created_at
      }))
    });
  })
);

router.post(
  "/schools",
  validateBody(schoolCreateSchema),
  asyncHandler(async (req, res) => {
    const name = String(req.validated.name || "").trim();
    try {
      const result = await query("INSERT INTO schools (name) VALUES (?)", [name]);
      const rows = await query("SELECT id, name, created_at FROM schools WHERE id = ? LIMIT 1", [result.insertId]);
      res.status(201).json({ school: { id: Number(rows[0].id), name: rows[0].name, createdAt: rows[0].created_at } });
    } catch (error) {
      if (isDuplicateError(error)) {
        return res.status(409).json({ error: "school_exists", message: "该学校已经存在" });
      }
      throw error;
    }
  })
);

router.get(
  "/classes",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || "").trim();
    const params = [];
    let where = "";
    if (q) {
      where = "WHERE c.name LIKE ? OR ca.username LIKE ? OR ca.display_name LIKE ?";
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    const rows = await query(
      `SELECT c.id, c.name, c.status, c.school_id, sc.name AS school_name,
              c.max_students, c.max_teachers, c.permanent_storage, c.created_at, c.updated_at,
              ca.username AS admin_username, ca.display_name AS admin_display_name,
              COALESCE(s.revision, 0) AS revision, s.updated_at AS state_updated_at,
              COALESCE(JSON_LENGTH(s.payload->'$.homeworks'), 0) AS homeworks_count,
              COALESCE(JSON_LENGTH(s.payload->'$.birthdays'), 0) AS students_count,
              COALESCE(JSON_LENGTH(s.payload->'$.teachers'), 0) AS teachers_count,
              COALESCE(JSON_LENGTH(s.payload->'$.leaves'), 0) AS leaves_count,
              COALESCE(JSON_LENGTH(s.payload->'$.messages'), 0) AS messages_count,
              (SELECT COUNT(*) FROM access_tokens t
                WHERE t.class_id = c.id AND t.revoked = 0
                  AND (t.expires_at IS NULL OR t.expires_at > NOW())) AS active_tokens
         FROM classes c
         LEFT JOIN schools sc ON sc.id = c.school_id
         LEFT JOIN class_admins ca ON ca.class_id = c.id AND ca.is_main = 1
         LEFT JOIN class_states s ON s.class_id = c.id
         ${where}
         ORDER BY c.created_at DESC, c.id DESC
         LIMIT 500`,
      params
    );
    res.json({ classes: rows });
  })
);

function codeStatus(row) {
  const now = Date.now();
  if (row.revoked) return "revoked";
  if (row.expires_at && new Date(row.expires_at).getTime() <= now) return "expired";
  if (Number(row.max_uses) > 0 && Number(row.used_count) >= Number(row.max_uses)) return "used_up";
  return "active";
}

router.get(
  "/registration-codes",
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT rc.id, rc.code, rc.note, rc.max_uses, rc.used_count, rc.expires_at,
              rc.revoked, rc.created_at, rc.last_used_at, rc.school_id,
              sc.name AS school_name, sa.username AS created_by_username
         FROM registration_codes rc
         LEFT JOIN schools sc ON sc.id = rc.school_id
         LEFT JOIN super_admins sa ON sa.id = rc.created_by
        ORDER BY rc.created_at DESC, rc.id DESC
        LIMIT 300`
    );
    res.json({
      codes: rows.map((row) => ({
        id: Number(row.id),
        code: row.code,
        note: row.note || "",
        school: row.school_id ? { id: Number(row.school_id), name: row.school_name || "" } : null,
        maxUses: Number(row.max_uses),
        usedCount: Number(row.used_count),
        remaining: Number(row.max_uses) === 0 ? null : Math.max(0, Number(row.max_uses) - Number(row.used_count)),
        expiresAt: row.expires_at,
        permanent: !row.expires_at,
        revoked: !!row.revoked,
        status: codeStatus(row),
        createdAt: row.created_at,
        lastUsedAt: row.last_used_at,
        createdBy: row.created_by_username || ""
      }))
    });
  })
);

router.post(
  "/registration-codes",
  validateBody(registrationCodeCreateSchema),
  asyncHandler(async (req, res) => {
    const { note } = req.validated;
    const schoolId = Number(req.validated.schoolId);
    const schools = await query("SELECT id, name FROM schools WHERE id = ? LIMIT 1", [schoolId]);
    if (!schools.length) return res.status(400).json({ error: "invalid_school", message: "请选择有效的学校" });
    const maxUses = Number(req.validated.maxUses);
    if (!Number.isInteger(maxUses) || maxUses < 0 || maxUses > 1000) {
      return res.status(400).json({ error: "validation_error", message: "可用次数需为 0-1000，0 表示不限次数" });
    }
    const raw = req.validated.expiresInDays;
    let days = null;
    if (raw !== null && raw !== undefined && String(raw) !== "" && Number(raw) !== 0) {
      days = Number(raw);
      if (!Number.isInteger(days) || days < 1 || days > 3650) {
        return res.status(400).json({ error: "validation_error", message: "有效期需为 1-3650 天，或选择永久" });
      }
    }
    const expiresAt = days ? new Date(Date.now() + days * 24 * 60 * 60 * 1000) : null;
    const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    let inserted = null;
    for (let attempt = 0; attempt < 8 && !inserted; attempt += 1) {
      let code = "";
      const bytes = crypto.randomBytes(16);
      for (let i = 0; i < 16; i += 1) code += alphabet[bytes[i] % alphabet.length];
      try {
        const result = await query(
          `INSERT INTO registration_codes (code, note, school_id, max_uses, expires_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [code, note || "", schoolId, maxUses, expiresAt, req.auth.superId]
        );
        inserted = { id: result.insertId, code };
      } catch (error) {
        if (!isDuplicateError(error)) throw error;
      }
    }
    if (!inserted) return res.status(500).json({ error: "code_generation_failed", message: "注册码生成失败，请重试" });
    const rows = await query(
      `SELECT rc.id, rc.code, rc.note, rc.max_uses, rc.used_count, rc.expires_at,
              rc.revoked, rc.created_at, rc.last_used_at, rc.school_id,
              sc.name AS school_name, sa.username AS created_by_username
         FROM registration_codes rc
         LEFT JOIN schools sc ON sc.id = rc.school_id
         LEFT JOIN super_admins sa ON sa.id = rc.created_by
        WHERE rc.id = ? LIMIT 1`,
      [inserted.id]
    );
    const row = rows[0];
    res.status(201).json({
      code: {
        id: Number(row.id),
        code: row.code,
        note: row.note || "",
        school: row.school_id ? { id: Number(row.school_id), name: row.school_name || "" } : null,
        maxUses: Number(row.max_uses),
        usedCount: Number(row.used_count),
        remaining: Number(row.max_uses) === 0 ? null : Math.max(0, Number(row.max_uses) - Number(row.used_count)),
        expiresAt: row.expires_at,
        permanent: !row.expires_at,
        revoked: false,
        status: "active",
        createdAt: row.created_at,
        lastUsedAt: row.last_used_at,
        createdBy: row.created_by_username || ""
      }
    });
  })
);

router.delete(
  "/registration-codes/:codeId",
  asyncHandler(async (req, res) => {
    const result = await query(
      "UPDATE registration_codes SET revoked = 1 WHERE id = ?",
      [req.params.codeId]
    );
    if (!result.affectedRows) return res.status(404).json({ error: "code_not_found", message: "注册码不存在" });
    res.status(204).end();
  })
);

router.get(
  "/classes/:classId",
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT c.id, c.name, c.status, c.school_id, sc.name AS school_name,
              c.max_students, c.max_teachers, c.permanent_storage, c.created_at, c.updated_at,
              ca.id AS admin_id, ca.username AS admin_username,
              ca.display_name AS admin_display_name, ca.created_at AS admin_created_at,
              ca.last_login_at AS admin_last_login_at,
              s.payload, s.revision, s.updated_at AS state_updated_at
         FROM classes c
         LEFT JOIN schools sc ON sc.id = c.school_id
         LEFT JOIN class_admins ca ON ca.class_id = c.id AND ca.is_main = 1
         LEFT JOIN class_states s ON s.class_id = c.id
        WHERE c.id = ? LIMIT 1`,
      [req.params.classId]
    );
    if (!rows.length) return res.status(404).json({ error: "class_not_found", message: "班级不存在" });
    const row = rows[0];
    const tokens = await query(
      `SELECT id, label, expires_at, revoked, created_at, last_used_at
         FROM access_tokens WHERE class_id = ? ORDER BY created_at DESC, id DESC LIMIT 100`,
      [req.params.classId]
    );
    const payload = sanitizePayload(row.payload || {});
    const settings = payload.settings || {};
    res.json({
      class: {
        id: Number(row.id),
        name: row.name,
        status: row.status,
        schoolId: row.school_id ? Number(row.school_id) : null,
        schoolName: row.school_name || "",
        maxStudents: Number(row.max_students == null ? 60 : row.max_students),
        maxTeachers: Number(row.max_teachers == null ? 15 : row.max_teachers),
        permanentStorage: !!row.permanent_storage,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      },
      admin: row.admin_id
        ? {
            id: Number(row.admin_id),
            username: row.admin_username,
            displayName: row.admin_display_name,
            createdAt: row.admin_created_at,
            lastLoginAt: row.admin_last_login_at
          }
        : null,
      revision: Number(row.revision || 0),
      stateUpdatedAt: row.state_updated_at,
      summary: stateSummary(payload),
      settings: {
        className: settings.className || row.name,
        examDate: settings.examDate || "",
        classSize: settings.classSize || 0,
        homeSubjects: settings.homeSubjects || [],
        guestPerms: settings.guestPerms || {}
      },
      tokens: tokens.map((token) => ({
        id: Number(token.id),
        label: token.label || "",
        expiresAt: token.expires_at,
        permanent: !token.expires_at,
        revoked: !!token.revoked,
        expired: !!token.expires_at && new Date(token.expires_at).getTime() <= Date.now(),
        createdAt: token.created_at,
        lastUsedAt: token.last_used_at
      }))
    });
  })
);

router.patch(
  "/classes/:classId",
  validateBody(superClassUpdateSchema),
  asyncHandler(async (req, res) => {
    const { name, status, maxStudents, maxTeachers, permanentStorage } = req.validated;
    try {
      await withTransaction(async (conn) => {
        const [classRows] = await conn.execute("SELECT school_id FROM classes WHERE id = ? FOR UPDATE", [req.params.classId]);
        if (!classRows.length) {
          const error = new Error("class_not_found");
          error.status = 404;
          throw error;
        }
        const classRow = classRows[0];
        const updates = [];
        const params = [];
        if (name !== undefined) {
          const nameKey = classNameKey(name);
          const [duplicate] = await conn.execute(
            "SELECT id FROM classes WHERE school_id <=> ? AND name_key = ? AND id <> ? LIMIT 1",
            [classRow.school_id || null, nameKey, req.params.classId]
          );
          if (duplicate.length) {
            const error = new Error("class_name_exists");
            error.status = 409;
            throw error;
          }
          updates.push("name = ?, name_key = ?");
          params.push(name, nameKey);
        }
        if (status !== undefined) {
          updates.push("status = ?");
          params.push(status);
        }
        if (maxStudents !== undefined) {
          updates.push("max_students = ?");
          params.push(maxStudents);
        }
        if (maxTeachers !== undefined) {
          updates.push("max_teachers = ?");
          params.push(maxTeachers);
        }
        if (permanentStorage !== undefined) {
          updates.push("permanent_storage = ?");
          params.push(permanentStorage ? 1 : 0);
        }
        params.push(req.params.classId);
        const [result] = await conn.execute(`UPDATE classes SET ${updates.join(", ")} WHERE id = ?`, params);
        if (!result.affectedRows) {
          const error = new Error("class_not_found");
          error.status = 404;
          throw error;
        }
        if (name !== undefined) {
          await conn.execute(
            "UPDATE class_states SET payload = JSON_SET(payload, '$.settings.className', ?) WHERE class_id = ?",
            [name, req.params.classId]
          );
        }
      });
    } catch (error) {
      if (error.status === 404) return res.status(404).json({ error: "class_not_found", message: "班级不存在" });
      if (error.status === 409 || (error && error.message === "class_name_exists")) {
        return res.status(409).json({ error: "class_name_exists", message: "同一学校内班级名称不能重复" });
      }
      if (isDuplicateError(error)) {
        return res.status(409).json({ error: "class_name_exists", message: "同一学校内班级名称不能重复" });
      }
      throw error;
    }
    res.json({ ok: true });
  })
);

router.post(
  "/classes/:classId/reset-admin-password",
  validateBody(resetPasswordSchema),
  asyncHandler(async (req, res) => {
    const hash = await bcrypt.hash(req.validated.password, 10);
    const result = await query("UPDATE class_admins SET password_hash = ? WHERE class_id = ? AND is_main = 1", [
      hash,
      req.params.classId
    ]);
    if (!result.affectedRows) {
      return res.status(404).json({ error: "admin_not_found", message: "该班级还没有管理员账号" });
    }
    res.json({ ok: true });
  })
);

router.delete(
  "/classes/:classId",
  asyncHandler(async (req, res) => {
    const result = await query("DELETE FROM classes WHERE id = ?", [req.params.classId]);
    if (!result.affectedRows) return res.status(404).json({ error: "class_not_found", message: "班级不存在" });
    res.status(204).end();
  })
);

module.exports = router;
