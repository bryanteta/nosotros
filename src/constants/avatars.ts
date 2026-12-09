export type HairStyle = 'long' | 'short' | 'bob' | 'curly' | 'bun' | 'buzz';

export interface AvatarDef {
  id: string;
  name: string;
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  shirt: string;
  bg: string;
}

export const AVATARS: AvatarDef[] = [
  { id: 'luna', name: 'Luna', skin: '#F6D2B8', hair: '#5B3A29', hairStyle: 'long', shirt: '#8CC7C4', bg: '#E3F1F0' },
  { id: 'sol', name: 'Sol', skin: '#E9B98F', hair: '#2B1D16', hairStyle: 'short', shirt: '#F0A07A', bg: '#FCEBDD' },
  { id: 'nube', name: 'Nube', skin: '#FBE0CC', hair: '#D9A55B', hairStyle: 'bob', shirt: '#B9A6E0', bg: '#EEE8F8' },
  { id: 'mar', name: 'Mar', skin: '#C98E66', hair: '#1F1A17', hairStyle: 'curly', shirt: '#6FA8DC', bg: '#E2EEF9' },
  { id: 'miel', name: 'Miel', skin: '#F1C7A5', hair: '#A0522D', hairStyle: 'bun', shirt: '#E8A0B4', bg: '#FBE6EC' },
  { id: 'bosque', name: 'Bosque', skin: '#8D5A3B', hair: '#141010', hairStyle: 'buzz', shirt: '#7FB77E', bg: '#E5F2E4' },
];

export function getAvatar(id: string | null | undefined): AvatarDef {
  return AVATARS.find((a) => a.id === id) ?? AVATARS[0];
}
