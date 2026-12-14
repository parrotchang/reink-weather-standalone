import { createTheme } from '@mui/material/styles';

export const appTheme = createTheme({
  palette: {
    mode: 'light',
    primary: {
      main: '#0284c7',
      dark: '#0369a1',
      light: '#38bdf8',
      contrastText: '#ffffff',
    },
    secondary: {
      main: '#0f766e',
      dark: '#115e59',
      light: '#2dd4bf',
    },
    warning: {
      main: '#d97706',
    },
    error: {
      main: '#dc2626',
    },
    success: {
      main: '#15803d',
    },
    background: {
      default: '#f1f5f9',
      paper: '#ffffff',
    },
    text: {
      primary: '#0f172a',
      secondary: '#475569',
    },
    divider: '#e2e8f0',
  },
  shape: {
    borderRadius: 10,
  },
  typography: {
    fontFamily: [
      '"Noto Sans TC"',
      'system-ui',
      '-apple-system',
      'BlinkMacSystemFont',
      '"Segoe UI"',
      'Roboto',
      'sans-serif',
    ].join(','),
    h4: {
      fontWeight: 700,
      letterSpacing: '-0.015em',
    },
    h5: {
      fontWeight: 700,
      letterSpacing: '-0.01em',
    },
    h6: {
      fontWeight: 700,
    },
    subtitle1: {
      fontWeight: 600,
    },
    button: {
      textTransform: 'none',
      fontWeight: 600,
    },
  },
  components: {
    MuiCard: {
      defaultProps: {
        elevation: 0,
      },
      styleOverrides: {
        root: {
          border: '1px solid #e2e8f0',
          borderRadius: 12,
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        outlined: {
          borderColor: '#e2e8f0',
        },
      },
    },
    MuiButton: {
      defaultProps: {
        disableElevation: true,
      },
      styleOverrides: {
        root: {
          borderRadius: 8,
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          fontWeight: 600,
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        head: {
          fontWeight: 700,
          color: '#334155',
          backgroundColor: '#f8fafc',
        },
      },
    },
    MuiDrawer: {
      styleOverrides: {
        paper: {
          borderRightColor: '#e2e8f0',
        },
      },
    },
  },
});

/**
 * 電子紙（E-Ink）專用主題：純黑白高對比、粗邊框、無動畫與陰影、加大觸控區域。
 * 電子紙螢幕刷新慢且易殘影，過渡動畫與淡色漸層都會變成拖影，因此全部關閉。
 */
export const einkTheme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: '#000000', dark: '#000000', light: '#000000', contrastText: '#ffffff' },
    secondary: { main: '#000000', contrastText: '#ffffff' },
    error: { main: '#000000' },
    warning: { main: '#000000' },
    success: { main: '#000000' },
    info: { main: '#000000' },
    background: { default: '#ffffff', paper: '#ffffff' },
    text: { primary: '#000000', secondary: '#222222', disabled: '#666666' },
    divider: '#000000',
  },
  shape: { borderRadius: 4 },
  transitions: {
    create: () => 'none',
  },
  typography: {
    fontFamily: [
      '"Noto Sans TC"',
      '"Noto Sans CJK TC"',
      '"Noto Sans CJK JP"',
      '"Droid Sans Fallback"',
      'sans-serif',
    ].join(','),
    fontSize: 15,
    h4: { fontWeight: 800 },
    h5: { fontWeight: 800 },
    h6: { fontWeight: 800 },
    button: { textTransform: 'none', fontWeight: 700 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        '*, *::before, *::after': {
          transition: 'none !important',
          animation: 'none !important',
          scrollBehavior: 'auto !important',
          WebkitTapHighlightColor: 'transparent',
        },
        body: { backgroundColor: '#ffffff', color: '#000000' },
      },
    },
    MuiButtonBase: { defaultProps: { disableRipple: true, disableTouchRipple: true } },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { minHeight: 44, border: '2px solid #000000', borderRadius: 6 },
        outlined: { borderWidth: 2 },
        contained: { backgroundColor: '#000000', color: '#ffffff' },
      },
    },
    MuiIconButton: { styleOverrides: { root: { minWidth: 44, minHeight: 44 } } },
    MuiCard: {
      defaultProps: { elevation: 0 },
      styleOverrides: { root: { border: '2px solid #000000', borderRadius: 6 } },
    },
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: { root: { backgroundImage: 'none' }, outlined: { borderColor: '#000000', borderWidth: 2 } },
    },
    MuiAppBar: {
      defaultProps: { elevation: 0 },
      styleOverrides: { root: { backgroundColor: '#ffffff', color: '#000000', borderBottom: '2px solid #000000' } },
    },
    MuiDrawer: { styleOverrides: { paper: { borderRight: '2px solid #000000' } } },
    MuiChip: {
      styleOverrides: {
        root: { fontWeight: 700, border: '1.5px solid #000000', backgroundColor: '#ffffff', color: '#000000' },
        filled: { backgroundColor: '#ffffff' },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: { border: '2px solid #000000', backgroundColor: '#ffffff', color: '#000000' },
        filled: { backgroundColor: '#000000', color: '#ffffff' },
        icon: { color: 'inherit' },
      },
    },
    MuiTableCell: { styleOverrides: { head: { fontWeight: 800, backgroundColor: '#ffffff', borderBottom: '2px solid #000000' } } },
    MuiOutlinedInput: { styleOverrides: { notchedOutline: { borderColor: '#000000', borderWidth: 2 } } },
    MuiSwitch: {
      styleOverrides: {
        track: { backgroundColor: '#888888', opacity: 1 },
        switchBase: { '&.Mui-checked + .MuiSwitch-track': { backgroundColor: '#000000', opacity: 1 } },
      },
    },
    MuiListItemButton: {
      styleOverrides: {
        root: { minHeight: 52, '&.Mui-selected': { backgroundColor: '#000000', color: '#ffffff' }, '&.Mui-selected .MuiListItemIcon-root': { color: '#ffffff' } },
      },
    },
  },
});
