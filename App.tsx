import { PresenceProvider } from "./src/context/PresenceContext";
import "./global.css";
import React from "react";
import {
  useFonts,
  Fraunces_600SemiBold,
  Fraunces_700Bold,
} from "@expo-google-fonts/fraunces";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ThemeProvider } from "./src/context/ThemeContext";
import { AppLockProvider } from "./src/context/AppLockContext";
import { AuthProvider } from "./src/context/AuthContext";
import { CoupleProvider } from "./src/context/CoupleContext";
import { StatusProvider } from "./src/context/StatusContext";
import { ChatUnreadProvider } from "./src/hooks/useChatUnread";
import RootNavigator from "./src/navigation/RootNavigator";
import { ActivityToast, PokeToast } from "./src/components/PokeToast";
import { OutsideAlert } from "./src/components/OutsideAlert";
import { configureNotifications } from "./src/services/notifications";
import { ErrorBoundary } from "./src/components/ErrorBoundary";

import { clearInterruptedViews } from './src/components/chat/Once';
void clearInterruptedViews().catch(()=>{});
configureNotifications();

export default function App() {
  const [fontsLoaded, fontsFailed] = useFonts({ Fraunces_600SemiBold, Fraunces_700Bold });
  // Si la letra no carga se usa la del sistema: antes la app se quedaba en blanco
  if (!fontsLoaded && !fontsFailed) return null;

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <ThemeProvider>
          <AppLockProvider>
            <AuthProvider>
              <CoupleProvider>
                <PresenceProvider><StatusProvider><ChatUnreadProvider>
                  <RootNavigator />
                  <ErrorBoundary area="los avisos" fallback={null}>
                    <PokeToast />
                    <ActivityToast />
                    <OutsideAlert />
                  </ErrorBoundary>
                </ChatUnreadProvider></StatusProvider></PresenceProvider>
              </CoupleProvider>
            </AuthProvider>
          </AppLockProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}
