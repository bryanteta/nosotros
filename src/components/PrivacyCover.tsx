import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';

/** Tapa la app con el logo cuando sale de primer plano (vista de apps recientes). */
export function PrivacyCover() {
  const { colors } = useTheme();
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center', zIndex: 9999, elevation: 9999 }]}
    >
      <Image source={require('../../assets/icon.png')} style={{ width: 88, height: 88, borderRadius: 24 }} />
      <Text style={{ marginTop: 16, fontFamily: 'Fraunces_700Bold', fontSize: 26, color: colors.ink }}>Nosotros</Text>
    </View>
  );
}
