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

const whiteboard = {
  canvas: null,
  ctx: null,
  dpr: 1,
  ops: [],
  redo: [],
  tool: "pen",
  color: "#3f3330",
  width: 6,
  eraserWidth: 40,
  eraserCursor: null,
  shape: "line",
  fixed: false,
  view: { x: 0, y: 0, scale: 1 },
  drawing: null,
  panning: null,
  pointerId: null,
  pointers: new Map(),
  gesture: null
};

const documentView = {
  files: [],
  activeId: null,
  zoom: 1,
  baseZoom: 1,
  type: "",
  pageEls: [],
  pageCount: 0,
  pageIndex: 0,
  imageEl: null,
  imageBox: null,
  imageX: 0,
  imageY: 0,
  imageScale: 1,
  pointers: new Map(),
  gesture: null,
  loading: false,
  annotationMode: true,
  annotationColor: "#e5483f",
  annotationWidth: 4,
  annotationEraserWidth: 40,
  inkPages: [],
  pdfObserver: null
};

const WB_BACKGROUNDS = {
  white: { label: "白色", color: "#fbfaf5", grid: "#ddd6c8" },
  gray: { label: "灰色", color: "#d8dad5", grid: "#bcc0b9" },
  black: { label: "黑色", color: "#0b0e0d", grid: "#242b27" },
  green: { label: "黑绿色", color: "#15372c", grid: "#2b5849" }
};
let whiteboardBackgroundKey = "green";
try {
  const savedBackground = localStorage.getItem("classnest_whiteboard_background");
  if (savedBackground && WB_BACKGROUNDS[savedBackground]) whiteboardBackgroundKey = savedBackground;
} catch (_) { /* ignore */ }
let pdfjsPromise = null;

let mathConfig = { appKey: "", hmacKey: "" };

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

function showWhiteboard() {
  closeWbPanel();
  if ($("whiteboard")) $("whiteboard").hidden = false;
  if ($("display")) $("display").hidden = true;
  if ($("login")) $("login").hidden = true;
  setTimeout(() => resizeWhiteboard(), 20);
}

function showLogin() {
  closeWbPanel();
  if ($("whiteboard")) $("whiteboard").hidden = false;
  if ($("display")) $("display").hidden = true;
  if ($("login")) $("login").hidden = false;
  $("server").value = state.server || $("server").value;
  $("token").value = state.accessToken || $("token").value;
  setBusy($("loginBtn"), false, "进入班级小窝");
}

function showDisplay() {
  closeWbPanel();
  if ($("whiteboard")) $("whiteboard").hidden = true;
  if ($("login")) $("login").hidden = true;
  if ($("display")) $("display").hidden = false;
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
    setBusy($("loginBtn"), false, "进入班级小窝");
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

/* ============ 无限白板 ============ */
const WB_COLORS = ["#ffffff", "#e5483f", "#e39a3b", "#4f9d7a", "#5b8fd0", "#8b6fc7", "#3f3330"];
const WB_SHAPES = [["line", "直线"], ["rect", "矩形"], ["ellipse", "椭圆"], ["arrow", "箭头"]];

function wbPoint(event) {
  const canvas = whiteboard.canvas;
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left - whiteboard.view.x) / whiteboard.view.scale,
    y: (event.clientY - rect.top - whiteboard.view.y) / whiteboard.view.scale
  };
}

