const $ = (id) => document.getElementById(id);
const desktop = window.classNest;

const SUBJECTS = ["语文", "数学", "英语", "历史", "物理", "化学", "生物", "地理", "政治", "其他"];
const SUBJECT_COLORS = {
  语文: "#ff9a76", 数学: "#5b9bd5", 英语: "#f0b34a", 历史: "#b08a6d",
  物理: "#8d7bd8", 化学: "#58b89b", 生物: "#7fbf5f", 地理: "#5bb7c9",
  政治: "#d58ba4", 其他: "#a99a91"
};

const state = {
  server: "",
  accessToken: "",
  jwt: "",
  classId: null,
  className: "",
  schoolName: "",
  payload: null,
  pollBusy: false,
  ws: null,
  wsRetryTimer: null,
  wsRetryDelay: 2000,
  wsHeartbeat: null,
  wsStopped: true,
  notificationsInitialized: false,
  dismissedNotifications: new Set(),
  notifiedNotifications: new Set(),
  pendingNotifications: [],
  notificationTimer: null,
  lastSync: 0,
  lastError: "",
  updateStatus: null
};

function normalizeServer(value) {
  let raw = String(value || "").trim();
  if (!raw) return "";
  if (!/^https?:\/\//i.test(raw)) raw = "http://" + raw;
  raw = raw.replace(/\/+$/, "");
  if (/\/api$/i.test(raw)) raw = raw.slice(0, -4).replace(/\/+$/, "");
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.origin + u.pathname.replace(/\/+$/, "");
  } catch (_) {
    return "";
  }
}

function todayStr() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function dateText(d) {
  const week = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  return d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日 · " + week[d.getDay()];
}

function clockText(d) {
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((v) => String(v).padStart(2, "0")).join(":");
}

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function setLoginError(message) {
  $("loginError").textContent = message || "";
}

function setBusy(button, busy, label) {
  if (!button) return;
  button.disabled = !!busy;
  if (label) button.textContent = label;
}

function setConnection(ok, text) {
  const el = $("connection");
  el.className = "connection " + (ok ? "ok" : "bad");
  el.querySelector("span").textContent = text;
}

function showLogin() {
  stopRealtime();
  $("display").hidden = true;
  $("login").hidden = false;
  $("server").value = state.server || $("server").value;
  $("token").value = state.accessToken || $("token").value;
  setBusy($("loginBtn"), false, "进入全屏总览");
}

function showDisplay() {
  $("login").hidden = true;
  $("display").hidden = false;
}

function notificationStorageKey(kind) {
  return "classnest_" + kind + "_" + (state.server || "") + "_" + (state.classId || "");
}

function loadIdSet(kind) {
  try {
    const raw = localStorage.getItem(notificationStorageKey(kind));
    const list = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.filter((x) => typeof x === "string") : []);
  } catch (_) {
    return new Set();
  }
}

function saveIdSet(kind, values) {
  try {
    localStorage.setItem(notificationStorageKey(kind), JSON.stringify([...values].slice(-300)));
  } catch (_) { /* ignore */ }
}

function initNotificationState() {
  state.dismissedNotifications = loadIdSet("dismissed_notifications");
  state.notifiedNotifications = loadIdSet("notified_notifications");
  state.pendingNotifications = loadPendingNotifications();
  const list = state.payload && Array.isArray(state.payload.notifications) ? state.payload.notifications : [];
  list.forEach((n) => { if (n && n.id) state.notifiedNotifications.add(n.id); });
  saveIdSet("notified_notifications", state.notifiedNotifications);
  state.notificationsInitialized = true;
  schedulePendingNotifications();
}

function loadPendingNotifications() {
  try {
    const raw = localStorage.getItem(notificationStorageKey("pending_notifications"));
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((item) => item && item.id) : [];
  } catch (_) {
    return [];
  }
}

function savePendingNotifications() {
  try {
    localStorage.setItem(notificationStorageKey("pending_notifications"), JSON.stringify(state.pendingNotifications.slice(-100)));
  } catch (_) { /* ignore */ }
}

function isQuietTimetableKind(kind) {
  return kind === "course" || kind === "selfstudy" || kind === "lunch";
}

