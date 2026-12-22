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
  const [fontsLoaded] = useFonts({ Fraunces_600SemiBold, Fraunces_700Bold });
  if (!fontsLoaded) return null;

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <ThemeProvider>
          <AppLockProvider>
            <AuthProvider>
              <CoupleProvider>
                <PresenceProvider><StatusProvider><ChatUnreadProvider>
                  <RootNavigator />
                  <PokeToast />
                  <ActivityToast />
                  <OutsideAlert />
                </ChatUnreadProvider></StatusProvider></PresenceProvider>
              </CoupleProvider>
            </AuthProvider>
          </AppLockProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}