function wbDrawStroke(ctx, op) {
  if (!op || !op.points || !op.points.length) return;
  ctx.save();
  if (op.type === "eraser") ctx.globalCompositeOperation = "destination-out";
  ctx.strokeStyle = op.type === "eraser" ? "rgba(0,0,0,1)" : op.color;
  ctx.fillStyle = op.color;
  ctx.lineWidth = op.width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  if (op.points.length === 1) {
    ctx.arc(op.points[0].x, op.points[0].y, op.width / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.moveTo(op.points[0].x, op.points[0].y);
    for (let i = 1; i < op.points.length; i += 1) ctx.lineTo(op.points[i].x, op.points[i].y);
    ctx.stroke();
  }
  ctx.restore();
}

function wbDrawShape(ctx, op) {
  if (!op) return;
  ctx.save();
  ctx.strokeStyle = op.color;
  ctx.fillStyle = op.color;
  ctx.lineWidth = op.width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const x1 = op.x1;
  const y1 = op.y1;
  const x2 = op.x2;
  const y2 = op.y2;
  if (op.shape === "rect") {
    ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
  } else if (op.shape === "ellipse") {
    ctx.beginPath();
    ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (op.shape === "arrow") {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const size = Math.max(12, op.width * 2.2);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - size * Math.cos(angle - Math.PI / 6), y2 - size * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(x2 - size * Math.cos(angle + Math.PI / 6), y2 - size * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

function wbRender() {
  const canvas = whiteboard.canvas;
  const ctx = whiteboard.ctx;
  if (!canvas || !ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(whiteboard.dpr * whiteboard.view.scale, 0, 0, whiteboard.dpr * whiteboard.view.scale, whiteboard.dpr * whiteboard.view.x, whiteboard.dpr * whiteboard.view.y);
  whiteboard.ops.forEach((op) => {
    if (op.type === "pen" || op.type === "eraser") wbDrawStroke(ctx, op);
    else if (op.type === "shape") wbDrawShape(ctx, op);
    else if (op.type === "image" && op.image) ctx.drawImage(op.image, op.x, op.y, op.w, op.h);
  });
  if (whiteboard.drawing) {
    if (whiteboard.drawing.type === "pen" || whiteboard.drawing.type === "eraser") wbDrawStroke(ctx, whiteboard.drawing);
    else if (whiteboard.drawing.type === "shape") wbDrawShape(ctx, whiteboard.drawing);
  }
  if (whiteboard.tool === "eraser" && whiteboard.eraserCursor) {
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = "rgba(20,20,20,.55)";
    ctx.lineWidth = 1.5 / whiteboard.view.scale;
    ctx.beginPath();
    ctx.arc(whiteboard.eraserCursor.x, whiteboard.eraserCursor.y, whiteboard.eraserWidth / 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (window.ClassNestGraph) {
    window.ClassNestGraph.render(ctx, {
      cssW: canvas.width / whiteboard.dpr,
      cssH: canvas.height / whiteboard.dpr,
      dpr: whiteboard.dpr,
      view: whiteboard.view,
      dark: whiteboardBackgroundKey === "black" || whiteboardBackgroundKey === "green"
    });
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function refreshEraserCursor() {
  wbRender();
  documentView.inkPages.forEach((ink) => { if (ink) redrawInkLayer(ink); });
}

function resizeWhiteboard() {
  const canvas = whiteboard.canvas;
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  whiteboard.dpr = Math.max(1, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(rect.width * whiteboard.dpr));
  canvas.height = Math.max(1, Math.round(rect.height * whiteboard.dpr));
  whiteboard.ctx = canvas.getContext("2d");
  wbRender();
}

function wbSetTool(tool) {
  whiteboard.tool = tool;
  if (activeDocument() && (tool === "pen" || tool === "eraser")) {
    documentView.annotationMode = true;
    $("wbDocAnnotate").classList.add("on");
    documentView.inkPages.forEach((ink) => { if (ink) ink.canvas.style.pointerEvents = "auto"; });
  }
  whiteboard.drawing = null;
  whiteboard.eraserCursor = null;
  const center = document.querySelector(".wb-center");
  if (!center) return;
  center.querySelectorAll(".wb-btn").forEach((button) => button.classList.toggle("on", button.dataset.wbPanel === tool));
  const canvas = whiteboard.canvas;
  if (canvas) canvas.style.cursor = tool === "eraser" ? "none" : tool === "shape" ? "crosshair" : "crosshair";
  wbRender();
  documentView.inkPages.forEach((ink) => { if (ink) { ink.eraserCursor = null; redrawInkLayer(ink); } });
}

function wbUndo() {
  if (!whiteboard.ops.length) return;
  whiteboard.redo.push(whiteboard.ops.pop());
  wbRender();
}
function wbRedo() {
  if (!whiteboard.redo.length) return;
  whiteboard.ops.push(whiteboard.redo.pop());
  wbRender();
}
function wbClear() {
  if (!whiteboard.ops.length) return;
  if (!window.confirm("清空当前无限白板上的全部笔迹吗？")) return;
  whiteboard.ops = [];
  whiteboard.redo = [];
  wbRender();
}

function wbExport() {
  const source = whiteboard.canvas;
  if (!source) return;
  const out = document.createElement("canvas");
  out.width = source.width;
  out.height = source.height;
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#fbfaf5";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(source, 0, 0);
  const a = document.createElement("a");
  a.download = "无限白板_" + todayStr() + ".png";
  a.href = out.toDataURL("image/png");
  a.click();
}

function wbImportFile(file) {
  if (!file) return;
  if (!/^image\//.test(file.type || "")) {
    openWbPanelMessage("打开文件", "初版暂支持图片导入。PDF 阅读和批注会在后续版本加入。");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const image = new Image();
    image.onload = () => {
      const rect = whiteboard.canvas.getBoundingClientRect();
      const maxW = Math.max(120, (rect.width / whiteboard.view.scale) * 0.55);
      const maxH = Math.max(120, (rect.height / whiteboard.view.scale) * 0.55);
      const ratio = Math.min(maxW / image.width, maxH / image.height, 1);
      const w = image.width * ratio;
      const h = image.height * ratio;
      whiteboard.ops.push({
        type: "image",
        image,
        src: reader.result,
        x: (-whiteboard.view.x + rect.width / 2) / whiteboard.view.scale - w / 2,
        y: (-whiteboard.view.y + rect.height / 2) / whiteboard.view.scale - h / 2,
        w,
        h
      });
      whiteboard.redo = [];
      wbRender();
      closeWbPanel();
    };
    image.src = reader.result;
  };
  reader.readAsDataURL(file);
}

function applyWhiteboardBackground() {
  const canvas = $("whiteboardCanvas");
  const bg = WB_BACKGROUNDS[whiteboardBackgroundKey] || WB_BACKGROUNDS.green;
  if (!canvas) return;
  canvas.style.backgroundColor = bg.color;
  canvas.style.backgroundImage = "radial-gradient(" + bg.grid + " 1.1px, transparent 1.1px)";
  canvas.style.backgroundSize = "28px 28px";
}

function currentWhiteboardBackground() {
  return WB_BACKGROUNDS[whiteboardBackgroundKey] || WB_BACKGROUNDS.green;
}

function setWhiteboardBackground(key) {
  if (!WB_BACKGROUNDS[key]) return;
  whiteboardBackgroundKey = key;
  try { localStorage.setItem("classnest_whiteboard_background", key); } catch (_) { /* ignore */ }
  applyWhiteboardBackground();
}

function base64ToBytes(value) {
  const raw = atob(String(value || ""));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function dataUrlToBase64(dataUrl) {
  const text = String(dataUrl || "");
  const comma = text.indexOf(",");
  return comma >= 0 ? text.slice(comma + 1) : text;
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function saveBlobWithDialog(blob, suggestedName, filterName, extensions) {
  const data = bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
  if (desktop && typeof desktop.saveFile === "function") {
    const result = await desktop.saveFile({
      suggestedName,
      data,
      filterName,
      extensions
    });
    return Boolean(result);
  }
  downloadBlob(blob, suggestedName);
  return true;
}

function whiteboardContentBounds() {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  whiteboard.ops.forEach((op) => {
    if (op.type === "pen") {
      op.points.forEach((point) => add(point.x - op.width / 2, point.y - op.width / 2));
      op.points.forEach((point) => add(point.x + op.width / 2, point.y + op.width / 2));
    } else if (op.type === "shape") {
      add(op.x1 - op.width, op.y1 - op.width); add(op.x2 + op.width, op.y2 + op.width);
    } else if (op.type === "image") {
      add(op.x, op.y); add(op.x + op.w, op.y + op.h);
    }
  });
  if (!Number.isFinite(minX)) {
    const rect = whiteboard.canvas.getBoundingClientRect();
    minX = 0; minY = 0; maxX = rect.width; maxY = rect.height;
  }
  const pad = 200;
  const x = Math.floor(minX - pad);
  const y = Math.floor(minY - pad);
  const width = Math.max(1, Math.ceil(maxX - minX + pad * 2));
  const height = Math.max(1, Math.ceil(maxY - minY + pad * 2));
  return { x, y, width, height };
}

async function saveWhiteboardImage() {
  const bounds = whiteboardContentBounds();
  if (bounds.width > 32767 || bounds.height > 32767) {
    openWbPanelMessage("保存失败", "白板内容尺寸超过浏览器 Canvas 上限，请先缩小内容范围。");
    return;
  }
  const content = document.createElement("canvas");
  content.width = bounds.width;
  content.height = bounds.height;
  const contentCtx = content.getContext("2d");
  contentCtx.translate(-bounds.x, -bounds.y);
  whiteboard.ops.forEach((op) => {
    if (op.type === "pen" || op.type === "eraser") wbDrawStroke(contentCtx, op);
    else if (op.type === "shape") wbDrawShape(contentCtx, op);
    else if (op.type === "image" && op.image) contentCtx.drawImage(op.image, op.x, op.y, op.w, op.h);
  });
  const canvas = document.createElement("canvas");
  canvas.width = bounds.width;
  canvas.height = bounds.height;
  const ctx = canvas.getContext("2d");
  const bg = currentWhiteboardBackground();
  ctx.fillStyle = bg.color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(content, 0, 0);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!blob) {
    openWbPanelMessage("保存失败", "无法生成 JPEG 图片。");
    return;
  }
  await saveBlobWithDialog(blob, "无限白板_" + todayStr() + ".jpg", "JPEG 图片", ["jpg", "jpeg"]);
}

async function chooseNativeFile() {
  closeWbPanel();
  if (desktop && typeof desktop.openFile === "function") {
    const opened = await desktop.openFile();
    if (!opened) return;
    const bytes = base64ToBytes(opened.data);
    const file = new File([bytes], opened.name || "未命名文件");
    await openDocumentFile(file, opened.path || "");
    return;
  }
  $("wbFileInput").click();
}

async function writeDocumentBytes(doc, bytes, suggestedName, filterName, extensions) {
  if (doc.path && desktop && typeof desktop.writeFilePath === "function") {
    await desktop.writeFilePath({ path: doc.path, data: bytesToBase64(bytes) });
    doc.buffer = bytes.buffer ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes;
    return true;
  }
  const blob = new Blob([bytes]);
  return saveBlobWithDialog(blob, suggestedName || doc.name, filterName, extensions);
}

function pdfColorArray(ctx, color) {
  const hex = String(color || "#000000").replace("#", "");
  const full = hex.length === 3 ? hex.split("").map((c) => c + c).join("") : hex.padEnd(6, "0");
  const nums = [0, 2, 4].map((offset) => parseInt(full.slice(offset, offset + 2), 16) / 255);
  const arr = window.PDFLib.PDFArray.withContext(ctx);
  nums.forEach((value) => arr.push(window.PDFLib.PDFNumber.of(value)));
  return arr;
}

function addPdfInkAnnotation(pdfDoc, page, ink, op) {
  const { PDFName, PDFArray, PDFDict, PDFNumber, PDFHexString } = window.PDFLib;
  const ctx = pdfDoc.context;
  const pageWidth = page.getWidth();
  const pageHeight = page.getHeight();
  const scaleX = pageWidth / Math.max(1, ink.pageWidth);
  const scaleY = pageHeight / Math.max(1, ink.pageHeight);
  const points = op.points.map((point) => ({
    x: point.x * scaleX,
    y: pageHeight - point.y * scaleY
  }));
  if (points.length < 2) return;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const width = Math.max(1, op.width * scaleX);
  const pad = width + 2;
  const rect = PDFArray.withContext(ctx);
  [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad].forEach((value) => rect.push(PDFNumber.of(value)));
  const inkList = PDFArray.withContext(ctx);
  const stroke = PDFArray.withContext(ctx);
  points.forEach((point) => {
    stroke.push(PDFNumber.of(point.x));
    stroke.push(PDFNumber.of(point.y));
  });
  inkList.push(stroke);
  const annotation = PDFDict.withContext(ctx);
  annotation.set(PDFName.of("Type"), PDFName.of("Annot"));
  annotation.set(PDFName.of("Subtype"), PDFName.of("Ink"));
  annotation.set(PDFName.of("Rect"), rect);
  annotation.set(PDFName.of("InkList"), inkList);
  annotation.set(PDFName.of("C"), pdfColorArray(ctx, op.color));
  annotation.set(PDFName.of("F"), PDFNumber.of(4));
  annotation.set(PDFName.of("P"), page.ref);
  annotation.set(PDFName.of("Contents"), PDFHexString.fromText("班级小窝批注"));
  const border = PDFDict.withContext(ctx);
  border.set(PDFName.of("W"), PDFNumber.of(width));
  border.set(PDFName.of("S"), PDFName.of("S"));
  annotation.set(PDFName.of("BS"), border);
  const existingAnnots = page.node.lookup(PDFName.of("Annots"));
  let annots = existingAnnots instanceof PDFArray ? existingAnnots : null;
  if (!annots) {
    annots = PDFArray.withContext(ctx);
    page.node.set(PDFName.of("Annots"), annots);
  }
  annots.push(ctx.register(annotation));
}

async function savePdfDocument(doc) {
  if (!window.PDFLib || typeof window.PDFLib.PDFDocument !== "function") throw new Error("PDF 保存组件未加载");
  const pdfDoc = await window.PDFLib.PDFDocument.load(doc.buffer);
  const pages = pdfDoc.getPages();
  for (let i = 0; i < pages.length; i += 1) {
    const ink = documentView.inkPages[i];
    if (!ink || !ink.ops.length || !pages[i]) continue;
    ink.ops.forEach((op) => {
      if (op.type === "pen" && op.points && op.points.length > 1) addPdfInkAnnotation(pdfDoc, pages[i], ink, op);
    });
  }
  const bytes = await pdfDoc.save();
  const suggestedName = String(doc.name || "document").replace(/\.[^.]+$/, "") + ".pdf";
  await writeDocumentBytes(doc, bytes, suggestedName, "PDF 文档", ["pdf"]);
}

async function savePptxDocument(doc) {
  if (!window.JSZip) throw new Error("PPTX 保存组件未加载");
  const zip = await window.JSZip.loadAsync(doc.buffer);
  const presentationXml = await zip.file("ppt/presentation.xml").async("string");
  const sizeMatch = /<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/.exec(presentationXml);
  const slideCx = sizeMatch ? Number(sizeMatch[1]) : 12192000;
  const slideCy = sizeMatch ? Number(sizeMatch[2]) : 6858000;
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  let hasInk = false;
  for (let i = 0; i < slideFiles.length; i += 1) {
    const ink = documentView.inkPages[i];
    if (!ink || !ink.ops.length) continue;
    hasInk = true;
    const slidePath = slideFiles[i];
    const slideNumber = Number(slidePath.match(/slide(\d+)\.xml/)[1]);
    const relPath = "ppt/slides/_rels/slide" + slideNumber + ".xml.rels";
    const mediaPath = "ppt/media/classpanel-ink-" + slideNumber + ".png";
    const pngData = ink.canvas.toDataURL("image/png").split(",")[1];
    zip.file(mediaPath, pngData, { base64: true });
    let rels = await zip.file(relPath).async("string");
    const relId = "rIdClassPanelInk" + slideNumber;
    if (!rels.includes(relId)) {
      rels = rels.replace("</Relationships>", '<Relationship Id="' + relId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/classpanel-ink-' + slideNumber + '.png"/></Relationships>');
      zip.file(relPath, rels);
    }
    let xml = await zip.file(slidePath).async("string");
    if (!xml.includes("xmlns:r=")) {
      xml = xml.replace("<p:sld ", '<p:sld xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ');
    }
    const pic = '<p:pic><p:nvPicPr><p:cNvPr id="' + (9000 + i) + '" name="ClassPanel Ink ' + (i + 1) + '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="' + relId + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + slideCx + '" cy="' + slideCy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
    if (!xml.includes('name="ClassPanel Ink ' + (i + 1) + '"')) {
      xml = xml.replace("</p:spTree>", pic + "</p:spTree>");
      zip.file(slidePath, xml);
    }
  }
  let contentTypes = await zip.file("[Content_Types].xml").async("string");
  if (!/Extension="png"/i.test(contentTypes)) {
    contentTypes = contentTypes.replace("</Types>", '<Default Extension="png" ContentType="image/png"/></Types>');
    zip.file("[Content_Types].xml", contentTypes);
  }
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  if (!hasInk) {
    await writeDocumentBytes(doc, new Uint8Array(doc.buffer), doc.name, "PowerPoint 演示文稿", ["pptx"]);
    return;
  }
  await writeDocumentBytes(doc, bytes, doc.name, "PowerPoint 演示文稿", ["pptx"]);
}

function docxAnchorXml(relId, cx, cy, index) {
  const id = 9100 + index;
  return '<w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="' + id + '" name="ClassPanel Ink ' + (index + 1) + '"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="' + id + '" name="classpanel-ink-' + (index + 1) + '"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="' + relId + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>';
}

async function saveDocxDocument(doc) {
  if (!window.JSZip) throw new Error("Word 保存组件未加载");
  const inkPages = documentView.inkPages.map((item, index) => ({ item, index })).filter((entry) => entry.item && entry.item.ops.length);
  if (!inkPages.length) {
    await writeDocumentBytes(doc, new Uint8Array(doc.buffer), doc.name, "Word 文档", ["docx"]);
    return;
  }
  const zip = await window.JSZip.loadAsync(doc.buffer);
  let documentXml = await zip.file("word/document.xml").async("string");
  const pageSize = /<w:pgSz[^>]*w:w="(\d+)"[^>]*w:h="(\d+)"/.exec(documentXml);
  const widthTwips = pageSize ? Number(pageSize[1]) : 11906;
  const heightTwips = pageSize ? Number(pageSize[2]) : 16838;
  const cx = Math.round(widthTwips * 635);
  const cy = Math.round(heightTwips * 635);
  if (!documentXml.includes("xmlns:wp=")) documentXml = documentXml.replace("<w:document ", '<w:document xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ');
  if (!documentXml.includes("xmlns:a=")) documentXml = documentXml.replace("<w:document ", '<w:document xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ');
  if (!documentXml.includes("xmlns:pic=")) documentXml = documentXml.replace("<w:document ", '<w:document xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" ');
  if (!documentXml.includes("xmlns:r=")) documentXml = documentXml.replace("<w:document ", '<w:document xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ');
  let rels = await zip.file("word/_rels/document.xml.rels").async("string");
  const breakRe = /<w:br[^>]*w:type="page"[^>]*\/>|<w:lastRenderedPageBreak\s*\/>/g;
  const breakEnds = [];
  let match;
  while ((match = breakRe.exec(documentXml))) {
    const paragraphEnd = documentXml.indexOf("</w:p>", match.index + match[0].length);
    breakEnds.push(paragraphEnd >= 0 ? paragraphEnd + 6 : match.index + match[0].length);
  }
  const insertions = [];
  for (const entry of inkPages) {
    const pageIndex = entry.index;
    const ink = entry.item;
    if (!ink) continue;
    const relId = "rIdClassPanelInk" + (pageIndex + 1);
    const mediaPath = "word/media/classpanel-ink-" + (pageIndex + 1) + ".png";
    const pngData = ink.canvas.toDataURL("image/png").split(",")[1];
    zip.file(mediaPath, pngData, { base64: true });
    if (!rels.includes(relId)) {
      rels = rels.replace("</Relationships>", '<Relationship Id="' + relId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/classpanel-ink-' + (pageIndex + 1) + '.png"/></Relationships>');
    }
    let position;
    if (pageIndex === 0) position = documentXml.indexOf("<w:body>") + "<w:body>".length;
    else if (breakEnds[pageIndex - 1] !== undefined) position = breakEnds[pageIndex - 1];
    else continue;
    insertions.push({ position, xml: docxAnchorXml(relId, cx, cy, pageIndex) });
  }
  insertions.sort((a, b) => b.position - a.position).forEach((insertion) => {
    documentXml = documentXml.slice(0, insertion.position) + insertion.xml + documentXml.slice(insertion.position);
  });
  zip.file("word/document.xml", documentXml);
  zip.file("word/_rels/document.xml.rels", rels);
  let contentTypes = await zip.file("[Content_Types].xml").async("string");
  if (!/Extension="png"/i.test(contentTypes)) {
    contentTypes = contentTypes.replace("</Types>", '<Default Extension="png" ContentType="image/png"/></Types>');
    zip.file("[Content_Types].xml", contentTypes);
  }
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  await writeDocumentBytes(doc, bytes, doc.name, "Word 文档", ["docx"]);
}


async function saveDocumentToOriginal(doc) {
  try {
    docShowStatus("正在保存…");
    if (doc.type === "pdf") await savePdfDocument(doc);
    else if (doc.type === "pptx") await savePptxDocument(doc);
    else if (doc.type === "docx") await saveDocxDocument(doc);
    else if (doc.type === "image") {
      throw new Error("图片文件暂不支持覆盖保存批注");
    } else {
      throw new Error("当前文件类型不支持保存");
    }
    docShowStatus("已保存");
  } catch (error) {
    docShowStatus("保存失败");
    openWbPanelMessage("保存失败", String((error && error.message) || error));
  }
}

async function saveCurrentContent() {
  const doc = activeDocument();
  if (doc) await saveDocumentToOriginal(doc);
  else await saveWhiteboardImage();
}

/* ============ PDF / Word / PPT 文档 ============ */
function escapeDocHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

function documentTypeOf(name) {
  const ext = String(name || "").split(".").pop().toLowerCase();
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (ext === "pptx") return "pptx";
  if (["png", "jpg", "jpeg", "webp", "gif", "bmp"].includes(ext)) return "image";
  return "";
}

function documentTypeLabel(type) {
  return ({ pdf: "PDF", docx: "Word", pptx: "PPT", image: "图片", whiteboard: "无限白板" })[type] || "文档";
}

function activeDocument() {
  return documentView.files.find((item) => item.id === documentView.activeId) || null;
}

function getPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import("./vendor/pdf.min.mjs"),
      import("./vendor/pdf.worker.min.mjs")
    ]).then(([mod, worker]) => {
      // 本地 file:// / WebView2 下独立 module worker 兼容性不稳定，使用同线程 worker 保证离线可用。
      globalThis.pdfjsWorker = worker;
      return mod;
    });
  }
  return pdfjsPromise;
}

function docShowStatus(message) {
  $("wbDocMeta").textContent = message || "";
}

function docUpdateMeta() {
  const doc = activeDocument();
  if (!doc) return;
  const page = doc.pageCount ? " · " + (documentView.pageIndex + 1) + "/" + doc.pageCount : "";
  $("wbDocMeta").textContent = documentTypeLabel(doc.type) + " · " + Math.round(documentView.zoom * 100) + "%" + page;
}

function docSetStageZoom(value) {
  $("wbDocStage").style.zoom = String(value);
}

function applyDocumentZoom() {
  const doc = activeDocument();
  if (!doc) return;
  const scroller = $("wbDocScroller");
  if (doc.type === "image" && documentView.imageBox) {
    documentView.imageBox.style.transform = "translate(" + documentView.imageX + "px," + documentView.imageY + "px) scale(" + (documentView.zoom * documentView.imageScale) + ")";
    $("wbDocStage").style.zoom = "1";
    scroller.classList.remove("can-pan-x");
  } else {
    docSetStageZoom(documentView.baseZoom * documentView.zoom);
    scroller.classList.toggle("can-pan-x", documentView.zoom > 1.001);
    void scroller.offsetWidth;
    const overflowX = scroller.scrollWidth - scroller.clientWidth;
    scroller.scrollLeft = documentView.zoom > 1.001 ? Math.max(0, overflowX / 2) : 0;
  }
  docUpdateMeta();
}

function setDocumentZoom(value) {
  const doc = activeDocument();
  const next = Math.max(0.5, Math.min(4, value));
  if (!doc) {
    whiteboard.view.scale = next;
    wbRender();
    return;
  }
  documentView.zoom = next;
  if (doc.type === "image") {
    documentView.imageScale = 1;
    documentView.imageX = 0;
    documentView.imageY = 0;
  }
  applyDocumentZoom();
}

function showDocumentLoading(message) {
  $("wbDocStage").innerHTML = '<div class="wb-doc-status">' + escapeDocHtml(message) + '</div>';
  $("wbDocMeta").textContent = "正在打开…";
}

function showWhiteboardMode() {
  if (documentView.pdfObserver) { documentView.pdfObserver.disconnect(); documentView.pdfObserver = null; }
  documentView.activeId = null;
  whiteboard.color = "#ffffff";
  documentView.loading = false;
  documentView.pointers.clear();
  documentView.gesture = null;
  $("wbDocViewer").hidden = true;
  $("wbDocScroller").classList.remove("can-pan-x", "image-mode");
  $("whiteboardCanvas").hidden = false;
  $("wbHint").hidden = false;
  closeWbPanel();
  resizeWhiteboard();
}

async function showDocumentFile(id) {
  const doc = documentView.files.find((item) => item.id === id);
  if (!doc) return;
  closeWbPanel();
  if (documentView.pdfObserver) { documentView.pdfObserver.disconnect(); documentView.pdfObserver = null; }
  documentView.activeId = id;
  documentView.annotationMode = true;
  documentView.annotationColor = "#e5483f";
  documentView.annotationWidth = 4;
  $("wbDocAnnotate").classList.add("on");
  documentView.zoom = 1;
  documentView.baseZoom = 1;
  documentView.pageIndex = 0;
  documentView.pageEls = [];
  documentView.pageCount = 0;
  documentView.pointers.clear();
  documentView.gesture = null;
  documentView.imageEl = null;
  documentView.imageBox = null;
  documentView.inkPages = [];
  documentView.imageX = 0;
  documentView.imageY = 0;
  documentView.imageScale = 1;
  whiteboard.pointers.clear();
  whiteboard.gesture = null;
  $("whiteboardCanvas").hidden = true;
  $("wbHint").hidden = true;
  $("wbDocViewer").hidden = false;
  $("wbDocTitle").textContent = doc.name;
  $("wbDocMeta").textContent = documentTypeLabel(doc.type);
  $("wbDocStage").innerHTML = "";
  $("wbDocStage").style.zoom = "1";
  $("wbDocScroller").classList.remove("can-pan-x", "image-mode");
  $("wbDocScroller").scrollTop = 0;
  $("wbDocScroller").scrollLeft = 0;
  showDocumentLoading("正在解析 " + documentTypeLabel(doc.type) + "…");
  try {
    if (doc.type === "pdf") await renderPdfDocument(doc);
    else if (doc.type === "docx") await renderDocxDocument(doc);
    else if (doc.type === "pptx") await renderPptxDocument(doc);
    else if (doc.type === "image") await renderImageDocument(doc);
  } catch (error) {
    $("wbDocStage").innerHTML = '<div class="wb-doc-status">打开失败：' + escapeDocHtml(String((error && error.message) || error)) + '</div>';
    $("wbDocMeta").textContent = "打开失败";
  }
}

async function openDocumentFile(file, sourcePath) {
  if (!file) return;
  let type = documentTypeOf(file.name);
  if (!type) {
    openWbPanelMessage("打开文件", "暂不支持这个格式。支持 PDF、Word（.docx）、PPT（.pptx）和图片。旧版 .doc/.ppt 请先另存为 .docx/.pptx。");
    return;
  }
  const id = "doc_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
  const doc = { id, name: file.name || "未命名文件", type, size: file.size || 0, file, path: sourcePath || "" };
  if (type === "image") {
    doc.src = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("读取图片失败"));
      reader.readAsDataURL(file);
    });
  } else {
    doc.buffer = await file.arrayBuffer();
  }
  if (type === "pptx" || type === "docx") {
    openWbPanelMessage("打开文件", "正在将 " + documentTypeLabel(type) + " 转换为 PDF…");
    try {
      const pdfBuffer = type === "pptx" ? await pptxToPdf(doc.buffer) : await docxToPdf(doc.buffer);
      if (pdfBuffer) {
        doc.type = "pdf";
        doc.buffer = pdfBuffer;
        doc.path = "";
      }
    } catch (error) {
      console.warn("将 " + type + " 转换为 PDF 失败，回退到原始渲染：", error);
    }
    closeWbPanel();
  }
  documentView.files.push(doc);
  await showDocumentFile(id);
}

async function pptxToPdf(buffer) {
  const api = window.PPTXViewer;
  if (!api || typeof api.loadPresentation !== "function" || typeof api.renderSlideToCanvas !== "function") {
    throw new Error("PPT 转换组件未加载");
  }
  if (!window.PDFLib || typeof window.PDFLib.PDFDocument !== "function") throw new Error("PDF 组件未加载");
  const presentation = await api.loadPresentation(buffer);
  const count = presentation && presentation.slides ? presentation.slides.length : 0;
  if (!count) throw new Error("PPT 中没有可转换的幻灯片");
  const ratio = presentation.slideSize && presentation.slideSize.width ? presentation.slideSize.height / presentation.slideSize.width : 9 / 16;
  const renderWidth = 1920;
  const renderHeight = Math.max(1, Math.round(renderWidth * ratio));
  const pageWidth = 960;
  const pageHeight = Math.max(1, Math.round(pageWidth * ratio));
  const pdf = await window.PDFLib.PDFDocument.create();
  for (let i = 0; i < count; i += 1) {
    const canvas = document.createElement("canvas");
    canvas.width = renderWidth;
    canvas.height = renderHeight;
    await api.renderSlideToCanvas(presentation, i, canvas);
    const image = await pdf.embedPng(dataUrlToBase64(canvas.toDataURL("image/png")));
    const page = pdf.addPage([pageWidth, pageHeight]);
    page.drawImage(image, { x: 0, y: 0, width: pageWidth, height: pageHeight });
  }
  return await pdf.save();
}

async function rasterizeElementToCanvas(element, styleText, scale) {
  const rect = element.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));
  const clone = element.cloneNode(true);
  clone.style.margin = "0";
  clone.style.boxShadow = "none";
  const serialized = new XMLSerializer().serializeToString(clone);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' +
    '<foreignObject width="100%" height="100%">' +
    '<div xmlns="http://www.w3.org/1999/xhtml" style="margin:0;padding:0;width:' + width + 'px;height:' + height + 'px;">' +
    (styleText ? '<style>' + styleText + '</style>' : '') + serialized +
    '</div></foreignObject></svg>';
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("页面光栅化失败"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function docxToPdf(buffer) {
  if (!window.docx || typeof window.docx.renderAsync !== "function") throw new Error("Word 转换组件未加载");
  if (!window.PDFLib || typeof window.PDFLib.PDFDocument !== "function") throw new Error("PDF 组件未加载");
  const holder = document.createElement("div");
  holder.style.cssText = "position:fixed;left:-20000px;top:0;width:794px;background:#fff;visibility:hidden;";
  document.body.appendChild(holder);
  try {
    await window.docx.renderAsync(buffer, holder, undefined, {
      className: "wb-docx",
      inWrapper: false,
      breakPages: true,
      ignoreWidth: false,
      ignoreHeight: false,
      useBase64URL: true,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true
    });
    const sections = [...holder.querySelectorAll("section.docx")];
    if (!sections.length) throw new Error("Word 中没有可转换的页面");
    const styleText = [...holder.querySelectorAll("style")].map((style) => style.textContent || "").join("\n");
    const pdf = await window.PDFLib.PDFDocument.create();
    for (let i = 0; i < sections.length; i += 1) {
      const section = sections[i];
      const rect = section.getBoundingClientRect();
      const pageWidth = Math.max(1, Math.round(rect.width));
      const pageHeight = Math.max(1, Math.round(rect.height));
      const canvas = await rasterizeElementToCanvas(section, styleText, 2);
      const image = await pdf.embedPng(dataUrlToBase64(canvas.toDataURL("image/png")));
      const page = pdf.addPage([pageWidth, pageHeight]);
      page.drawImage(image, { x: 0, y: 0, width: pageWidth, height: pageHeight });
    }
    return await pdf.save();
  } finally {
    holder.remove();
  }
}

function redrawInkLayer(ink) {
  if (!ink || !ink.canvas) return;
  const ctx = ink.ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ink.canvas.width, ink.canvas.height);
  ctx.setTransform(ink.dpr, 0, 0, ink.dpr, 0, 0);
  ink.ops.forEach((op) => wbDrawStroke(ctx, op));
  if (whiteboard.tool === "eraser" && documentView.annotationMode && ink.eraserCursor) {
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = "rgba(20,20,20,.55)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(ink.eraserCursor.x, ink.eraserCursor.y, documentView.annotationEraserWidth / 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function resizeInkLayer(ink, pageEl) {
  if (!ink || !pageEl) return;
  const width = Math.max(1, Math.round(pageEl.clientWidth || 1));
  const height = Math.max(1, Math.round(pageEl.clientHeight || 1));
  ink.dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  ink.canvas.width = Math.round(width * ink.dpr);
  ink.canvas.height = Math.round(height * ink.dpr);
  ink.pageWidth = width;
  ink.pageHeight = height;
  redrawInkLayer(ink);
}

function inkPoint(event, ink) {
  const rect = ink.canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * ink.pageWidth,
    y: ((event.clientY - rect.top) / Math.max(1, rect.height)) * ink.pageHeight
  };
}

function inkPointerDown(event, ink) {
  if (!documentView.annotationMode) return;
  if (event.pointerType === "touch") return;
  event.preventDefault();
  event.stopPropagation();
  ink.drawing = {
    type: whiteboard.tool === "eraser" ? "eraser" : "pen",
    color: documentView.annotationColor,
    width: whiteboard.tool === "eraser" ? documentView.annotationEraserWidth : documentView.annotationWidth,
    points: [inkPoint(event, ink)]
  };
  ink.ops.push(ink.drawing);
  ink.canvas.setPointerCapture(event.pointerId);
  if (whiteboard.tool === "eraser") ink.eraserCursor = inkPoint(event, ink);
  redrawInkLayer(ink);
}

function inkPointerMove(event, ink) {
  if (!ink.drawing) {
    if (whiteboard.tool === "eraser" && documentView.annotationMode) {
      ink.eraserCursor = inkPoint(event, ink);
      redrawInkLayer(ink);
    }
    return;
  }
  event.preventDefault();
  ink.drawing.points.push(inkPoint(event, ink));
  if (whiteboard.tool === "eraser") ink.eraserCursor = inkPoint(event, ink);
  redrawInkLayer(ink);
}

function inkPointerUp(event, ink) {
  if (!ink.drawing) return;
  ink.drawing = null;
  try { ink.canvas.releasePointerCapture(event.pointerId); } catch (_) { /* ignore */ }
}

function createInkLayer(pageEl, index) {
  if (!pageEl) return null;
  if (getComputedStyle(pageEl).position === "static") pageEl.style.position = "relative";
  const canvas = document.createElement("canvas");
  canvas.className = "wb-ink-layer";
  canvas.style.pointerEvents = documentView.annotationMode ? "auto" : "none";
  pageEl.append(canvas);
  const ink = { canvas, ctx: canvas.getContext("2d"), dpr: 1, ops: [], drawing: null, pageWidth: 1, pageHeight: 1, index, eraserCursor: null };
  canvas.addEventListener("pointerdown", (event) => inkPointerDown(event, ink));
  canvas.addEventListener("pointermove", (event) => inkPointerMove(event, ink));
  canvas.addEventListener("pointerup", (event) => inkPointerUp(event, ink));
  canvas.addEventListener("pointercancel", (event) => inkPointerUp(event, ink));
  canvas.addEventListener("pointerleave", () => {
    ink.eraserCursor = null;
    redrawInkLayer(ink);
  });
  documentView.inkPages[index] = ink;
  resizeInkLayer(ink, pageEl);
  return ink;
}

async function renderPdfDocument(doc) {
  const pdfjs = await getPdfjs();
  const task = pdfjs.getDocument({
    data: doc.buffer.slice(0),
    cMapUrl: "./vendor/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "./vendor/standard_fonts/",
    wasmUrl: "./vendor/wasm/"
  });
  const pdf = await task.promise;
  doc.pdf = pdf;
  const scroller = $("wbDocScroller");
  const stage = $("wbDocStage");
  const available = Math.max(320, scroller.clientWidth - 32);
  if (documentView.pdfObserver) documentView.pdfObserver.disconnect();
  stage.innerHTML = "";
  stage.style.zoom = "1";
  documentView.pageEls = [];
  documentView.inkPages = [];
  documentView.pageCount = pdf.numPages;
  documentView.baseZoom = 1;
  const firstPage = await pdf.getPage(1);
  const firstBase = firstPage.getViewport({ scale: 1 });
  const ratio = firstBase.height / firstBase.width;
  const placeholderHeight = Math.max(200, Math.round(available * ratio));
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const wrap = document.createElement("div");
    wrap.className = "wb-doc-page pdf-page";
    wrap.dataset.page = String(pageNumber);
    wrap.style.width = available + "px";
    wrap.style.height = placeholderHeight + "px";
    const no = document.createElement("span");
    no.className = "wb-doc-page-no";
    no.textContent = String(pageNumber);
    wrap.append(no);
    stage.append(wrap);
    documentView.pageEls.push(wrap);
    createInkLayer(wrap, pageNumber - 1);
  }
  documentView.pdfObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const wrap = entry.target;
      const pageNumber = Number(wrap.dataset.page);
      renderPdfPage(pdf, wrap, pageNumber, available);
    });
  }, { root: scroller, rootMargin: "1200px 0px" });
  documentView.pageEls.forEach((wrap) => documentView.pdfObserver.observe(wrap));
  documentView.zoom = 1;
  applyDocumentZoom();
}

