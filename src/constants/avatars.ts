export type HairStyle = 'long' | 'short' | 'bob' | 'curly' | 'bun' | 'buzz';

export interface AvatarDef {
  id: string;
  name: string;
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  shirt: string;
  bg: string;
  /** Degradado del fondo en modo oscuro: centro y borde */
  bgDark: [string, string];
}

export const AVATARS: AvatarDef[] = [
  { id: 'luna', name: 'Luna', skin: '#F6D2B8', hair: '#5B3A29', hairStyle: 'long', shirt: '#8CC7C4', bg: '#E3F1F0', bgDark: ['#1F4A4C', '#12282E'] },
  { id: 'sol', name: 'Sol', skin: '#E9B98F', hair: '#2B1D16', hairStyle: 'short', shirt: '#F0A07A', bg: '#FCEBDD', bgDark: ['#5A3524', '#2E1D1B'] },
  { id: 'nube', name: 'Nube', skin: '#FBE0CC', hair: '#D9A55B', hairStyle: 'bob', shirt: '#B9A6E0', bg: '#EEE8F8', bgDark: ['#2E2F66', '#1E2342'] },
  { id: 'mar', name: 'Mar', skin: '#C98E66', hair: '#1F1A17', hairStyle: 'curly', shirt: '#6FA8DC', bg: '#E2EEF9', bgDark: ['#23446A', '#14253C'] },
  { id: 'miel', name: 'Miel', skin: '#F1C7A5', hair: '#A0522D', hairStyle: 'bun', shirt: '#E8A0B4', bg: '#FBE6EC', bgDark: ['#5A2A40', '#2D1926'] },
  { id: 'bosque', name: 'Bosque', skin: '#8D5A3B', hair: '#141010', hairStyle: 'buzz', shirt: '#7FB77E', bg: '#E5F2E4', bgDark: ['#24492F', '#14271C'] },
];

export function getAvatar(id: string | null | undefined): AvatarDef {
  return AVATARS.find((a) => a.id === id) ?? AVATARS[0];
}
