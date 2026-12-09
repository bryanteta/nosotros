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
  },
  dark: {
    paper: '#0E1515',
    card: '#162020',
    ink: '#E6EFEE',
    muted: '#8EA3A3',
    line: '#243232',
    teal: '#4F9A98',
    tealDeep: '#8FCFCC',
    tealSoft: '#1D3332',
    coral: '#EE858B',
    coralSoft: '#3A2224',
    success: '#5BBE8A',
  },
};

export type Palette = typeof palette.light;