async function renderPdfPage(pdf, wrap, pageNumber, available) {
  if (!wrap || wrap.dataset.rendered === "1" || wrap.dataset.rendering === "1") return;
  wrap.dataset.rendering = "1";
  const outputScale = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  try {
    const page = await pdf.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    const fit = available / base.width;
    const viewport = page.getViewport({ scale: fit * outputScale });
    const canvas = document.createElement("canvas");
    canvas.className = "wb-pdf-canvas";
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    canvas.style.width = "100%";
    canvas.style.height = "auto";
    const ctx = canvas.getContext("2d");
    await page.render({ canvasContext: ctx, viewport }).promise;
    const old = wrap.querySelector("canvas.wb-pdf-canvas");
    if (old) old.remove();
    wrap.style.height = Math.round(available * (base.height / base.width)) + "px";
    wrap.insertBefore(canvas, wrap.firstChild);
    wrap.dataset.rendered = "1";
    const ink = documentView.inkPages[pageNumber - 1];
    if (ink) resizeInkLayer(ink, wrap);
  } catch (error) {
    const status = document.createElement("div");
    status.className = "wb-doc-status";
    status.textContent = "第 " + pageNumber + " 页渲染失败";
    wrap.append(status);
  } finally {
    wrap.dataset.rendering = "";
  }
}

