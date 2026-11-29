const { app, BrowserWindow, Menu, Tray, Notification, nativeImage, ipcMain, safeStorage, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const { autoUpdater } = require("electron-updater");

app.setAppUserModelId("com.blueberry.classnest.large-screen");

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let tray = null;
let isQuitting = false;
let updateTimer = null;
let savedConfig = { server: "", token: "" };
let currentTimetable = null;
let localApi = null;
const LOCAL_API_PORT = 32123;

const iconPng = path.join(__dirname, "assets", "icon-32.png");
const iconWindow = path.join(__dirname, "assets", process.platform === "win32" ? "icon.ico" : "icon.png");
const configFile = () => path.join(app.getPath("userData"), "client-config.json");

function normalizeServer(value) {
  let raw = String(value || "").trim();
  if (!raw) return "";
  if (!/^https?:\/\//i.test(raw)) raw = "http://" + raw;
  raw = raw.replace(/\/+$/, "");
  if (/\/api$/i.test(raw)) raw = raw.slice(0, -4).replace(/\/+$/, "");
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    const pathname = parsed.pathname.replace(/\/+$/, "");
    return parsed.origin + pathname;
  } catch (_) {
    return "";
  }
}

function encryptToken(token) {
  if (!token) return null;
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return { encrypted: true, value: safeStorage.encryptString(String(token)).toString("base64") };
    }
  } catch (_) { /* fall through */ }
  return { encrypted: false, value: String(token) };
}

function decryptToken(value) {
  if (!value || !value.value) return "";
  try {
    if (value.encrypted) return safeStorage.decryptString(Buffer.from(value.value, "base64"));
    return String(value.value);
  } catch (_) {
    return "";
  }
}

function readSavedConfig() {
  try {
    const raw = fs.readFileSync(configFile(), "utf8");
    const data = JSON.parse(raw);
    return { server: normalizeServer(data.server) || String(data.server || ""), token: decryptToken(data.token) };
  } catch (_) {
    return { server: "", token: "" };
  }
}

function writeSavedConfig(server, token) {
  const file = configFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const body = JSON.stringify({ server: normalizeServer(server) || String(server || ""), token: encryptToken(token), savedAt: new Date().toISOString() }, null, 2);
  fs.writeFileSync(file, body, { mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch (_) { /* ignore */ }
}

function sendUpdateStatus(status) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("update:status", status);
  }
}

async function apiRequest({ server, path: apiPath, method = "GET", body, token, timeout = 15000 }) {
  const base = normalizeServer(server);
  if (!base) return { ok: false, status: 0, error: "服务器地址无效" };
  if (!apiPath || !apiPath.startsWith("/api/") || apiPath.includes("..")) {
    return { ok: false, status: 0, error: "接口路径无效" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = "Bearer " + token;
    const response = await fetch(base + apiPath, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal
    });
    const text = await response.text();
    let data = text;
    try { data = text ? JSON.parse(text) : null; } catch (_) { /* keep text */ }
    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    return { ok: false, status: 0, error: error && error.name === "AbortError" ? "连接超时" : String((error && error.message) || error) };
  } finally {
    clearTimeout(timer);
  }
}

function configureUpdater(server) {
  const base = normalizeServer(server);
  if (!base || !app.isPackaged) {
    if (!app.isPackaged) sendUpdateStatus({ state: "dev", message: "开发模式不检查更新" });
    return;
  }
  try {
    autoUpdater.setFeedURL({ provider: "generic", url: base + "/client-updates" });
    autoUpdater.checkForUpdates().catch((error) => sendUpdateStatus({ state: "error", message: String((error && error.message) || error) }));
  } catch (error) {
    sendUpdateStatus({ state: "error", message: String((error && error.message) || error) });
  }
}

function startUpdateTimer() {
  if (updateTimer) clearInterval(updateTimer);
  if (!app.isPackaged) return;
  updateTimer = setInterval(() => {
    if (savedConfig.server) configureUpdater(savedConfig.server);
  }, 30 * 60 * 1000);
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.show();
  mainWindow.setFullScreen(true);
  mainWindow.focus();
}

function hideToTray() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.hide();
}

function createTray() {
  const image = nativeImage.createFromPath(iconPng);
  tray = new Tray(image);
  tray.setToolTip("班级小窝大屏");
  const menu = Menu.buildFromTemplate([
    { label: "打开全屏总览", click: showWindow },
    { label: "最小化到托盘", click: hideToTray },
    { type: "separator" },
    { label: "检查客户端更新", click: () => configureUpdater(savedConfig.server) },
    { type: "separator" },
    { label: "退出班级小窝", click: () => { isQuitting = true; app.quit(); } }
  ]);
  tray.setContextMenu(menu);
  tray.on("double-click", showWindow);
  tray.on("click", () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) hideToTray(); else showWindow();
  });
}

function writeJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(body);
}