function currentTimetableQuiet() {
  if (!state.payload) return { quiet: false };
  const now = new Date();
  const jsDay = now.getDay();
  const weekday = jsDay === 0 ? 7 : jsDay;
  const week = buildWeek(state.payload);
  const day = week.find((item) => item.weekday === weekday);
  if (!day || !day.slots.length) return { quiet: false };
  const minutes = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const slot = day.slots.find((item) => {
    const start = timeToMinutes(item.start);
    const end = timeToMinutes(item.end);
    return start < end && minutes >= start && minutes < end;
  });
  if (!slot || !isQuietTimetableKind(slot.kind)) return { quiet: false };
  const end = timeToMinutes(slot.end);
  return { quiet: true, untilMinutes: end, currentMinutes: minutes, slot };
}

function clearNotificationTimer() {
  if (state.notificationTimer) clearTimeout(state.notificationTimer);
  state.notificationTimer = null;
}

function flushPendingNotifications() {
  if (!state.notificationsInitialized) return;
  const current = state.payload && Array.isArray(state.payload.notifications) ? state.payload.notifications : [];
  const ids = new Set(current.map((item) => item && item.id).filter(Boolean));
  const pending = state.pendingNotifications.filter((item) => ids.has(item.id) && !state.dismissedNotifications.has(item.id));
  state.pendingNotifications = [];
  savePendingNotifications();
  clearNotificationTimer();
  if (!desktop || typeof desktop.showNotification !== "function") return;
  pending.forEach((item) => {
    desktop.showNotification({
      title: item.title || "通知",
      body: item.body || "",
      id: item.id
    }).catch(() => {});
  });
}

function schedulePendingNotifications() {
  clearNotificationTimer();
  if (!state.notificationsInitialized || !state.pendingNotifications.length) return;
  const status = currentTimetableQuiet();
  if (!status.quiet) {
    flushPendingNotifications();
    return;
  }
  const remaining = (status.untilMinutes - status.currentMinutes) * 60 * 1000;
  state.notificationTimer = setTimeout(() => {
    state.notificationTimer = null;
    schedulePendingNotifications();
  }, Math.max(1000, remaining + 350));
}

function queueNotificationForLater(notice) {
  if (!notice || !notice.id) return;
  if (state.pendingNotifications.some((item) => item.id === notice.id)) return;
  state.pendingNotifications.push({
    id: notice.id,
    title: notice.title || "通知",
    body: notice.content || "",
    queuedAt: Date.now()
  });
  savePendingNotifications();
  schedulePendingNotifications();
}

function notifyNewNotifications() {
  if (!state.notificationsInitialized) {
    initNotificationState();
    return;
  }
  const list = state.payload && Array.isArray(state.payload.notifications) ? state.payload.notifications : [];
  let changed = false;
  list.forEach((n) => {
    if (!n || !n.id || state.notifiedNotifications.has(n.id)) return;
    state.notifiedNotifications.add(n.id);
    changed = true;
    if (state.dismissedNotifications.has(n.id)) return;
    if (currentTimetableQuiet().quiet) {
      queueNotificationForLater(n);
    } else if (desktop && typeof desktop.showNotification === "function") {
      desktop.showNotification({ title: n.title || "通知", body: n.content || "", id: n.id }).catch(() => {});
    }
  });
  if (changed) saveIdSet("notified_notifications", state.notifiedNotifications);
}

function renderNotifications() {
  const root = $("notificationList");
  root.replaceChildren();
  const list = (state.payload && Array.isArray(state.payload.notifications) ? state.payload.notifications : [])
    .filter((n) => n && n.id && !state.dismissedNotifications.has(n.id))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (!list.length) {
    root.hidden = true;
    return;
  }
  root.hidden = false;
  list.forEach((notice) => {
    const row = make("div", "notification-item");
    const main = make("div", "notification-main");
    main.append(make("div", "notification-title", notice.title || "通知"));
    main.append(make("div", "notification-content", notice.content || ""));
    main.append(make("div", "notification-time", new Date(notice.createdAt || Date.now()).toLocaleString("zh-CN", { hour12: false })));
    const check = make("button", "notification-check", "✓");
    check.type = "button";
    check.title = "关闭这条通知";
    check.setAttribute("aria-label", "关闭这条通知");
    check.addEventListener("click", () => {
      state.dismissedNotifications.add(notice.id);
      saveIdSet("dismissed_notifications", state.dismissedNotifications);
      renderNotifications();
    });
    row.append(main, check);
    root.append(row);
  });
}

