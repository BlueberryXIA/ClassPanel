const { WebSocketServer, WebSocket } = require("ws");
const jwt = require("jsonwebtoken");
const { config } = require("./config");

let wss = null;
let heartbeat = null;

function rejectUpgrade(socket, status, message) {
  try {
    socket.write(
      `HTTP/1.1 ${status} ${message}\r\n` +
      "Connection: close\r\n" +
      "Content-Type: text/plain; charset=utf-8\r\n\r\n" +
      message
    );
  } catch (_) {
    /* ignore */
  }
  socket.destroy();
}

async function authenticateUpgrade(request) {
  let url;
  try {
    url = new URL(request.url || "", "http://localhost");
  } catch (_) {
    return null;
  }
  if (url.pathname !== "/api/ws") return null;

  const token = String(url.searchParams.get("token") || "").trim();
  if (!token) return null;

  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch (_) {
    return null;
  }
  if (payload.role !== "class_display") return null;

  const classId = Number(payload.classId);
  if (!Number.isInteger(classId) || classId < 1) return null;

  try {
    if (config.local) {
      const { getStore } = require("./local/store");
      const store = await getStore();
      if (!store) return null;
      const cls = await store.getClass();
      if (!cls || cls.status !== "active" || classId !== 1) return null;
    } else {
      const { query } = require("./db");
      const rows = await query("SELECT status FROM classes WHERE id = ? LIMIT 1", [classId]);
      if (!rows.length || rows[0].status !== "active") return null;
    }
  } catch (_) {
    return null;
  }
  return { classId, tokenPayload: payload };
}

function attach(server) {
  if (wss) return wss;

  wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    authenticateUpgrade(request)
      .then((auth) => {
        if (!auth) {
          rejectUpgrade(socket, 401, "Unauthorized");
          return;
        }
        wss.handleUpgrade(request, socket, head, (ws) => {
          ws.classId = auth.classId;
          ws.isAlive = true;
          wss.emit("connection", ws, request);
        });
      })
      .catch(() => rejectUpgrade(socket, 401, "Unauthorized"));
  });

  wss.on("connection", (ws) => {
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });
    ws.on("error", () => { /* 连接级错误由 close 处理 */ });
    ws.on("message", (raw) => {
      // 浏览器客户端可发送 ping 文本；服务端只回应心跳。
      if (String(raw) === "ping") {
        try { ws.send(JSON.stringify({ type: "pong", at: Date.now() })); } catch (_) { /* ignore */ }
      }
    });
    try {
      ws.send(JSON.stringify({ type: "ready", classId: ws.classId, at: Date.now() }));
    } catch (_) {
      /* ignore */
    }
  });

  heartbeat = setInterval(() => {
    if (!wss) return;
    wss.clients.forEach((ws) => {
      if (ws.isAlive === false) {
        try { ws.terminate(); } catch (_) { /* ignore */ }
        return;
      }
      ws.isAlive = false;
      try { ws.ping(); } catch (_) { /* ignore */ }
    });
  }, 30000);
  if (heartbeat.unref) heartbeat.unref();

  return wss;
}

function broadcastState(classId, data) {
  if (!wss) return;
  const target = Number(classId);
  if (!Number.isInteger(target)) return;
  const message = JSON.stringify({
    type: "state",
    classId: target,
    revision: data && data.revision != null ? Number(data.revision) : undefined,
    updatedAt: data && data.updatedAt ? data.updatedAt : new Date().toISOString(),
    payload: data && data.payload ? data.payload : {}
  });
  wss.clients.forEach((ws) => {
    if (ws.readyState !== WebSocket.OPEN || Number(ws.classId) !== target) return;
    try { ws.send(message); } catch (_) { /* ignore */ }
  });
}

function close() {
  if (heartbeat) clearInterval(heartbeat);
  heartbeat = null;
  if (wss) {
    wss.clients.forEach((ws) => {
      try { ws.close(1001, "server shutdown"); } catch (_) { /* ignore */ }
    });
    try { wss.close(); } catch (_) { /* ignore */ }
    wss = null;
  }
}

module.exports = { attach, broadcastState, close };
