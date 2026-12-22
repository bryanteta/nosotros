/** Colores en JS (para íconos, SVG y props que no aceptan className). Coinciden con tailwind.config.js */
export const palette = {
  light: {
    paper: '#F3F7F6',
    card: '#FFFFFF',
    ink: '#14211F',
    muted: '#64787A',
    line: '#DCE7E6',
    teal: '#4F9A98',
    tealDeep: '#2F6E6C',
    tealSoft: '#DDEEED',
    coral: '#E26D74',
    coralSoft: '#FBE3E4',
    success: '#3E9B6B',
    /** Relleno verde para texto o íconos blancos */
    fill: '#2F6E6C',
    ring: '#4F9A9866',
    ringInner: '#DDEEED',
  },
  dark: {
    paper: '#02050B',
    card: '#0A1319',
    ink: '#F1F5F7',
    muted: '#8F9AA3',
    line: '#242C32',
    teal: '#3FA595',
    tealDeep: '#7FCBBE',
    tealSoft: '#0C2622',
    coral: '#FD6B6E',
    coralSoft: '#2C1115',
    success: '#4FBF87',
    fill: '#19675A',
    ring: '#3E5773',
    ringInner: '#091321',
  },
};

export type Palette = typeof palette.light;