function cacheKey() {
  return "classnest_bigscreen_state_" + (state.server || "") + "_" + (state.classId || "");
}

function loadCachedState() {
  try {
    const raw = localStorage.getItem(cacheKey());
    if (raw) state.payload = JSON.parse(raw);
  } catch (_) { /* ignore */ }
}

function saveCachedState() {
  try {
    if (state.payload) localStorage.setItem(cacheKey(), JSON.stringify(state.payload));
  } catch (_) { /* ignore */ }
}

async function loginWithToken({ silent = false } = {}) {
  if (!desktop) {
    setLoginError("当前不是桌面客户端环境，无法连接班级服务器。");
    return false;
  }
  const server = normalizeServer($("server").value);
  const token = String($("token").value || "").trim();
  if (!server) { setLoginError("请填写正确的服务器地址，例如 http://192.168.1.10:3001"); return false; }
  if (!token) { setLoginError("请填写班级令牌"); return false; }
  if (!$("agreeCheckbox").checked) {
    setLoginError("请先阅读并同意用户协议");
    $("agreementModal").hidden = false;
    return false;
  }
  setLoginError("");
  setBusy($("loginBtn"), true, "正在连接…");
  try {
    const result = await desktop.apiRequest({
      server,
      path: "/api/auth/token",
      method: "POST",
      body: { accessToken: token }
    });
    if (!result.ok) {
      const msg = result.data && (result.data.message || result.data.error) || result.error || "登录失败";
      throw new Error(msg);
    }
    const data = result.data || {};
    if (data.role !== "class_display" || !data.token || !data.class) {
      throw new Error("服务器返回的令牌身份不正确");
    }
    state.server = server;
    state.accessToken = token;
    state.jwt = data.token;
    state.classId = data.class.id;
    state.className = data.class.name || "班级";
    state.schoolName = data.class.schoolName || "";
    state.lastError = "";
    await desktop.saveConfig({ server, token });
    loadCachedState();
    if (state.payload) {
      render();
      publishTimetable().catch(() => {});
    }
    await refreshState(false);
    initNotificationState();
    showDisplay();
    startRealtime();
    return true;
  } catch (error) {
    const message = String((error && error.message) || error || "登录失败");
    setLoginError(message);
    if (!silent) showLogin();
    return false;
  } finally {
    setBusy($("loginBtn"), false, "进入全屏总览");
  }
}

async function reauth() {
  const result = await desktop.apiRequest({
    server: state.server,
    path: "/api/auth/token",
    method: "POST",
    body: { accessToken: state.accessToken }
  });
  if (!result.ok || !result.data || !result.data.token) throw new Error("令牌已失效，请重新登录");
  state.jwt = result.data.token;
  if (result.data.class && result.data.class.name) state.className = result.data.class.name;
  if (result.data.class && typeof result.data.class.schoolName === "string") state.schoolName = result.data.class.schoolName;
}

async function refreshState(background = false) {
  if (!desktop || !state.jwt || !state.classId || state.pollBusy) return;
  state.pollBusy = true;
  try {
    const result = await desktop.apiRequest({
      server: state.server,
      path: "/api/classes/" + state.classId + "/state",
      token: state.jwt
    });
    if (result.status === 401) {
      await reauth();
      state.pollBusy = false;
      return refreshState(background);
    }
    if (!result.ok) {
      const msg = result.data && (result.data.message || result.data.error) || result.error || "读取班级数据失败";
      throw new Error(msg);
    }
    state.payload = (result.data && result.data.payload) || {};
    state.lastSync = Date.now();
    state.lastError = "";
    setConnection(true, "已连接");
    saveCachedState();
    render();
    publishTimetable().catch(() => {});
  } catch (error) {
    state.lastError = String((error && error.message) || error);
    setConnection(false, background ? "连接中断，使用缓存" : "连接失败");
    if (!background) setLoginError(state.lastError);
    if (state.payload) render();
  } finally {
    state.pollBusy = false;
  }
}

function realtimeUrl() {
  const wsBase = (state.server || "").replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
  if (!wsBase || !state.jwt || !state.classId) return "";
  return wsBase + "/api/ws?token=" + encodeURIComponent(state.jwt) + "&classId=" + encodeURIComponent(state.classId);
}

function stopWsHeartbeat() {
  if (state.wsHeartbeat) clearInterval(state.wsHeartbeat);
  state.wsHeartbeat = null;
}

