import React, { useCallback, useEffect, useRef, useState } from 'react';
import { type HostInstance, Keyboard, Platform, ScrollView, type ScrollViewProps, TextInput, type View } from 'react-native';

/**
 * Cuánto tapa el teclado de una caja que llega hasta abajo. Android con edge-to-edge no redimensiona
 * ni las pantallas ni los modales, así que ese hueco se deja a mano.
 */
export function useKeyboardOverlap(box: React.RefObject<View | null>, enabled = true): number {
  const [overlap, setOverlap] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android' || !enabled) return;
    let open = false;
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      open = true;
      const target = box.current;
      if (!target) return;
      // Solo si se escribe dentro: las pantallas y hojas que siguen montadas detrás no se mueven
      TextInput.State.currentlyFocusedInput()?.measureLayout(
        target,
        () =>
          // measureInWindow descontaría la barra de estado y faltaría esa altura
          target.measure((_x, _y, _w, h, _pageX, pageY) => {
            if (open) setOverlap(Math.max(0, Math.round(pageY + h - e.endCoordinates.screenY)));
          }),
        () => undefined,
      );
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      open = false;
      setOverlap(0);
    });
    return () => {
      open = false;
      show.remove();
      hide.remove();
      setOverlap(0);
    };
  }, [box, enabled]);
  return overlap;
}

/** Espacio bajo el campo: deja ver también el botón que suele ir debajo */
const BELOW = 84;
const ABOVE = 12;

/** Lista que, con el teclado abierto, mantiene a la vista el campo donde se escribe */
export function KeyboardScroll({ lifted, children, ...rest }: ScrollViewProps & { lifted: boolean }) {
  const scroll = useRef<ScrollView>(null);
  const size = useRef({ offset: 0, view: 0, content: 0 });
  const reveal = useCallback(() => {
    // Los tipos de React Native no incluyen getInnerViewRef
    const inner = (scroll.current as unknown as { getInnerViewRef?: () => HostInstance | null } | null)?.getInnerViewRef?.();
    const input = TextInput.State.currentlyFocusedInput();
    if (!inner || !input) return;
    input.measureLayout(
      inner,
      (_x, y, _w, h) => {
        const { offset, view, content } = size.current;
        const down = Math.min(y + h + BELOW, content) - view;
        const to = Math.max(0, Math.min(Math.max(offset, down), y - ABOVE));
        if (Math.abs(to - offset) > 1) scroll.current?.scrollTo({ y: to, animated: true });
      },
      () => undefined,
    );
  }, []);
  return (
    <ScrollView
      ref={scroll}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={64}
      onScroll={(e) => {
        size.current.offset = e.nativeEvent.contentOffset.y;
      }}
      onLayout={(e) => {
        size.current.view = e.nativeEvent.layout.height;
        if (lifted) reveal();
      }}
      onContentSizeChange={(_w, h) => {
        size.current.content = h;
        if (lifted) reveal();
      }}
      {...rest}
    >
      {children}
    </ScrollView>
  );
}
