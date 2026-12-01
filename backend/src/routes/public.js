const express = require("express");
const rateLimit = require("express-rate-limit");
const { asyncHandler } = require("../http");

const publicLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "too_many_requests", message: "访问过于频繁，请稍后再试" }
});

function asObject(value) {
  if (typeof value === "string") {
    try { return JSON.parse(value); } catch (_) { return {}; }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function dateKeyInShanghai(date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(date);
}

function buildRange(days = 3) {
  const now = new Date();
  const today = dateKeyInShanghai(now);
  const fromDate = new Date(now.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
  return {
    days,
    from: dateKeyInShanghai(fromDate),
    to: today,
    label: "近三日"
  };
}

function publicHomework(homework) {
  if (!homework || typeof homework !== "object") return null;
  const title = String(homework.title || "").trim();
  if (!title) return null;
  return {
    id: homework.id || "",
    date: String(homework.date || "").slice(0, 10),
    due: String(homework.due || "").slice(0, 10),
    subject: String(homework.subject || "其他").trim() || "其他",
    title,
    minutes: Math.max(0, Number(homework.minutes) || 0),
    created: Number(homework.created) || 0
  };
}

function createPublicRouter({ localMode = false } = {}) {
  const router = express.Router();

  router.get("/classes", publicLimiter, asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (localMode) {
      const { getStore } = require("../local/store");
      let store = null;
      try { store = await getStore(); } catch (_) { store = null; }
      if (!store) return res.json({ classes: [] });
      const cls = await store.getClass();
      if (!cls || cls.status !== "active") return res.json({ classes: [] });
      return res.json({ classes: [{ id: 1, name: cls.name }] });
    }

    const { query } = require("../db");
    const rows = await query(
      "SELECT id, name FROM classes WHERE status = 'active' ORDER BY name ASC, id ASC LIMIT 200"
    );
    res.json({ classes: rows.map((row) => ({ id: Number(row.id), name: row.name })) });
  }));

  router.get("/homework-share/:token", publicLimiter, asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-store");
    const token = String(req.params.token || "").trim();
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) {
      return res.status(404).json({ error: "share_not_found", message: "作业直连无效或已失效" });
    }

    const { query } = require("../db");
    const rows = await query(
      `SELECT c.name, c.status, c.homework_share_created_at, s.payload
         FROM classes c
         LEFT JOIN class_states s ON s.class_id = c.id
        WHERE c.homework_share_token = ? LIMIT 1`,
      [token]
    );
    if (!rows.length || rows[0].status !== "active") {
      return res.status(404).json({ error: "share_not_found", message: "作业直连无效或已失效" });
    }

    const range = buildRange(3);
    const payload = asObject(rows[0].payload);
    const homeworks = (Array.isArray(payload.homeworks) ? payload.homeworks : [])
      .map(publicHomework)
      .filter(Boolean)
      .filter((item) => item.date && item.date >= range.from && item.date <= range.to)
      .sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.created || 0) - (a.created || 0));

    res.json({
      class: { name: rows[0].name },
      range,
      homeworks,
      sharedAt: rows[0].homework_share_created_at
    });
  }));

  router.get("/classes/:classId/homeworks", publicLimiter, asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-store");
    const classId = Number(req.params.classId);
    if (!Number.isInteger(classId) || classId < 1) {
      return res.status(400).json({ error: "invalid_class", message: "班级参数不正确" });
    }

    let cls = null;
    let payload = {};
    if (localMode) {
      if (classId !== 1) return res.status(404).json({ error: "class_not_found", message: "班级不存在" });
      const { getStore } = require("../local/store");
      let store = null;
      try { store = await getStore(); } catch (_) { store = null; }
      if (!store) return res.status(404).json({ error: "class_not_found", message: "本机还没有班级" });
      cls = await store.getClass();
      if (!cls) return res.status(404).json({ error: "class_not_found", message: "班级不存在" });
      const state = await store.getState();
      payload = asObject(state && state.payload);
    } else {
      const { query } = require("../db");
      const rows = await query(
        `SELECT c.id, c.name, c.status, s.payload
           FROM classes c
           LEFT JOIN class_states s ON s.class_id = c.id
          WHERE c.id = ? LIMIT 1`,
        [classId]
      );
      if (!rows.length) return res.status(404).json({ error: "class_not_found", message: "班级不存在" });
      if (rows[0].status !== "active") return res.status(403).json({ error: "class_disabled", message: "该班级已停用" });
      cls = rows[0];
      payload = asObject(rows[0].payload);
    }

    if (!cls || cls.status !== "active") {
      return res.status(403).json({ error: "class_disabled", message: "该班级已停用" });
    }

    const range = buildRange(3);
    const homeworks = (Array.isArray(payload.homeworks) ? payload.homeworks : [])
      .map(publicHomework)
      .filter(Boolean)
      .filter((item) => item.date && item.date >= range.from && item.date <= range.to)
      .sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created || a.subject.localeCompare(b.subject, "zh-CN"));

    res.json({
      class: { id: localMode ? 1 : Number(cls.id), name: cls.name },
      range,
      homeworks
    });
  }));

  return router;
}

module.exports = { createPublicRouter };