function startWsHeartbeat(ws) {
  stopWsHeartbeat();
  state.wsHeartbeat = setInterval(() => {
    if (state.ws === ws && ws.readyState === WebSocket.OPEN) {
      try { ws.send("ping"); } catch (_) { /* ignore */ }
    }
  }, 25000);
}

function applyRealtimeState(data) {
  if (!data || !data.payload) return;
  state.payload = data.payload;
  state.lastSync = data.updatedAt ? new Date(data.updatedAt).getTime() : Date.now();
  state.lastError = "";
  setConnection(true, "实时已连接");
  saveCachedState();
  render();
  notifyNewNotifications();
  publishTimetable().catch(() => {});
}

function scheduleRealtimeReconnect() {
  if (state.wsStopped || !state.jwt || !state.classId) return;
  if (state.wsRetryTimer) clearTimeout(state.wsRetryTimer);
  const delay = state.wsRetryDelay;
  state.wsRetryDelay = Math.min(state.wsRetryDelay * 2, 30000);
  state.wsRetryTimer = setTimeout(async () => {
    state.wsRetryTimer = null;
    if (state.wsStopped || !state.jwt) return;
    try { await refreshState(true); } catch (_) { /* ignore */ }
    startRealtime();
  }, delay);
}

function startRealtime() {
  stopRealtime();
  state.wsStopped = false;
  const url = realtimeUrl();
  if (!url || typeof WebSocket === "undefined") {
    setConnection(false, "实时连接不可用");
    return;
  }
  let ws;
  try {
    ws = new WebSocket(url);
  } catch (_) {
    setConnection(false, "实时连接失败，重连中…");
    scheduleRealtimeReconnect();
    return;
  }
  state.ws = ws;
  setConnection(false, "实时连接中…");

  ws.addEventListener("open", () => {
    if (state.ws !== ws) return;
    state.wsRetryDelay = 2000;
    setConnection(true, "实时已连接");
    startWsHeartbeat(ws);
    refreshState(true).then(() => {
      if (state.ws === ws) setConnection(true, "实时已连接");
    }).catch(() => {});
  });

  ws.addEventListener("message", (event) => {
    if (state.ws !== ws) return;
    let data;
    try { data = JSON.parse(event.data); } catch (_) { return; }
    if (data.type === "state") {
      applyRealtimeState(data);
    } else if (data.type === "ready") {
      setConnection(true, "实时已连接");
    }
  });

  ws.addEventListener("close", () => {
    if (state.ws !== ws) return;
    state.ws = null;
    stopWsHeartbeat();
    if (state.wsStopped) return;
    setConnection(false, "实时连接断开，重连中…");
    scheduleRealtimeReconnect();
  });

  ws.addEventListener("error", () => {
    // close 事件会统一触发重连。
  });
}

function stopRealtime() {
  state.wsStopped = true;
  if (state.wsRetryTimer) clearTimeout(state.wsRetryTimer);
  state.wsRetryTimer = null;
  stopWsHeartbeat();
  const ws = state.ws;
  state.ws = null;
  if (ws) {
    try { ws.close(); } catch (_) { /* ignore */ }
  }
}

const WEEKDAY_LABELS = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

function timeToMinutes(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || ""));
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

function buildWeek(payload) {
  const subjects = Array.isArray(payload.subjects) ? payload.subjects : [];
  const templates = Array.isArray(payload.timetableTemplates) ? payload.timetableTemplates : [];
  const weekTemplates = payload.weekTemplates || {};
  const daySchedules = payload.daySchedules || {};
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const templateMap = new Map(templates.map((t) => [t.id, t]));
  const today = new Date();
  const week = [];
  for (let weekday = 1; weekday <= 7; weekday += 1) {
    const jsDay = weekday % 7;
    const candidates = Object.keys(daySchedules)
      .map((date) => ({ date, data: daySchedules[date] }))
      .filter((item) => {
        const d = new Date(item.date + "T00:00:00");
        return !isNaN(d.getTime()) && d.getDay() === jsDay;
      })
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const schedule = candidates.length ? candidates[candidates.length - 1] : null;
    const templateId = (schedule && schedule.data && schedule.data.templateId) || weekTemplates[String(weekday)] || "";
    const template = templateMap.get(templateId) || null;
    const courses = (schedule && schedule.data && schedule.data.courses) || {};
    const slots = template && Array.isArray(template.slots)
      ? template.slots.slice().sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start)).map((slot) => {
          const kind = ["course", "selfstudy", "break", "lunch"].includes(slot.type) ? slot.type : "course";
          let subject = "";
          let teacher = "";
          let label = slot.label || "";
          if (kind === "course") {
            const selected = subjectMap.get(courses[slot.id]);
            if (selected) {
              subject = selected.name || "";
              teacher = selected.teacher || "";
            }
          } else if (kind === "selfstudy") {
            subject = "自习";
          } else if (kind === "lunch") {
            label = label || "午休";
          } else if (kind === "break") {
            label = label || "课间";
          }
          return {
            start: slot.start || "",
            end: slot.end || "",
            kind,
            subject,
            teacher,
            label
          };
        }).filter((slot) => slot.start && slot.end)
      : [];
    week.push({
      weekday,
      label: WEEKDAY_LABELS[weekday],
      templateId,
      templateName: template ? template.name || "" : "",
      slots
    });
  }
  return week;
}

