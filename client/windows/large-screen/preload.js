const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("classNest", {
  getConfig: () => ipcRenderer.invoke("config:get"),
  saveConfig: (payload) => ipcRenderer.invoke("config:save", payload),
  clearConfig: () => ipcRenderer.invoke("config:clear"),
  apiRequest: (payload) => ipcRenderer.invoke("api:request", payload),
  publishTimetable: (payload) => ipcRenderer.invoke("state:publish", payload),
  clearTimetable: () => ipcRenderer.invoke("state:clear"),
  showNotification: (payload) => ipcRenderer.invoke("notification:show", payload),
  minimizeToTray: () => ipcRenderer.invoke("window:minimize"),
  showWindow: () => ipcRenderer.invoke("window:show"),
  quit: () => ipcRenderer.invoke("app:quit"),
  checkUpdates: () => ipcRenderer.invoke("update:check"),
  installUpdate: () => ipcRenderer.invoke("update:install"),
  onUpdateStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("update:status", listener);
    return () => ipcRenderer.removeListener("update:status", listener);
  }
});