async function renderDocxDocument(doc) {
  if (!window.docx || typeof window.docx.renderAsync !== "function") throw new Error("Word 渲染组件未加载");
  const stage = $("wbDocStage");
  const scroller = $("wbDocScroller");
  stage.innerHTML = "";
  stage.style.zoom = "1";
  await window.docx.renderAsync(doc.buffer, stage, undefined, {
    className: "wb-docx",
    inWrapper: false,
    breakPages: true,
    ignoreWidth: false,
    ignoreHeight: false,
    useBase64URL: true,
    renderHeaders: true,
    renderFooters: true,
    renderFootnotes: true,
    renderEndnotes: true
  });
  const pages = [...stage.querySelectorAll("section")];
  documentView.pageEls = pages;
  documentView.inkPages = [];
  pages.forEach((page, index) => createInkLayer(page, index));
  documentView.pageCount = pages.length;
  const first = pages[0];
  const width = first ? first.getBoundingClientRect().width : 0;
  const available = Math.max(320, scroller.clientWidth - 32);
  documentView.baseZoom = width ? available / width : 1;
  documentView.zoom = 1;
  stage.style.zoom = String(documentView.baseZoom);
  pages.forEach((page, index) => {
    page.dataset.page = String(index + 1);
  });
  applyDocumentZoom();
}