async function publishTimetable() {
  if (!desktop || !state.payload) return;
  const week = buildWeek(state.payload);
  const updatedAt = new Date(state.lastSync || Date.now()).toISOString();
  await desktop.publishTimetable({
    className: (state.payload.settings && state.payload.settings.className) || state.className || "班级",
    classId: state.classId,
    updatedAt,
    week
  });
}

function renderHeader() {
  const payload = state.payload || {};
  const name = (payload.settings && payload.settings.className) || state.className || "班级";
  $("className").textContent = name;
  $("schoolName").textContent = state.schoolName || "";
  document.title = name + (state.schoolName ? " · " + state.schoolName : "") + " · 班级小窝大屏";
  $("statusBar").textContent = state.lastSync
    ? "最近同步 " + new Date(state.lastSync).toLocaleTimeString("zh-CN", { hour12: false }) + (state.lastError ? " · " + state.lastError : "")
    : "正在读取班级数据…";
}

function renderHomeworkImages(list) {
  const root = $("homeworkImages");
  root.replaceChildren();
  const images = [];
  const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((hw) => {
    (Array.isArray(hw.images) ? hw.images : []).forEach((src) => {
      if (!src || seen.has(src)) return;
      seen.add(src);
      images.push({ src, subject: hw.subject || "作业" });
    });
  });
  if (!images.length) {
    root.hidden = true;
    return;
  }
  root.hidden = false;
  images.forEach((item) => {
    const frame = make("div", "homework-image-frame");
    const img = document.createElement("img");
    img.src = item.src;
    img.alt = item.subject + "作业图片";
    img.loading = "lazy";
    frame.append(img);
    root.append(frame);
  });
}

let homeworkFitFrame = null;

function scheduleHomeworkFit() {
  if (homeworkFitFrame) cancelAnimationFrame(homeworkFitFrame);
  homeworkFitFrame = requestAnimationFrame(() => {
    homeworkFitFrame = null;
    fitHomeworks();
  });
}

function applyHomeworkScale(root, font, gap, pad, twoColumns) {
  root.style.setProperty("--hw-font", String(font));
  root.style.setProperty("--hw-gap", String(gap));
  root.style.setProperty("--hw-pad", String(pad));
  root.classList.toggle("two-col", !!twoColumns);
  // Force layout before measuring.
  void root.offsetHeight;
}

function homeworkOverflows(root) {
  return root.scrollHeight > root.clientHeight + 2 || root.scrollWidth > root.clientWidth + 2;
}

/**
 * 作业区不滚动：
 * 1. 先压缩行距/内边距；
 * 2. 再缩小字体；
 * 3. 仍放不下时切换双列；
 * 4. 双列下再次按行距、字体压缩，直到找到可完整显示的级别。
 */
