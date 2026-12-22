import type { NavigatorScreenParams } from '@react-navigation/native';

export type RootStackParamList = {
  Splash: undefined;
  Login: undefined;
  LinkPartner: undefined;
  Setup: undefined;
  Main: NavigatorScreenParams<MainTabParamList> | undefined;
  Settings: undefined;
  /** chispa: abrir la experiencia Chispa al entrar */
  Chat: { chispa?: boolean } | undefined;
};

export type MainTabParamList = {
  Mood: undefined;
  Calendar: undefined;
  Home: undefined;
  Pokes: undefined;
  Photos: undefined;
};
