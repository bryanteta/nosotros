import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Dimensions, KeyboardAvoidingView, Modal, Platform, Pressable, View } from 'react-native';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import { EASE_IN, SPRING_SHEET } from '../utils/motion';
import { KeyboardScroll, useKeyboardOverlap } from './KeyboardScroll';
import { Txt } from './ui';

const SCREEN_H = Dimensions.get('window').height;

export function BottomSheet({
  visible,
  onClose,
  title,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  // El modal sigue montado mientras se reproduce la salida
  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(0);
  const box = useRef<View>(null);
  const keyboard = useKeyboardOverlap(box, mounted);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      progress.value = withSpring(1, SPRING_SHEET);
    } else {
      progress.value = withTiming(0, { duration: 220, easing: EASE_IN }, (finished) => {
        if (finished) runOnJS(setMounted)(false);
      });
    }
  }, [visible, progress]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * SCREEN_H * 0.6 }],
    opacity: progress.value < 0.05 ? progress.value * 20 : 1,
  }));

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Animated.View className="absolute inset-0 bg-black/45" style={backdropStyle}>
          <Pressable className="flex-1" onPress={onClose} accessibilityLabel="Cerrar" />
        </Animated.View>
        <View ref={box} collapsable={false} pointerEvents="box-none" style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: keyboard }}>
          <Animated.View style={[{ maxHeight: '92%' }, sheetStyle]}>
            <View
              className="rounded-t-3xl bg-card px-5 pt-3 dark:bg-card-dark"
              style={{
                flexShrink: 1,
                paddingBottom: keyboard ? 12 : insets.bottom + 16,
                shadowColor: '#000',
                shadowOpacity: 0.12,
                shadowRadius: 20,
                shadowOffset: { width: 0, height: -4 },
                elevation: 16,
              }}
            >
              <View className="mb-3 h-1.5 w-11 self-center rounded-full bg-line dark:bg-line-dark" />
              {title ? (
                <View className="mb-4 flex-row items-center justify-between">
                  <Txt variant="title" className="mr-3 flex-1">{title}</Txt>
                  <Pressable
                    onPress={onClose}
                    hitSlop={12}
                    accessibilityLabel="Cerrar"
                    className="h-8 w-8 items-center justify-center rounded-full bg-line/60 active:opacity-70 dark:bg-line-dark"
                  >
                    <Ionicons name="close" size={18} color={colors.muted} />
                  </Pressable>
                </View>
              ) : null}
              <KeyboardScroll lifted={keyboard > 0}>{children}</KeyboardScroll>
            </View>
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
