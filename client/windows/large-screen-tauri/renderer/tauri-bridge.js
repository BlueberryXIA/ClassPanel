/* Tauri bridge: keeps the existing renderer API compatible. */
(function () {
  const tauri = window.__TAURI__;
  if (!tauri || !tauri.core || !tauri.core.invoke) {
    window.classNest = null;
    return;
  }
  const invoke = tauri.core.invoke;
  const listen = tauri.event && tauri.event.listen;
  window.classNest = {
    getConfig: () => invoke("get_config"),
    saveConfig: (payload) => invoke("save_config", { server: payload && payload.server, token: payload && payload.token }),
    clearConfig: () => invoke("clear_config"),
    apiRequest: (payload) => invoke("api_request", { payload }),
    recognizeMath: (strokes, width, height) => invoke("recognize_math", { strokes, width, height }).catch((error) => ({ ok: false, error: String(error) })),
    saveMathConfig: (appKey, hmacKey) => invoke("save_math_config", { appKey, hmacKey }),
    publishTimetable: (payload) => invoke("publish_timetable", { payload }),
    clearTimetable: () => invoke("clear_timetable"),
    showNotification: (payload) => invoke("show_notification", { payload }),
    minimizeToTray: () => invoke("minimize_to_tray"),
    showWindow: () => invoke("show_window"),
    openOverlay: () => invoke("open_overlay"),
    closeOverlay: () => invoke("close_overlay"),
    expandFloating: () => invoke("expand_floating"),
    collapseFloating: () => invoke("collapse_floating"),
    quit: () => invoke("quit_app"),
    confirmQuit: () => invoke("confirm_quit_app"),
    checkUpdates: () => invoke("check_updates"),
    installUpdate: () => invoke("install_update"),
    openFile: () => invoke("open_file_dialog"),
    openConfig: () => invoke("open_config_dialog"),
    saveFile: (payload) => invoke("save_file_dialog", payload),
    writeFilePath: (payload) => invoke("write_file_path", payload),
    captureScreen: () => invoke("capture_screen"),
    officeToPdf: (payload) => invoke("office_to_pdf", payload),
    onUpdateStatus: (callback) => {
      if (!listen) return Promise.resolve(() => {});
      return listen("update-status", (event) => callback(event.payload));
    },
    onOpenWhiteboard: (callback) => {
      if (!listen) return Promise.resolve(() => {});
      return listen("open-whiteboard", () => callback());
    },
    onOpenOverlay: (callback) => {
      if (!listen) return Promise.resolve(() => {});
      return listen("open-overlay", () => callback());
    }
  };
})();