async function renderPptxDocument(doc) {
  const api = window.PPTXViewer;
  if (!api || typeof api.loadPresentation !== "function" || typeof api.renderSlideToElement !== "function") throw new Error("PPT 渲染组件未加载");
  const stage = $("wbDocStage");
  const scroller = $("wbDocScroller");
  stage.innerHTML = "";
  stage.style.zoom = "1";
  const presentation = await api.loadPresentation(doc.buffer);
  doc.pptx = presentation;
  const count = presentation.slides ? presentation.slides.length : 0;
  const pages = [];
  for (let i = 0; i < count; i += 1) {
    const page = document.createElement("div");
    page.className = "wb-doc-page pptx-page";
    page.style.width = "960px";
    page.style.height = "540px";
    api.renderSlideToElement(presentation, i, page, { width: 960 });
    const no = document.createElement("span");
    no.className = "wb-doc-page-no";
    no.textContent = String(i + 1);
    page.append(no);
    stage.append(page);
    pages.push(page);
  }
  if (!pages.length) throw new Error("PPT 中没有可显示的幻灯片");
  documentView.pageEls = pages;
  documentView.inkPages = [];
  pages.forEach((page, index) => createInkLayer(page, index));
  documentView.pageCount = pages.length;
  const availableHeight = Math.max(240, scroller.clientHeight - 28);
  documentView.baseZoom = availableHeight / 540;
  documentView.zoom = 1;
  stage.style.zoom = String(documentView.baseZoom);
  applyDocumentZoom();
}

async function renderImageDocument(doc) {
  const stage = $("wbDocStage");
  const scroller = $("wbDocScroller");
  stage.innerHTML = '<div class="wb-doc-image-wrap"><div class="wb-doc-image-box"><img class="wb-doc-image" alt=""></div></div>';
  const box = stage.querySelector(".wb-doc-image-box");
  const img = stage.querySelector(".wb-doc-image");
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(new Error("图片加载失败"));
    img.src = doc.src;
  });
  const maxW = Math.max(120, scroller.clientWidth - 24);
  const maxH = Math.max(120, scroller.clientHeight - 24);
  const ratio = Math.min(1, maxW / Math.max(1, img.naturalWidth), maxH / Math.max(1, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * ratio));
  const height = Math.max(1, Math.round(img.naturalHeight * ratio));
  box.style.width = width + "px";
  box.style.height = height + "px";
  img.style.width = width + "px";
  img.style.height = height + "px";
  documentView.imageBox = box;
  documentView.imageEl = img;
  documentView.imageX = 0;
  documentView.imageY = 0;
  documentView.imageScale = 1;
  documentView.zoom = 1;
  documentView.pageCount = 1;
  documentView.pageEls = [];
  documentView.inkPages = [];
  createInkLayer(box, 0);
  scroller.classList.add("image-mode");
  applyDocumentZoom();
}

function docScrollToPage(index) {
  const doc = activeDocument();
  if (!doc || !documentView.pageEls.length) return;
  const target = Math.max(0, Math.min(documentView.pageEls.length - 1, index));
  documentView.pageIndex = target;
  const el = documentView.pageEls[target];
  const scroller = $("wbDocScroller");
  const scrollerTop = scroller.getBoundingClientRect().top;
  const elTop = el.getBoundingClientRect().top;
  const top = scroller.scrollTop + (elTop - scrollerTop) - 10;
  scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  docUpdateMeta();
}

function docGoPage(delta) {
  const doc = activeDocument();
  if (!doc || doc.type === "image") return;
  docScrollToPage(documentView.pageIndex + delta);
}

function docListHtml() {
  const items = documentView.files.map((doc) =>
    '<button class="wb-file-row' + (doc.id === documentView.activeId ? " wb-file-active" : "") + '" data-wb-doc="' + doc.id + '"><span>' + escapeDocHtml(doc.name) + '</span><small>' + documentTypeLabel(doc.type) + '</small></button>'
  ).join("");
  return '<button class="wb-pop-main' + (!documentView.activeId ? " on" : "") + '" data-wb-whiteboard>无限白板</button>' +
    (items ? '<div class="wb-file-list">' + items + '</div>' : '<p class="wb-note">还没有打开文件</p>');
}

function docPagesHtml() {
  const doc = activeDocument();
  if (!doc) return docListHtml();
  if (doc.type === "image" || !documentView.pageCount) return '<p class="wb-note">当前文件没有可分页的内容。</p>';
  const rows = [];
  for (let i = 0; i < documentView.pageCount; i += 1) {
    rows.push('<button class="wb-file-row' + (i === documentView.pageIndex ? " wb-file-active" : "") + '" data-wb-page="' + i + '">第 ' + (i + 1) + ' 页</button>');
  }
  return '<div class="wb-file-list">' + rows.join("") + '</div>';
}

function wbPanelPosition(anchor) {
  const pop = $("wbPopover");
  if (!pop || !anchor) return;
  const rect = anchor.getBoundingClientRect();
  pop.style.bottom = String(window.innerHeight - rect.top + 18) + "px";
  pop.style.top = "auto";
  pop.style.left = "0px";
  requestAnimationFrame(() => {
    const width = pop.offsetWidth || 240;
    const left = Math.max(10, Math.min(window.innerWidth - width - 10, rect.left + rect.width / 2 - width / 2));
    pop.style.left = String(left) + "px";
  });
}

function closeWbPanel() {
  const pop = $("wbPopover");
  if (pop) pop.hidden = true;
}

function openWbPanelMessage(title, message) {
  const pop = $("wbPopover");
  if (!pop) return;
  pop.innerHTML = '<h3>' + title + '</h3><p class="wb-note">' + message + '</p>';
  pop.hidden = false;
  const anchor = document.querySelector('[data-wb-panel="tools"]') || $("wbHome");
  wbPanelPosition(anchor);
}

function currentPenColor() {
  return activeDocument() ? documentView.annotationColor : whiteboard.color;
}

function setCurrentPenColor(color) {
  if (!color) return;
  if (activeDocument()) documentView.annotationColor = color;
  else whiteboard.color = color;
}

function wbColorRow() {
  const current = currentPenColor();
  return '<div class="wb-swatches">' + WB_COLORS.map((color) => '<button class="wb-swatch' + (current === color ? ' on' : '') + '" data-wb-color="' + color + '" style="background:' + color + '" aria-label="' + color + '"></button>').join('') + '</div>';
}

