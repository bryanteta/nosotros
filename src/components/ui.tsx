import { Ionicons } from '@expo/vector-icons';
import React, { forwardRef, useRef } from 'react';
import {
  ActivityIndicator,
  Pressable,
  Text,
  TextInput,
  type TextInputProps,
  type TextProps,
  View,
  type ViewProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { IoniconName } from '../constants/categories';
import { KeyboardScroll, useKeyboardOverlap } from './KeyboardScroll';
import { PressableScale } from './PressableScale';
import { useTheme } from '../context/ThemeContext';

// ─── Texto ──────────────────────────────────────────────────────────────────

type TxtVariant = 'display' | 'title' | 'heading' | 'body' | 'caption' | 'overline';
type TxtTone = 'default' | 'muted' | 'teal' | 'coral' | 'white';

const VARIANT_CLASS: Record<TxtVariant, string> = {
  display: 'font-display text-[34px] leading-[40px]',
  title: 'font-display text-[22px] leading-7',
  heading: 'text-base font-semibold',
  body: 'text-[15px] leading-[21px]',
  caption: 'text-xs',
  overline: 'text-[11px] font-semibold uppercase tracking-widest',
};

const TONE_CLASS: Record<TxtTone, string> = {
  default: 'text-ink dark:text-ink-dark',
  muted: 'text-muted dark:text-muted-dark',
  teal: 'text-teal-deep dark:text-teal-dark',
  coral: 'text-coral dark:text-coral-dark',
  white: 'text-white',
};

export function Txt({
  variant = 'body',
  tone = 'default',
  className = '',
  ...rest
}: TextProps & { variant?: TxtVariant; tone?: TxtTone; className?: string }) {
  // Los títulos ya son grandes: con letra grande del sistema crecen menos para no partir la pantalla
  const cap = variant === 'display' || variant === 'title' ? 1.25 : undefined;
  return <Text maxFontSizeMultiplier={cap} className={`${VARIANT_CLASS[variant]} ${TONE_CLASS[tone]} ${className}`} {...rest} />;
}

// ─── Contenedores ───────────────────────────────────────────────────────────

const CARD_SHADOW = {
  shadowColor: '#1B3B3A',
  shadowOpacity: 0.06,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 3 },
  elevation: 1,
};

export function Card({ className = '', style, ...rest }: ViewProps & { className?: string }) {
  return (
    <View
      className={`rounded-xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark ${className}`}
      style={[CARD_SHADOW, style]}
      {...rest}
    />
  );
}

export function Divider({ className = '' }: { className?: string }) {
  return <View className={`h-px bg-line dark:bg-line-dark ${className}`} />;
}

export function Screen({
  children,
  scroll = false,
  padded = true,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  padded?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const box = useRef<View>(null);
  const keyboard = useKeyboardOverlap(box, scroll);
  if (scroll) {
    return (
      <View
        ref={box}
        collapsable={false}
        className="flex-1 bg-paper dark:bg-paper-dark"
        style={{ paddingTop: insets.top, paddingBottom: keyboard }}
      >
        <KeyboardScroll lifted={keyboard > 0} contentContainerStyle={{ padding: padded ? 20 : 0, paddingBottom: 40 }}>
          {children}
        </KeyboardScroll>
      </View>
    );
  }
  return (
    <View className="flex-1 bg-paper dark:bg-paper-dark" style={{ paddingTop: insets.top }}>
      {children}
    </View>
  );
}

// ─── Botones ────────────────────────────────────────────────────────────────

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';

const BUTTON_CLASS: Record<ButtonVariant, string> = {
  primary: 'bg-teal border border-teal dark:bg-teal-fill dark:border-teal-fill',
  secondary: 'bg-teal-soft border border-teal-soft dark:bg-teal-soft-dark dark:border-teal-soft-dark',
  outline: 'bg-card border border-line dark:bg-raised-dark dark:border-raised-line',
  ghost: 'bg-transparent border border-transparent',
  danger: 'bg-coral-soft border border-coral-soft dark:bg-coral-soft-dark dark:border-coral-soft-dark',
};

export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading = false,
  disabled = false,
  size = 'md',
  className = '',
}: {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  icon?: IoniconName;
  loading?: boolean;
  disabled?: boolean;
  size?: 'md' | 'sm';
  className?: string;
}) {
  const { colors } = useTheme();
  const fg =
    variant === 'primary' ? '#FFFFFF' : variant === 'danger' ? colors.coral : variant === 'secondary' ? colors.tealDeep : colors.ink;
  const inactive = disabled || loading;
  return (
    <PressableScale
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      className={`flex-row items-center justify-center rounded-lg ${size === 'md' ? 'min-h-[48px] px-5 py-1' : 'min-h-[36px] px-3 py-1'} ${BUTTON_CLASS[variant]} ${inactive ? 'opacity-50' : ''} ${className}`}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={size === 'md' ? 18 : 15} color={fg} style={{ marginRight: 6 }} /> : null}
          <Text maxFontSizeMultiplier={1.25} style={{ color: fg }} className={`${size === 'md' ? 'text-[15px]' : 'text-[13px]'} shrink text-center font-semibold`}>
            {title}
          </Text>
        </>
      )}
    </PressableScale>
  );
}

export function IconButton({
  icon,
  onPress,
  label,
  color,
  size = 22,
}: {
  icon: IoniconName;
  onPress: () => void;
  label: string;
  color?: string;
  size?: number;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      hitSlop={8}
      className="h-10 w-10 items-center justify-center rounded-full border border-line bg-card active:opacity-70 dark:border-line-dark dark:bg-card-dark"
    >
      <Ionicons name={icon} size={size} color={color ?? colors.ink} />
    </Pressable>
  );
}

// ─── Formularios ────────────────────────────────────────────────────────────

export const Input = forwardRef<TextInput, TextInputProps & { className?: string }>(function Input(
  { className = '', ...rest },
  refProp,
) {
  const { colors } = useTheme();
  return (
    <TextInput
      ref={refProp}
      placeholderTextColor={colors.muted}
      className={`rounded-lg border border-line bg-paper px-4 py-3 text-[15px] text-ink dark:border-line-dark dark:bg-paper-dark dark:text-ink-dark ${className}`}
      {...rest}
    />
  );
});

export function Chip({
  label,
  selected,
  onPress,
  color,
  icon,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  color?: string;
  icon?: IoniconName;
}) {
  const { colors } = useTheme();
  const accent = color ?? colors.teal;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className="mr-2 flex-row items-center rounded-full border px-3 py-1.5"
      style={{
        borderColor: selected ? accent : colors.line,
        backgroundColor: selected ? `${accent}22` : colors.card,
      }}
    >
      {icon ? <Ionicons name={icon} size={13} color={accent} style={{ marginRight: 5 }} /> : null}
      <Text style={{ color: selected ? accent : colors.muted }} className="text-[13px] font-semibold">
        {label}
      </Text>
    </Pressable>
  );
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View className="mb-3 mt-6 flex-row items-center justify-between">
      <Txt variant="overline" tone="muted">
        {children}
      </Txt>
      {right}
    </View>
  );
}