function fitHomeworks() {
  const root = $("homeworkList");
  if (!root || root.querySelector(".empty")) {
    if (root) {
      root.classList.remove("two-col");
      root.style.removeProperty("--hw-font");
      root.style.removeProperty("--hw-gap");
      root.style.removeProperty("--hw-pad");
    }
    return;
  }
  root.style.visibility = "hidden";
  root.classList.remove("two-col");
  root.style.removeProperty("--hw-font");
  root.style.removeProperty("--hw-gap");
  root.style.removeProperty("--hw-pad");

  const spacingLevels = [1, 0.82, 0.68, 0.56];
  const singleFontLevels = [1, 0.95, 0.9, 0.85, 0.8];
  const twoColumnFontLevels = [1, 0.95, 0.9, 0.85, 0.8, 0.76, 0.72, 0.68];
  const twoColumnSpacingLevels = [0.82, 0.68, 0.56];

  // 单列：优先保持字号，只压缩行距和内边距。
  for (const spacing of spacingLevels) {
    applyHomeworkScale(root, 1, spacing, spacing, false);
    if (!homeworkOverflows(root)) { root.style.visibility = ""; return; }
  }
  // 单列：行距已经压到最小，再逐步缩小字体。
  for (const font of singleFontLevels.slice(1)) {
    applyHomeworkScale(root, font, spacingLevels[spacingLevels.length - 1], spacingLevels[spacingLevels.length - 1], false);
    if (!homeworkOverflows(root)) { root.style.visibility = ""; return; }
  }
  // 双列：先尝试更大字号，利用横向空间；再压缩行距和字体。
  for (const font of twoColumnFontLevels) {
    for (const spacing of twoColumnSpacingLevels) {
      applyHomeworkScale(root, font, spacing, spacing, true);
      if (!homeworkOverflows(root)) { root.style.visibility = ""; return; }
    }
  }
  // 极端情况下保留最小的双列布局，不恢复滚动。
  applyHomeworkScale(root, twoColumnFontLevels[twoColumnFontLevels.length - 1], 0.48, 0.48, true);
  root.style.visibility = "";
  root.dataset.hwOverflow = "true";
}

function renderHomeworks() {
  const root = $("homeworkList");
  root.replaceChildren();
  const payload = state.payload || {};
  const today = todayStr();
  const all = Array.isArray(payload.homeworks) ? payload.homeworks : [];
  const list = all.filter((h) => h.date === today || (!h.date && h.due === today));
  $("homeworkCount").textContent = list.length ? list.length + " 项" : "";
  if (!list.length) {
    const empty = make("div", "empty");
    empty.append(make("span", "emoji", "📚"), make("span", "", "今天没有作业"));
    root.append(empty);
    renderHomeworkImages([]);
    return;
  }
  const groups = new Map();
  list.forEach((hw) => {
    const sub = SUBJECTS.includes(hw.subject) ? hw.subject : "其他";
    if (!groups.has(sub)) groups.set(sub, []);
    groups.get(sub).push(hw);
  });
  const ordered = SUBJECTS.filter((s) => groups.has(s));
  ordered.forEach((subject) => {
    const row = make("div", "subject-row");
    const chip = make("div", "subject-chip", subject);
    chip.style.setProperty("--c", SUBJECT_COLORS[subject] || "#ffb68f");
    const main = make("div", "subject-main");
    groups.get(subject).forEach((hw) => {
      const item = make("div", "hw-item" + (hw.done ? " done" : ""));
      item.style.setProperty("--c", SUBJECT_COLORS[subject] || "#ffb68f");
      const body = make("div", "hw-body");
      body.append(make("div", "hw-title", hw.title || "未填写作业内容"));
      if (hw.note) body.append(make("div", "hw-note", hw.note));
      const meta = make("div", "hw-meta");
      if (hw.minutes) meta.append(make("span", "", "⏱ " + hw.minutes + " 分钟"));
      if (hw.due && hw.due !== hw.date) meta.append(make("span", "hw-state", "截止 " + hw.due));
      if (hw.done) meta.append(make("span", "hw-state", "已完成"));
      item.append(body, meta);
      main.append(item);
    });
    row.append(chip, main);
    root.append(row);
  });
  renderHomeworkImages(list);
  root.dataset.hwOverflow = "";
  scheduleHomeworkFit();
}

function renderLeaves() {
  const payload = state.payload || {};
  const today = todayStr();
  const leaves = (Array.isArray(payload.leaves) ? payload.leaves : []).filter((l) => l.date === today && !l.returned);
  const students = Array.isArray(payload.students) ? payload.students : (Array.isArray(payload.birthdays) ? payload.birthdays : []);
  const total = students.length;
  const unique = new Set(leaves.map((l) => l.name));
  $("statTotal").textContent = String(total);
  $("statLeave").textContent = String(unique.size);
  $("statPresent").textContent = String(total ? Math.max(0, total - unique.size) : 0);
  const list = $("leaveList");
  list.replaceChildren();
  if (!leaves.length) {
    list.append(make("div", "remind-empty", "今天全员到齐 ✅"));
    return;
  }
  leaves.forEach((leave) => {
    const row = make("div", "leave-chip");
    row.append(make("span", "dot"), make("span", "nm", leave.name || "同学"));
    const meta = [leave.period, leave.reason].filter(Boolean).join(" · ");
    if (meta) row.append(make("span", "meta", meta));
    list.append(row);
  });
}

