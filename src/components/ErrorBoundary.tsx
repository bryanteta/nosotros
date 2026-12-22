import React from 'react';
import { Pressable, Text, View } from 'react-native';

type State = { error: Error | null };
type Props = {
  children: React.ReactNode;
  /** Dónde ocurrió, solo para el registro */
  area?: string;
  /** Qué mostrar en su lugar. null: la parte que falló desaparece y lo demás sigue */
  fallback?: ((retry: () => void) => React.ReactNode) | null;
};

/**
 * Si algo falla al dibujar, muestra una pantalla amable con un botón para reintentar en lugar de
 * dejarla en blanco. No depende del tema ni de contextos, por si el fallo viene de ahí.
 */
export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[Nosotros] Error de ${this.props.area ?? 'pantalla'}:`, error.message, info.componentStack);
  }

  retry = () => this.setState({ error: null });

  render() {
    const { children, fallback } = this.props;
    if (!this.state.error) return children;
    if (fallback === null) return null;
    if (fallback) return fallback(this.retry);
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: '#FBF6F1' }}>
        <Text style={{ fontSize: 56 }}>🥺</Text>
        <Text style={{ marginTop: 16, fontSize: 22, fontWeight: '700', color: '#2B2B2B', textAlign: 'center' }}>
          Algo salió mal
        </Text>
        <Text style={{ marginTop: 8, fontSize: 15, color: '#6B6B6B', textAlign: 'center' }}>
          No se perdió nada de lo que compartieron. Intenta de nuevo.
        </Text>
        <Pressable
          onPress={this.retry}
          accessibilityRole="button"
          style={{ marginTop: 24, borderRadius: 999, backgroundColor: '#E26D74', paddingHorizontal: 28, paddingVertical: 14 }}
        >
          <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>Reintentar</Text>
        </Pressable>
      </View>
    );
  }
}
