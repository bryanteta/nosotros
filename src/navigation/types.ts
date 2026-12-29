import type { NavigatorScreenParams } from '@react-navigation/native';

export type RootStackParamList = {
  Splash: undefined;
  Login: undefined;
  LinkPartner: undefined;
  Setup: undefined;
  Main: NavigatorScreenParams<MainTabParamList> | undefined;
  Settings: undefined;
  /** chispa: abrir la experiencia Chispa al entrar. find: id del mensaje al que hay que ir */
  Chat: { chispa?: boolean; find?: string } | undefined;
  Gallery: undefined;
  Music: undefined;
  Camera: undefined;
};

export type MainTabParamList = {
  Mood: undefined;
  Calendar: undefined;
  Home: undefined;
  Pokes: undefined;
  Photos: undefined;
};
