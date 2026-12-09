import React from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

type Props = Omit<PressableProps, 'style'> & {
  className?: string;
  style?: StyleProp<ViewStyle>;
  /** Cuánto se hunde al presionar */
  scaleTo?: 0.9 | 0.96;
};

// Clases literales para que Tailwind las genere
const PRESS_CLASS: Record<NonNullable<Props['scaleTo']>, string> = {
  0.9: 'active:scale-90 active:opacity-90',
  0.96: 'active:scale-[0.97] active:opacity-90',
};

/**
 * Pressable que se hunde un poco al tocarlo. Usa las clases `active:` de
 * NativeWind sobre un Pressable normal, así conserva todos sus estilos.
 */
export function PressableScale({ scaleTo = 0.96, className = '', disabled, ...rest }: Props) {
  return <Pressable {...rest} disabled={disabled} className={`${className} ${disabled ? '' : PRESS_CLASS[scaleTo]}`} />;
}
