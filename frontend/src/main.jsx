import React, { useMemo } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { CssBaseline, StyledEngineProvider, ThemeProvider } from "@mui/material";
import { AppProvider, useApp } from "./state/AppContext.jsx";
import { createAppTheme } from "./theme.js";
import App from "./App.jsx";
import "./styles.css";

function ThemedApp() {
  const { uiPrefs } = useApp();
  const theme = useMemo(() => createAppTheme(uiPrefs.theme), [uiPrefs.theme]);
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <App />
    </ThemeProvider>
  );
}

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <StyledEngineProvider injectFirst>
      <HashRouter>
        <AppProvider>
          <ThemedApp />
        </AppProvider>
      </HashRouter>
    </StyledEngineProvider>
  </React.StrictMode>
);
