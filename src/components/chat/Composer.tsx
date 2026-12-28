import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { AppState, type TextInput } from 'react-native';
import { loadDraft, saveDraft } from '../../services/chatStorage';
import { type ComposerContext, MessageInput } from './MessageInput';

export interface ComposerHandle {
  focus: () => void;
  /** Lo escrito que se puede programar (no una edición) */
  text: () => string;
  /** Pone el texto de un mensaje para editarlo; el borrador queda guardado aparte */
  edit: (body: string) => void;
  /** Vuelve al borrador al terminar o cancelar una edición */
  restore: () => void;
  clear: () => void;
}

interface Props {
  uid: string;
  coupleId: string;
  editing: boolean;
  context: ComposerContext | null;
  extras: React.ReactNode;
  /** hidden: hay texto o se está editando, el botón del micrófono no se muestra */
  voice: (hidden: boolean) => React.ReactNode;
  bottomInset: number;
  onTyping: (hasText: boolean) => void;
  onSticker?: () => void;
  onSend: (text: string) => void;
  onCancelContext: () => void;
}

/**
 * Lo que se está escribiendo vive aquí y no en la pantalla: cada letra repinta solo esta barra, no la
 * conversación ni las hojas.
 */
export const Composer = memo(
  forwardRef<ComposerHandle, Props>(function Composer(
    { uid, coupleId, editing, context, extras, voice, bottomInset, onTyping, onSticker, onSend, onCancelContext },
    ref,
  ) {
    const input = useRef<TextInput>(null);
    const [text, setText] = useState('');
    // Lo último escrito que no es una edición. Se guarda con pausa, y enseguida al salir del chat o de la app
    const draft = useRef({ text: '', dirty: false });
    const keep = useCallback(() => {
      if (!draft.current.dirty) return;
      draft.current.dirty = false;
      void saveDraft(uid, coupleId, draft.current.text);
    }, [uid, coupleId]);
    useEffect(() => {
      void loadDraft(uid, coupleId).then((d) => {
        // Si ya empezó a escribir, manda lo que está escribiendo
        if (!d || draft.current.dirty || draft.current.text) return;
        draft.current.text = d;
        setText(d);
      });
      const sub = AppState.addEventListener('change', (s) => s !== 'active' && keep());
      return () => {
        sub.remove();
        keep();
      };
    }, [uid, coupleId, keep]);
    useEffect(() => {
      const t = setTimeout(keep, 500);
      return () => clearTimeout(t);
    }, [text, keep]);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => input.current?.focus(),
        text: () => draft.current.text,
        edit: (body) => {
          keep();
          setText(body);
        },
        restore: () => setText(draft.current.text),
        clear: () => {
          draft.current = { text: '', dirty: false };
          setText('');
          void saveDraft(uid, coupleId, '');
        },
      }),
      [uid, coupleId, keep],
    );

    const change = (t: string) => {
      setText(t);
      if (editing) return;
      draft.current = { text: t, dirty: true };
      onTyping(!!t.trim());
    };
    const hidden = !!text.trim() || editing;
    const mic = useMemo(() => voice(hidden), [voice, hidden]);
    return (
      <MessageInput
        ref={input}
        value={text}
        onChangeText={change}
        onSend={() => onSend(text)}
        onSticker={onSticker}
        micInstead={!hidden}
        voice={mic}
        extras={extras}
        context={context}
        onCancelContext={onCancelContext}
        bottomInset={bottomInset}
      />
    );
  }),
);
