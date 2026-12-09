export interface PresetPoke {
  key: string;
  emoji: string;
  message: string;
}

export const PRESET_POKES: PresetPoke[] = [
  { key: 'miss_you', emoji: '❤️', message: 'Te extraño' },
  { key: 'ate', emoji: '🍜', message: '¿Ya comiste?' },
  { key: 'hug', emoji: '🤗', message: 'Quiero un abrazo' },
  { key: 'call', emoji: '📞', message: 'Llámame' },
  { key: 'thinking', emoji: '💭', message: 'Pensando en ti' },
  { key: 'kiss', emoji: '💋', message: '¡Un besito!' },
];

export const AVATAR_TAP_MESSAGE = '👆 Toc, toc… ¡te estoy pensando!';
export const BUZZ_MESSAGE = '⚡ ¡Bzzz! Zumbido rápido';
export const CUSTOM_MESSAGE_MAX = 120;
export const ARRIVED_MESSAGE = '🏠 ¡Llegué a casa!';