function startLocalApi() {
  if (localApi) return;
  localApi = http.createServer((req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" });
      res.end();
      return;
    }
    if (req.method !== "GET") {
      writeJson(res, 405, { ok: false, error: "method_not_allowed" });
      return;
    }
    if (req.url === "/" || req.url === "/health") {
      writeJson(res, 200, {
        ok: true,
        service: "class-nest-bigscreen",
        hasTimetable: !!currentTimetable,
        className: currentTimetable ? currentTimetable.className : null,
        updatedAt: currentTimetable ? currentTimetable.updatedAt : null
      });
      return;
    }
    if (req.url === "/timetable") {
      if (!currentTimetable) {
        writeJson(res, 503, { ok: false, error: "timetable_not_ready", message: "大屏客户端还没有读取到课程表" });
        return;
      }
      writeJson(res, 200, { ok: true, ...currentTimetable });
      return;
    }
    writeJson(res, 404, { ok: false, error: "not_found" });
  });
  localApi.on("error", (error) => {
    console.error("[class-nest] local timetable API failed:", error.message);
  });
  localApi.listen(LOCAL_API_PORT, "127.0.0.1", () => {
    console.log(`[class-nest] timetable API: http://127.0.0.1:${LOCAL_API_PORT}/timetable`);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1920,
    height: 1080,
    show: false,
    fullscreen: true,
    autoHideMenuBar: true,
    backgroundColor: "#fff8ef",
    icon: iconWindow,
    title: "班级小窝大屏",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });
  Menu.setApplicationMenu(null);
  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    mainWindow.setFullScreen(true);
  });
  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      hideToTray();
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("file://")) event.preventDefault();
  });
}

app.on("second-instance", showWindow);

app.whenReady().then(() => {
  savedConfig = readSavedConfig();
  createWindow();
  createTray();
  startLocalApi();
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("checking-for-update", () => sendUpdateStatus({ state: "checking", message: "正在检查更新…" }));
  autoUpdater.on("update-available", (info) => sendUpdateStatus({ state: "available", version: info && info.version, message: "发现新版本，正在下载…" }));
  autoUpdater.on("update-not-available", () => sendUpdateStatus({ state: "latest", message: "已是最新版本" }));
  autoUpdater.on("download-progress", (progress) => sendUpdateStatus({ state: "downloading", percent: Math.round(progress.percent || 0) }));
  autoUpdater.on("update-downloaded", (info) => sendUpdateStatus({ state: "downloaded", version: info && info.version, message: "新版本已下载，可立即重启安装" }));
  autoUpdater.on("error", (error) => sendUpdateStatus({ state: "error", message: String((error && error.message) || error) }));
  if (savedConfig.server) configureUpdater(savedConfig.server);
  startUpdateTimer();
});

app.on("activate", showWindow);
app.on("window-all-closed", () => { /* keep running in tray */ });
app.on("before-quit", () => {
  isQuitting = true;
  if (updateTimer) clearInterval(updateTimer);
  if (localApi) {
    try { localApi.close(); } catch (_) { /* ignore */ }
    localApi = null;
  }
});

ipcMain.handle("config:get", () => ({ ...savedConfig, version: app.getVersion() }));
ipcMain.handle("config:save", async (_event, payload) => {
  const server = normalizeServer(payload && payload.server);
  const token = String((payload && payload.token) || "").trim();
  if (!server || !token) return { ok: false, error: "服务器地址和班级令牌不能为空" };
  savedConfig = { server, token };
  writeSavedConfig(server, token);
  configureUpdater(server);
  return { ok: true, server };
});
ipcMain.handle("config:clear", () => {
  savedConfig = { server: "", token: "" };
  try { fs.unlinkSync(configFile()); } catch (_) { /* ignore */ }
  return { ok: true };
});
ipcMain.handle("api:request", (_event, params) => apiRequest(params || {}));
ipcMain.handle("state:publish", (_event, data) => {
  if (!data || !data.week) return false;
  currentTimetable = {
    className: String(data.className || "班级"),
    classId: data.classId ? Number(data.classId) : null,
    updatedAt: String(data.updatedAt || new Date().toISOString()),
    week: data.week
  };
  return true;
});
ipcMain.handle("state:clear", () => { currentTimetable = null; return true; });
ipcMain.handle("notification:show", (_event, payload) => {
  try {
    if (!Notification.isSupported()) return false;
    const title = String((payload && payload.title) || "通知").trim() || "通知";
    const body = String((payload && payload.body) || "").trim();
    if (!body) return false;
    const notification = new Notification({
      title,
      body,
      icon: iconPng,
      silent: false,
      timeoutType: "default"
    });
    notification.on("click", showWindow);
    notification.show();
    return true;
  } catch (error) {
    console.error("[class-nest] notification failed:", error.message);
    return false;
  }
});
ipcMain.handle("window:minimize", () => { hideToTray(); return true; });
ipcMain.handle("window:show", () => { showWindow(); return true; });
ipcMain.handle("app:quit", () => { isQuitting = true; app.quit(); return true; });
ipcMain.handle("update:check", () => { configureUpdater(savedConfig.server); return true; });
ipcMain.handle("update:install", () => {
  try {
    autoUpdater.quitAndInstall(false, true);
    return true;
  } catch (_) {
    return false;
  }
});
