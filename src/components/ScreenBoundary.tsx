import React from 'react';
import { View } from 'react-native';
import { ErrorBoundary } from './ErrorBoundary';
import { Button, Txt } from './ui';

/** Protege una pantalla: si falla, las demás siguen funcionando y se puede volver */
export function ScreenBoundary({ children, back }: { children: React.ReactNode; back?: () => void }) {
  return (
    <ErrorBoundary
      fallback={(retry) => (
        <View className="flex-1 items-center justify-center bg-paper px-8 dark:bg-paper-dark">
          <Txt className="mb-3 text-5xl">🥺</Txt>
          <Txt variant="title" className="mb-2 text-center">
            Esta pantalla tuvo un problema
          </Txt>
          <Txt tone="muted" className="mb-6 text-center">
            No se perdió nada de lo que compartieron.
          </Txt>
          <Button title="Reintentar" icon="refresh" onPress={retry} />
          {back ? <Button title="Volver" variant="ghost" className="mt-2" onPress={back} /> : null}
        </View>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}
