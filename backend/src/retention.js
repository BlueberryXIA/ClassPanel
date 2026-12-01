const DEFAULT_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function shanghaiDateKey(date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(date);
}

function cutoffDateKey(days = DEFAULT_RETENTION_DAYS, now = new Date()) {
  return shanghaiDateKey(new Date(now.getTime() - days * DAY_MS));
}

function keepDate(value, cutoff) {
  const date = String(value || "").slice(0, 10);
  // 没有日期或日期格式异常的数据不自动删除，避免误删。
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return true;
  return date >= cutoff;
}

function keepTimestamp(value, cutoffMs) {
  const timestamp = Number(value);
  if (!timestamp || !Number.isFinite(timestamp)) return true;
  return timestamp >= cutoffMs;
}

function pruneArray(list, cutoff, dateFields) {
  if (!Array.isArray(list)) return { list: [], removed: 0 };
  const next = list.filter((item) => {
    if (!item || typeof item !== "object") return false;
    return dateFields.some((field) => keepDate(item[field], cutoff));
  });
  return { list: next, removed: list.length - next.length };
}

function prunePayload(input, { permanent = false, days = DEFAULT_RETENTION_DAYS, now = new Date() } = {}) {
  if (permanent) return { payload: input, removed: 0, cutoff: "" };
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { payload: input, removed: 0, cutoff: "" };
  }

  const payload = JSON.parse(JSON.stringify(input));
  const cutoff = cutoffDateKey(days, now);
  const cutoffMs = now.getTime() - days * DAY_MS;
  let removed = 0;

  for (const key of ["homeworks", "leaves", "reminders", "messages"]) {
    const result = pruneArray(payload[key], cutoff, ["date"]);
    if (result.removed) removed += result.removed;
    payload[key] = result.list;
  }

  if (Array.isArray(payload.swaps)) {
    const result = pruneArray(payload.swaps, cutoff, ["dateA", "dateB"]);
    if (result.removed) removed += result.removed;
    payload.swaps = result.list;
  }

  if (Array.isArray(payload.notifications)) {
    const next = payload.notifications.filter((item) => !item || keepTimestamp(item.createdAt, cutoffMs));
    removed += payload.notifications.length - next.length;
    payload.notifications = next;
  }

  // 已解决的反馈可以清理；未解决的保留，避免丢失待处理问题。
  if (Array.isArray(payload.issues)) {
    const next = payload.issues.filter((item) => {
      if (!item || typeof item !== "object") return false;
      if (!item.resolved) return true;
      return keepTimestamp(item.createdAt, cutoffMs);
    });
    removed += payload.issues.length - next.length;
    payload.issues = next;
  }

  for (const key of ["expected", "archive"]) {
    if (!payload[key] || typeof payload[key] !== "object" || Array.isArray(payload[key])) continue;
    for (const date of Object.keys(payload[key])) {
      if (!keepDate(date, cutoff)) {
        delete payload[key][date];
        removed += 1;
      }
    }
  }

  return { payload, removed, cutoff };
}

async function pruneAllExpiredClassStates(query, { days = DEFAULT_RETENTION_DAYS, now = new Date() } = {}) {
  const rows = await query(
    `SELECT c.id, c.permanent_storage, s.payload
       FROM classes c
       JOIN class_states s ON s.class_id = c.id
      WHERE c.permanent_storage = 0`
  );
  let changed = 0;
  for (const row of rows) {
    try {
      const parsed = typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload;
      const result = prunePayload(parsed, { permanent: false, days, now });
      if (!result.removed) continue;
      await query(
        "UPDATE class_states SET payload = CAST(? AS JSON), revision = revision + 1 WHERE class_id = ?",
        [JSON.stringify(result.payload), row.id]
      );
      changed += 1;
    } catch (error) {
      console.error("[retention] 清理班级失败", row.id, error.message);
    }
  }
  return changed;
}

function startRetentionWorker(query, { days = DEFAULT_RETENTION_DAYS } = {}) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const changed = await pruneAllExpiredClassStates(query, { days });
      if (changed) console.log(`[retention] 已清理 ${changed} 个班级的过期数据（保留 ${days} 天）`);
    } catch (error) {
      console.error("[retention] 定时清理失败：", error.message);
    } finally {
      running = false;
    }
  };
  const first = setTimeout(run, 8000);
  const timer = setInterval(run, 6 * 60 * 60 * 1000);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

module.exports = {
  DEFAULT_RETENTION_DAYS,
  cutoffDateKey,
  prunePayload,
  pruneAllExpiredClassStates,
  startRetentionWorker
};