function bindWbPanelActions(pop, anchor) {
  pop.querySelectorAll('[data-wb-bg]').forEach((button) => button.addEventListener('click', () => {
    setWhiteboardBackground(button.dataset.wbBg);
    openWbPanel('settings', anchor);
  }));
  pop.querySelectorAll('[data-wb-doc]').forEach((button) => button.addEventListener('click', () => {
    showDocumentFile(button.dataset.wbDoc);
  }));
  pop.querySelectorAll('[data-wb-whiteboard]').forEach((button) => button.addEventListener('click', () => {
    showWhiteboardMode();
  }));
  pop.querySelectorAll('[data-wb-page]').forEach((button) => button.addEventListener('click', () => {
    docScrollToPage(Number(button.dataset.wbPage));
    closeWbPanel();
  }));
  pop.querySelectorAll('[data-wb-color]').forEach((button) => button.addEventListener('click', () => {
    setCurrentPenColor(button.dataset.wbColor);
    openWbPanel(anchor.dataset.wbPanel, anchor);
  }));
  pop.querySelectorAll('[data-wb-width]').forEach((button) => button.addEventListener('click', () => {
    if (activeDocument()) documentView.annotationWidth = Number(button.dataset.wbWidth);
    else whiteboard.width = Number(button.dataset.wbWidth);
    openWbPanel(anchor.dataset.wbPanel, anchor);
  }));
  const width = pop.querySelector('[data-wb-width-range]');
  if (width) width.addEventListener('input', () => {
    if (activeDocument()) documentView.annotationWidth = Number(width.value);
    else whiteboard.width = Number(width.value);
  });
  const eraserRange = pop.querySelector('[data-wb-eraser-range]');
  if (eraserRange) eraserRange.addEventListener('input', () => {
    if (activeDocument()) documentView.annotationEraserWidth = Number(eraserRange.value);
    else whiteboard.eraserWidth = Number(eraserRange.value);
    const label = pop.querySelector('.wb-note');
    if (label) label.textContent = "橡皮大小：" + eraserRange.value + " px";
    refreshEraserCursor();
  });
  pop.querySelectorAll('[data-wb-shape]').forEach((button) => button.addEventListener('click', () => {
    whiteboard.shape = button.dataset.wbShape;
    wbSetTool('shape');
    openWbPanel('shape', anchor);
  }));
  pop.querySelectorAll('[data-wb-action]').forEach((button) => button.addEventListener('click', () => {
    const action = button.dataset.wbAction;
    if (action === 'choose-file') { chooseNativeFile(); }
    else if (action === 'zoom-in') { setDocumentZoom((activeDocument() ? documentView.zoom : whiteboard.view.scale) + 0.1); openWbPanel('zoom', anchor); }
    else if (action === 'zoom-out') { setDocumentZoom((activeDocument() ? documentView.zoom : whiteboard.view.scale) - 0.1); openWbPanel('zoom', anchor); }
    else if (action === 'zoom-reset') { setDocumentZoom(1); openWbPanel('zoom', anchor); }
    else if (action === 'save-current') { closeWbPanel(); saveCurrentContent(); }
    else if (action === 'settings') openWbPanel('settings', anchor);
    else if (action === 'save-math-keys') { saveMathKeys(pop, anchor); }
    else if (action === 'quit') desktop && desktop.quit();
    else if (action === 'check') desktop && desktop.checkUpdates();
    else if (action === 'undo') { wbUndo(); closeWbPanel(); }
    else if (action === 'redo') { wbRedo(); closeWbPanel(); }
    else if (action === 'clear') { wbClear(); closeWbPanel(); }
    else if (action === 'export') { wbExport(); closeWbPanel(); }
    else if (action === 'reset-view') { whiteboard.view = { x: 0, y: 0, scale: 1 }; wbRender(); closeWbPanel(); }
    else if (action === 'fixed') {
      whiteboard.fixed = !whiteboard.fixed;
      openWbPanel('fixed', anchor);
    }
  }));
  pop.querySelectorAll('[data-wb-graph]').forEach((button) => button.addEventListener('click', () => {
    const g = window.ClassNestGraph;
    if (!g) return;
    const action = button.dataset.wbGraph;
    if (action === 'add') { openGraphModal(); return; }
    if (action === 'handwrite') { openWriteModal(); return; }
    if (action === 'toggle-grid') g.enabled = !g.enabled;
    else if (action === 'toggle-dots') g.showDots = !g.showDots;
    else if (action === 'toggle-follow') { g.followView = !g.followView; g.recenter(); }
    else if (action === 'zoom-in') g.scale = Math.min(400, g.scale * 1.25);
    else if (action === 'zoom-out') g.scale = Math.max(10, g.scale / 1.25);
    else if (action === 'reset') { g.recenter(); g.scale = 80; }
    wbRender();
    openWbPanel('graph', anchor);
  }));
  pop.querySelectorAll('[data-wb-graph-fn-del]').forEach((button) => button.addEventListener('click', () => {
    const g = window.ClassNestGraph;
    if (g) g.removeFunction(button.dataset.wbGraphFnDel);
    wbRender();
    openWbPanel('graph', anchor);
  }));
  pop.querySelectorAll('[data-wb-graph-param]').forEach((input) => input.addEventListener('input', () => {
    const g = window.ClassNestGraph;
    if (!g) return;
    g.setParam(input.dataset.wbGraphParam, Number(input.value));
    const row = input.closest('.wb-graph-param');
    if (row) {
      const label = row.querySelector('span');
      if (label) label.textContent = input.dataset.wbGraphParam + ' = ' + g.formatNumber(Number(input.value));
    }
    wbRender();
  }));
  pop.querySelectorAll('[data-wb-axis-color]').forEach((input) => input.addEventListener('input', () => {
    const g = window.ClassNestGraph;
    if (!g) return;
    g.axisColor = input.value || null;
    wbRender();
  }));
  pop.querySelectorAll('[data-wb-axis-width]').forEach((input) => input.addEventListener('input', () => {
    const g = window.ClassNestGraph;
    if (!g) return;
    const val = Math.max(1, Number(input.value) || 2);
    g.axisWidth = val;
    const label = input.closest('label');
    const valEl = label ? label.querySelector('[data-wb-axis-width-val]') : null;
    if (valEl) valEl.textContent = g.formatNumber(val) + 'px';
    wbRender();
  }));
}

function openGraphModal() {
  $("graphModal").hidden = false;
  $("graphFormulaInput").value = "";
  $("graphFormulaError").textContent = "";
  $("graphFormulaInput").focus();
}

function closeGraphModal() {
  $("graphModal").hidden = true;
}

function submitGraphFormula() {
  const g = window.ClassNestGraph;
  const input = $("graphFormulaInput");
  const errorEl = $("graphFormulaError");
  const src = input.value.trim();
  if (!g) return;
  if (!src) { errorEl.textContent = "请输入表达式"; return; }
  try {
    g.addFunction(src);
  } catch (error) {
    errorEl.textContent = String((error && error.message) || error);
    return;
  }
  closeGraphModal();
  wbRender();
}

/* ---------- 手写公式识别 ---------- */

let writeStrokes = [];
let writeCurrent = null;

function writeCanvasEl() { return $("writeCanvas"); }

function setupWriteCanvas() {
  const canvas = writeCanvasEl();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
  canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  writeStrokes = [];
  writeCurrent = null;
}

function redrawWriteCanvas() {
  const canvas = writeCanvasEl();
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
  ctx.strokeStyle = "#3b2f2a";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const stroke of writeStrokes) {
    ctx.beginPath();
    for (let i = 0; i < stroke.x.length; i += 1) {
      if (i === 0) ctx.moveTo(stroke.x[i], stroke.y[i]);
      else ctx.lineTo(stroke.x[i], stroke.y[i]);
    }
    ctx.stroke();
  }
}

