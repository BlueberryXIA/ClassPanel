import { createTheme } from "@mui/material/styles";

const THEME_COLORS = {
  warm: {
    accent: "#ff8f7a", soft: "#ffe4d4", bg: "#fff7ef",
    border: "#ecd9cd", paper: "#fffdfa", secondary: "#ffcf6b"
  },
  mint: {
    accent: "#52b9a4", soft: "#dff4ee", bg: "#f3fbf8",
    border: "#cfe9df", paper: "#fbfffd", secondary: "#8ed8c4"
  },
  sky: {
    accent: "#5b9fe0", soft: "#e2f0ff", bg: "#f4f9ff",
    border: "#d3e5f4", paper: "#fbfdff", secondary: "#8cc0ee"
  },
  rose: {
    accent: "#d97897", soft: "#ffe2eb", bg: "#fff6f9",
    border: "#f0d4df", paper: "#fffbfc", secondary: "#eda0b8"
  },
  violet: {
    accent: "#8971d8", soft: "#ebe4ff", bg: "#f8f5ff",
    border: "#e0d7f5", paper: "#fdfbff", secondary: "#b5a5ec"
  }
};

export function themeColors(key) {
  return THEME_COLORS[key] || THEME_COLORS.warm;
}

export function createAppTheme(themeKey = "warm") {
  const colors = themeColors(themeKey);
  return createTheme({
    palette: {
      mode: "light",
      primary: { main: colors.accent, contrastText: "#ffffff" },
      secondary: { main: colors.secondary, contrastText: "#5d4a35" },
      background: { default: colors.bg, paper: colors.paper },
      text: { primary: "#4f3a35", secondary: "#75666d" },
      divider: colors.border,
      success: { main: "#1f9d7d" },
      warning: { main: "#9c6a12" },
      error: { main: "#d9697a" }
    },
    shape: { borderRadius: 14 },
    typography: {
      fontFamily: '"PingFang SC","Microsoft YaHei",system-ui,-apple-system,"Segoe UI",sans-serif',
      button: { textTransform: "none", fontWeight: 800 },
      h1: { fontWeight: 800 },
      h2: { fontWeight: 800 },
      h3: { fontWeight: 800 }
    },
    components: {
      MuiButton: {
        defaultProps: { disableElevation: true, disableRipple: false },
        styleOverrides: { root: { fontFamily: "inherit" } }
      },
      MuiPaper: {
        styleOverrides: { root: { backgroundImage: "none" } }
      },
      MuiInputBase: {
        styleOverrides: {
          root: {
            fontFamily: "inherit",
            "& input::placeholder, & textarea::placeholder": { color: "#887870", opacity: 1 }
          }
        }
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: { backgroundColor: colors.paper, borderRadius: 11 },
          notchedOutline: { borderColor: colors.border }
        }
      },
      MuiTooltip: {
        styleOverrides: { tooltip: { fontSize: 12, fontWeight: 600 } }
      },
      MuiDialog: {
        styleOverrides: { paper: { borderRadius: 22, backgroundImage: "none" } }
      }
    }
  });
}

// 默认主题，供需要静态主题的代码使用。
export const muiTheme = createAppTheme("warm");