function renderReminders() {
  const payload = state.payload || {};
  const today = todayStr();
  const items = (Array.isArray(payload.reminders) ? payload.reminders : [])
    .filter((r) => r.date <= today && (!r.due || r.due >= today))
    .sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (b.created || 0) - (a.created || 0));
  const list = $("remindList");
  list.replaceChildren();
  if (!items.length) {
    list.append(make("div", "remind-empty", "今天没有提醒"));
    return;
  }
  items.forEach((reminder) => {
    const row = make("div", "remind-item" + (reminder.done ? " done" : ""));
    row.append(make("span", "rd"), make("span", "rm-text", reminder.text || ""));
    if (reminder.due && reminder.due !== reminder.date) row.append(make("span", "remind-due", "截止 " + reminder.due));
    list.append(row);
  });
}

function render() {
  renderHeader();
  renderHomeworks();
  renderLeaves();
  renderNotifications();
  renderReminders();
  schedulePendingNotifications();
}

function tickClock() {
  const now = new Date();
  $("dateText").textContent = dateText(now);
  $("clockText").textContent = clockText(now);
}

function handleUpdateStatus(status) {
  state.updateStatus = status;
  const bar = $("updateBar");
  const text = $("updateText");
  const button = $("updateBtn");
  if (!status || !status.state || status.state === "dev" || status.state === "latest") {
    if (status && status.state === "error") {
      bar.hidden = false;
      text.textContent = "自动更新检查失败：" + (status.message || "未知错误");
      button.hidden = true;
    } else {
      bar.hidden = true;
    }
    return;
  }
  bar.hidden = false;
  button.hidden = status.state !== "downloaded";
  if (status.state === "checking") text.textContent = "正在检查更新…";
  else if (status.state === "available") text.textContent = "发现新版本 " + (status.version || "") + "，正在下载…";
  else if (status.state === "downloading") text.textContent = "正在下载更新 " + (status.percent || 0) + "%";
  else if (status.state === "downloaded") text.textContent = "新版本 " + (status.version || "") + " 已下载，退出时自动安装";
  else if (status.state === "error") text.textContent = "自动更新失败：" + (status.message || "未知错误");
}

window.addEventListener("resize", scheduleHomeworkFit);

async function init() {
  tickClock();
  setInterval(tickClock, 1000);
  if (!desktop) {
    setLoginError("请通过班级小窝大屏客户端启动。");
    $("loginBtn").disabled = true;
    return;
  }
  const config = await desktop.getConfig();
  state.server = config.server || "";
  state.accessToken = config.token || "";
  $("server").value = state.server;
  $("token").value = state.accessToken;
  $("appVersion").textContent = "客户端 v" + (config.version || "1.0.0");
  desktop.onUpdateStatus(handleUpdateStatus);
  desktop.checkUpdates();
  if (state.server && state.accessToken) {
    const ok = await loginWithToken({ silent: true });
    if (!ok) showLogin();
  } else {
    showLogin();
  }
}

$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  await loginWithToken();
});
$("agreeOpen").addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  $("agreementModal").hidden = false;
});
$("agreeClose").addEventListener("click", () => { $("agreementModal").hidden = true; });
$("agreementModal").addEventListener("click", (event) => {
  if (event.target === $("agreementModal")) $("agreementModal").hidden = true;
});
$("minimizeBtn").addEventListener("click", () => desktop && desktop.minimizeToTray());
$("switchBtn").addEventListener("click", () => {
  stopRealtime();
  $("agreeCheckbox").checked = false;
  state.jwt = "";
  state.payload = null;
  state.schoolName = "";
  state.notificationsInitialized = false;
  state.pendingNotifications = [];
  clearNotificationTimer();
  if (desktop) desktop.clearTimetable();
  showLogin();
});
$("updateBtn").addEventListener("click", () => {
  if (desktop) desktop.installUpdate();
});

init().catch((error) => {
  setLoginError(String((error && error.message) || error));
  showLogin();
});