function writePoint(event) {
  const rect = writeCanvasEl().getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function writeError(message) {
  const el = $("writeError");
  if (el) el.textContent = message || "";
}

function openWriteModal() {
  closeWbPanel();
  $("writeModal").hidden = false;
  $("writeResult").hidden = true;
  $("writeApply").hidden = true;
  $("writeFormula").value = "";
  $("writeLatex").textContent = "";
  writeError("");
  setupWriteCanvas();
}

function closeWriteModal() {
  $("writeModal").hidden = true;
}

function writeClear() {
  setupWriteCanvas();
  $("writeResult").hidden = true;
  $("writeApply").hidden = true;
  writeError("");
}

async function recognizeHandwriting() {
  if (!desktop || typeof desktop.recognizeMath !== "function") {
    writeError("当前环境不支持手写识别，请通过客户端启动。");
    return;
  }
  if (!writeStrokes.length) {
    writeError("请先在画板上写下一个公式。");
    return;
  }
  const canvas = writeCanvasEl();
  writeError("识别中…");
  const result = await desktop.recognizeMath(writeStrokes, Math.round(canvas.clientWidth), Math.round(canvas.clientHeight));
  if (result && result.ok) {
    const g = window.ClassNestGraph;
    const latex = String(result.latex || result.text || "").trim();
    $("writeLatex").textContent = latex || "(无)";
    $("writeFormula").value = g ? g.latexToFormula(latex) : latex;
    $("writeResult").hidden = false;
    $("writeApply").hidden = false;
    writeError("");
  } else {
    writeError((result && result.error) || "识别失败，请重试。");
    $("writeResult").hidden = true;
    $("writeApply").hidden = true;
  }
}

function applyHandwrittenFormula() {
  const g = window.ClassNestGraph;
  const src = $("writeFormula").value.trim();
  if (!src) { writeError("没有可用的公式"); return; }
  try {
    g.addFunction(src);
  } catch (error) {
    writeError(String((error && error.message) || error));
    return;
  }
  closeWriteModal();
  wbRender();
}

async function saveMathKeys(pop, anchor) {
  const appKeyEl = pop.querySelector("#myscriptAppKey");
  const hmacKeyEl = pop.querySelector("#myscriptHmacKey");
  const appKey = ((appKeyEl && appKeyEl.value) || "").trim();
  const hmacKey = ((hmacKeyEl && hmacKeyEl.value) || "").trim();
  if (!appKey || !hmacKey) {
    openWbPanelMessage("保存密钥", "请同时填写 applicationKey 和 hmacKey。");
    return;
  }
  if (desktop && typeof desktop.saveMathConfig === "function") {
    try {
      await desktop.saveMathConfig(appKey, hmacKey);
    } catch (error) {
      openWbPanelMessage("保存密钥", String((error && error.message) || error));
      return;
    }
  }
  mathConfig.appKey = appKey;
  mathConfig.hmacKey = hmacKey;
  openWbPanel('settings', anchor);
}

function openWbPanel(key, anchor) {
  const pop = $("wbPopover");
  if (!pop || !anchor) return;
  let html = "";
  if (key === "more") {
    html = '<h3>更多</h3><button class="wb-pop-main" data-wb-action="save-current">保存当前内容</button><button class="wb-pop-main" data-wb-action="settings">设置</button><div class="wb-popover-row"><button class="wb-pop-main" data-wb-action="quit">退出</button><button class="wb-pop-main" data-wb-action="check">检查更新</button></div>';
  } else if (key === "settings") {
    html = '<h3>设置</h3><p class="wb-note">白板背景</p><div class="wb-bg-row">' + Object.entries(WB_BACKGROUNDS).map(([key, bg]) => '<button class="wb-bg-choice' + (whiteboardBackgroundKey === key ? ' on' : '') + '" data-wb-bg="' + key + '"><span class="wb-bg-dot" style="background:' + bg.color + '"></span>' + bg.label + '</button>').join('') + '</div>';
    html += '<p class="wb-note">手写识别（MyScript）</p>';
    html += '<input class="wb-text-input" id="myscriptAppKey" type="password" placeholder="applicationKey" autocomplete="off" value="' + escapeDocHtml(mathConfig.appKey) + '">';
    html += '<input class="wb-text-input" id="myscriptHmacKey" type="password" placeholder="hmacKey" autocomplete="off" value="' + escapeDocHtml(mathConfig.hmacKey) + '">';
    html += '<button class="wb-pop-main" data-wb-action="save-math-keys">保存识别密钥</button>';
    html += '<p class="wb-note">密钥保存到本地配置，用于手写公式识别。</p>';
  } else if (key === "fixed") {
    html = '<h3>固定</h3><button class="wb-pop-main" data-wb-action="fixed">' + (whiteboard.fixed ? "解除画布固定" : "固定当前画布") + '</button><p class="wb-note">固定后右键拖动和滚轮不会移动画布，仍可正常书写。</p><button class="wb-pop-main" data-wb-action="reset-view">复位视图</button>';
  } else if (key === "pen") {
    const penWidth = activeDocument() ? documentView.annotationWidth : whiteboard.width;
    html = '<h3>画笔</h3>' + wbColorRow() + '<input class="wb-slider" data-wb-width-range type="range" min="1" max="30" value="' + penWidth + '"><p class="wb-note">当前粗细：' + penWidth + ' px</p>';
    wbSetTool('pen');
  } else if (key === "eraser") {
    const eraserWidth = activeDocument() ? documentView.annotationEraserWidth : whiteboard.eraserWidth;
    html = '<h3>擦除</h3><input class="wb-slider" data-wb-eraser-range type="range" min="8" max="120" step="1" value="' + eraserWidth + '"><p class="wb-note">橡皮大小：' + eraserWidth + ' px</p>';
    wbSetTool('eraser');
  } else if (key === "shape") {
    html = '<h3>图形</h3><div class="wb-popover-row">' + WB_SHAPES.map(([id, label]) => '<button data-wb-shape="' + id + '" class="' + (whiteboard.shape === id ? 'on' : '') + '">' + label + '</button>').join('') + '</div>' + wbColorRow() + '<p class="wb-note">拖动绘制图形；颜色和粗细沿用当前画笔设置。</p>';
    wbSetTool('shape');
  } else if (key === "tools") {
    html = '<h3>工具</h3><div class="wb-popover-row"><button data-wb-action="undo">撤销</button><button data-wb-action="redo">重做</button><button data-wb-action="export">导出 PNG</button></div><button class="wb-pop-main wb-pop-danger" data-wb-action="clear">清空白板</button><p class="wb-note">右键或中键拖动平移画布，滚轮缩放；固定模式下视图锁定。</p>';
  } else if (key === "open") {
    html = '<h3>打开文件</h3><button class="wb-pop-main" data-wb-action="choose-file">选择 PDF / Word / PPT / 图片</button><p class="wb-note">支持 .pdf、.docx、.pptx 和常见图片。旧版 .doc/.ppt 请先另存为新格式。</p>';
  } else if (key === "zoom") {
    const current = activeDocument() ? documentView.zoom : whiteboard.view.scale;
    html = '<h3>缩放</h3><div class="wb-zoom-line"><button data-wb-action="zoom-out">−</button><span class="wb-zoom-value">' + Math.round(current * 100) + '%</span><button data-wb-action="zoom-in">＋</button></div><button class="wb-pop-main" data-wb-action="zoom-reset">恢复 100%</button><p class="wb-pop-note">PDF/Word 100% 横向铺满，PPT 100% 竖向铺满。</p>';
  } else if (key === "toc") {
    html = '<h3>目录</h3>' + docListHtml();
  } else if (key === "list") {
    html = '<h3>' + (documentView.activeId ? "页面列表" : "已打开文件") + '</h3>' + (documentView.activeId ? docPagesHtml() : docListHtml());
  } else if (key === "page") {
    html = '<h3>页面</h3>' + docPagesHtml();
  } else if (key === "graph") {
    html = window.ClassNestGraph ? window.ClassNestGraph.panelHtml() : "";
  }
  pop.innerHTML = html;
  pop.hidden = false;
  wbPanelPosition(anchor);
  bindWbPanelActions(pop, anchor);
  const widthInput = pop.querySelector('[data-wb-width-range]');
  if (widthInput) {
    const label = pop.querySelector('.wb-note');
    widthInput.addEventListener('input', () => { if (label) label.textContent = "当前粗细：" + widthInput.value + " px"; });
  }
}

function wbPointerDown(event) {
  const canvas = whiteboard.canvas;
  if (!canvas) return;
  if (event.pointerType === "touch") {
    whiteboard.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (whiteboard.pointers.size >= 2) {
      if (whiteboard.drawing) whiteboard.drawing = null;
      const values = [...whiteboard.pointers.values()];
      whiteboard.gesture = {
        startX: (values[0].x + values[1].x) / 2,
        startY: (values[0].y + values[1].y) / 2,
        viewX: whiteboard.view.x,
        viewY: whiteboard.view.y
      };
      try { canvas.setPointerCapture(event.pointerId); } catch (_) { /* ignore */ }
      event.preventDefault();
      wbRender();
      return;
    }
  }
  if (event.button === 1 || event.button === 2 || event.altKey || event.ctrlKey || event.metaKey) {
    event.preventDefault();
    if (whiteboard.fixed) return;
    whiteboard.panning = { startX: event.clientX, startY: event.clientY, originX: whiteboard.view.x, originY: whiteboard.view.y };
    canvas.setPointerCapture(event.pointerId);
    return;
  }
  if (event.button !== 0) return;
  closeWbPanel();
  const point = wbPoint(event);
  if (whiteboard.tool === "shape") {
    whiteboard.drawing = { type: "shape", shape: whiteboard.shape, color: whiteboard.color, width: whiteboard.width, x1: point.x, y1: point.y, x2: point.x, y2: point.y };
  } else {
    whiteboard.drawing = { type: whiteboard.tool === "eraser" ? "eraser" : "pen", color: whiteboard.color, width: whiteboard.tool === "eraser" ? whiteboard.eraserWidth : whiteboard.width, points: [point] };
  }
  whiteboard.redo = [];
  canvas.setPointerCapture(event.pointerId);
  wbRender();
}

function wbPointerMove(event) {
  if (event.pointerType === "touch" && whiteboard.pointers.has(event.pointerId)) {
    whiteboard.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (whiteboard.gesture && whiteboard.pointers.size >= 2) {
      const values = [...whiteboard.pointers.values()];
      const cx = (values[0].x + values[1].x) / 2;
      const cy = (values[0].y + values[1].y) / 2;
      whiteboard.view.x = whiteboard.gesture.viewX + cx - whiteboard.gesture.startX;
      whiteboard.view.y = whiteboard.gesture.viewY + cy - whiteboard.gesture.startY;
      wbRender();
      event.preventDefault();
      return;
    }
  }
  if (whiteboard.panning) {
    whiteboard.view.x = whiteboard.panning.originX + event.clientX - whiteboard.panning.startX;
    whiteboard.view.y = whiteboard.panning.originY + event.clientY - whiteboard.panning.startY;
    wbRender();
    return;
  }
  if (!whiteboard.drawing) {
    if (whiteboard.tool === "eraser") {
      whiteboard.eraserCursor = wbPoint(event);
      wbRender();
    }
    return;
  }
  const point = wbPoint(event);
  if (whiteboard.tool === "eraser") whiteboard.eraserCursor = point;
  if (whiteboard.drawing.type === "shape") {
    whiteboard.drawing.x2 = point.x;
    whiteboard.drawing.y2 = point.y;
  } else {
    whiteboard.drawing.points.push(point);
  }
  wbRender();
}

function wbPointerUp(event) {
  if (event.pointerType === "touch") {
    whiteboard.pointers.delete(event.pointerId);
    if (whiteboard.pointers.size < 2) whiteboard.gesture = null;
    if (whiteboard.pointers.size === 0 && whiteboard.drawing) {
      const op = whiteboard.drawing;
      whiteboard.drawing = null;
      whiteboard.ops.push(op);
      wbRender();
    }
    if (event.pointerType === "touch") return;
  }
  if (whiteboard.panning) {
    whiteboard.panning = null;
    return;
  }
  if (!whiteboard.drawing) return;
  const op = whiteboard.drawing;
  whiteboard.drawing = null;
  whiteboard.ops.push(op);
  wbRender();
}

function docPointerCenter(points) {
  const values = [...points.values()];
  const a = values[0];
  const b = values[1];
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    dist: Math.hypot(a.x - b.x, a.y - b.y)
  };
}

function docPointerDown(event) {
  if (!documentView.activeId) return;
  if (event.pointerType !== "touch") return;
  documentView.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  const scroller = $("wbDocScroller");
  try { scroller.setPointerCapture(event.pointerId); } catch (_) { /* ignore */ }
  if (documentView.pointers.size === 1) {
    documentView.gesture = {
      mode: "single",
      lastX: event.clientX,
      lastY: event.clientY
    };
  } else if (documentView.pointers.size === 2) {
    const center = docPointerCenter(documentView.pointers);
    documentView.gesture = {
      mode: "two",
      startX: center.x,
      startY: center.y,
      startDist: Math.max(1, center.dist),
      scrollTop: scroller.scrollTop,
      scrollLeft: scroller.scrollLeft,
      imageX: documentView.imageX,
      imageY: documentView.imageY,
      zoom: documentView.zoom
    };
  }
  event.preventDefault();
}

function docPointerMove(event) {
  if (!documentView.pointers.has(event.pointerId)) return;
  documentView.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  const gesture = documentView.gesture;
  const doc = activeDocument();
  if (!gesture || !doc) return;
  const scroller = $("wbDocScroller");
  if (gesture.mode === "two" && documentView.pointers.size >= 2) {
    const center = docPointerCenter(documentView.pointers);
    const dx = center.x - gesture.startX;
    const dy = center.y - gesture.startY;
    if (doc.type === "image") {
      const ratio = center.dist / gesture.startDist;
      documentView.zoom = Math.max(0.5, Math.min(4, gesture.zoom * ratio));
      documentView.imageX = gesture.imageX + dx;
      documentView.imageY = gesture.imageY + dy;
      applyDocumentZoom();
    } else {
      scroller.scrollTop = gesture.scrollTop - dy;
      if (documentView.zoom > 1.001) scroller.scrollLeft = gesture.scrollLeft - dx;
    }
    event.preventDefault();
    return;
  }
  if (gesture.mode === "single" && documentView.pointers.size === 1) {
    const dy = event.clientY - gesture.lastY;
    if (doc.type !== "image") scroller.scrollTop -= dy;
    gesture.lastY = event.clientY;
    event.preventDefault();
  }
}

function docPointerUp(event) {
  if (!documentView.pointers.has(event.pointerId)) return;
  documentView.pointers.delete(event.pointerId);
  const scroller = $("wbDocScroller");
  try { scroller.releasePointerCapture(event.pointerId); } catch (_) { /* ignore */ }
  if (documentView.pointers.size === 1) {
    const remaining = [...documentView.pointers.values()][0];
    documentView.gesture = { mode: "single", lastX: remaining.x, lastY: remaining.y };
  } else if (documentView.pointers.size === 0) {
    documentView.gesture = null;
  }
  event.preventDefault();
}

function initWhiteboard() {
  whiteboard.canvas = $("whiteboardCanvas");
  if (!whiteboard.canvas) return;
  whiteboard.ctx = whiteboard.canvas.getContext("2d");
  resizeWhiteboard();
  wbSetTool("pen");
  whiteboard.canvas.addEventListener("pointerdown", wbPointerDown);
  whiteboard.canvas.addEventListener("pointermove", wbPointerMove);
  whiteboard.canvas.addEventListener("pointerup", wbPointerUp);
  whiteboard.canvas.addEventListener("pointercancel", wbPointerUp);
  whiteboard.canvas.addEventListener("pointerleave", () => {
    whiteboard.eraserCursor = null;
    wbRender();
  });
  whiteboard.canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  whiteboard.canvas.addEventListener("wheel", (event) => {
    if (whiteboard.fixed) return;
    event.preventDefault();
    const canvas = whiteboard.canvas;
    const rect = canvas.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    const beforeX = (mx - whiteboard.view.x) / whiteboard.view.scale;
    const beforeY = (my - whiteboard.view.y) / whiteboard.view.scale;
    const nextScale = Math.max(0.35, Math.min(4, whiteboard.view.scale * (event.deltaY < 0 ? 1.1 : 0.9)));
    whiteboard.view.scale = nextScale;
    whiteboard.view.x = mx - beforeX * nextScale;
    whiteboard.view.y = my - beforeY * nextScale;
    wbRender();
  }, { passive: false });
  document.querySelectorAll(".wb-center .wb-btn").forEach((button) => {
    button.classList.toggle("on", button.dataset.wbPanel === "pen");
  });
  document.querySelectorAll("[data-wb-panel]").forEach((button) => {
    button.addEventListener("click", () => openWbPanel(button.dataset.wbPanel, button));
  });
  $("wbMore").addEventListener("click", () => openWbPanel("more", $("wbMore")));
  $("wbHome").addEventListener("click", () => {
    if (state.jwt) {
      showDisplay();
      if (!state.ws) startRealtime();
      refreshState(true);
    } else {
      showLogin();
    }
  });
  $("wbMinimize").addEventListener("click", () => desktop && desktop.minimizeToTray());
  $("wbSave").addEventListener("click", () => saveCurrentContent());
  $("wbOpenFile").addEventListener("click", () => openWbPanel("open", $("wbOpenFile")));
  $("wbFileInput").addEventListener("change", async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (file) await openDocumentFile(file);
  });
  for (const [id, key] of [["wbList", "list"], ["wbToc", "toc"]]) {
    $(id).addEventListener("click", () => openWbPanel(key, $(id)));
  }
  $("wbPrev").addEventListener("click", () => {
    if (activeDocument()) docGoPage(-1);
    else openWbPanel("page", $("wbPrev"));
  });
  $("wbNext").addEventListener("click", () => {
    if (activeDocument()) docGoPage(1);
    else openWbPanel("page", $("wbNext"));
  });
  $("wbDocClose").addEventListener("click", () => showWhiteboardMode());
  $("wbDocAnnotate").addEventListener("click", () => {
    documentView.annotationMode = !documentView.annotationMode;
    $("wbDocAnnotate").classList.toggle("on", documentView.annotationMode);
    documentView.inkPages.forEach((ink) => {
      if (!ink || !ink.canvas) return;
      ink.canvas.style.pointerEvents = documentView.annotationMode ? "auto" : "none";
    });
  });
  $("wbDocSave").addEventListener("click", () => saveCurrentContent());
  $("wbDocScroller").addEventListener("pointerdown", docPointerDown);
  $("wbDocScroller").addEventListener("pointermove", docPointerMove);
  $("wbDocScroller").addEventListener("pointerup", docPointerUp);
  $("wbDocScroller").addEventListener("pointercancel", docPointerUp);
  $("wbDocScroller").addEventListener("scroll", () => {
    if (!documentView.activeId || !documentView.pageEls.length) return;
    const scroller = $("wbDocScroller");
    const scrollerTop = scroller.getBoundingClientRect().top;
    let index = 0;
    documentView.pageEls.forEach((el, i) => { if (el.getBoundingClientRect().top - scrollerTop <= 30) index = i; });
    if (index !== documentView.pageIndex) {
      documentView.pageIndex = index;
      docUpdateMeta();
    }
  });
  document.addEventListener("pointerdown", (event) => {
    const pop = $("wbPopover");
    if (!pop || pop.hidden) return;
    if (!pop.contains(event.target) && !event.target.closest("[data-wb-panel],#wbMore")) closeWbPanel();
  });
  window.addEventListener("resize", resizeWhiteboard);
}

window.addEventListener("resize", scheduleHomeworkFit);

async function init() {
  tickClock();
  setInterval(tickClock, 1000);
  const hasWhiteboard = Boolean($("whiteboard"));
  if (hasWhiteboard) {
    initWhiteboard();
    showWhiteboard();
  }
  if (!desktop) {
    setLoginError("请通过班级小窝大屏客户端启动。");
    $("loginBtn").disabled = true;
    return;
  }
  const config = await desktop.getConfig();
  state.server = config.server || "";
  state.accessToken = config.token || "";
  mathConfig.appKey = config.myscriptAppKey || "";
  mathConfig.hmacKey = config.myscriptHmacKey || "";
  $("server").value = state.server;
  $("token").value = state.accessToken;
  $("appVersion").textContent = "客户端 v" + (config.version || "1.0.0");
  desktop.onUpdateStatus(handleUpdateStatus);
  desktop.onOpenWhiteboard(() => {
    stopRealtime();
    showWhiteboard();
    showWhiteboardMode();
  });
  desktop.checkUpdates();
  if (!hasWhiteboard) {
    if (state.server && state.accessToken) {
      const ok = await loginWithToken({ silent: true });
      if (!ok) showLogin();
    } else {
      showLogin();
    }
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
const backBtn = $("backBtn");
if (backBtn) backBtn.addEventListener("click", () => {
  stopRealtime();
  showWhiteboard();
});
const loginClose = $("loginClose");
if (loginClose) loginClose.addEventListener("click", () => showWhiteboard());
const displayClose = $("displayClose");
if (displayClose) displayClose.addEventListener("click", () => {
  stopRealtime();
  showWhiteboard();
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
  showWhiteboard();
  showLogin();
});
$("updateBtn").addEventListener("click", () => {
  if (desktop) desktop.installUpdate();
});
$("graphFormulaOk").addEventListener("click", submitGraphFormula);
$("graphFormulaCancel").addEventListener("click", closeGraphModal);
$("graphFormulaInput").addEventListener("keydown", (event) => {
  if (event.key === "Enter") submitGraphFormula();
  else if (event.key === "Escape") closeGraphModal();
});
$("graphModal").addEventListener("click", (event) => {
  if (event.target === $("graphModal")) closeGraphModal();
});
$("writeCanvas").addEventListener("pointerdown", (event) => {
  event.preventDefault();
  const canvas = writeCanvasEl();
  if (canvas.setPointerCapture) canvas.setPointerCapture(event.pointerId);
  const p = writePoint(event);
  writeCurrent = { x: [p.x], y: [p.y] };
  writeStrokes.push(writeCurrent);
  redrawWriteCanvas();
});
$("writeCanvas").addEventListener("pointermove", (event) => {
  if (!writeCurrent) return;
  const p = writePoint(event);
  writeCurrent.x.push(p.x);
  writeCurrent.y.push(p.y);
  redrawWriteCanvas();
});
$("writeCanvas").addEventListener("pointerup", () => { writeCurrent = null; });
$("writeCanvas").addEventListener("pointercancel", () => { writeCurrent = null; });
$("writeClear").addEventListener("click", writeClear);
$("writeCancel").addEventListener("click", closeWriteModal);
$("writeRecognize").addEventListener("click", recognizeHandwriting);
$("writeApply").addEventListener("click", applyHandwrittenFormula);
$("writeModal").addEventListener("click", (event) => {
  if (event.target === $("writeModal")) closeWriteModal();
});

init().catch((error) => {
  setLoginError(String((error && error.message) || error));
  showWhiteboard();
  showLogin();
});
