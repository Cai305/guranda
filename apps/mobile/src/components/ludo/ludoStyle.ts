// Guranda Ludo's own look: a bright "carnival night" of violet and blue with gold trim.
import { Platform } from 'react-native';
import {
  Poppins_600SemiBold, Poppins_700Bold, Poppins_800ExtraBold, Poppins_900Black, useFonts,
} from '@expo-google-fonts/poppins';

export const LUDO = {
  skyTop: '#5B21D9',
  skyMid: '#3A1FB8',
  skyBottom: '#0B1B6B',
  panel: '#2A1478',
  panelSoft: 'rgba(255,255,255,0.12)',
  panelLine: 'rgba(255,255,255,0.22)',
  gold: '#FFD23F',
  goldDeep: '#E89B00',
  goldDark: '#9A5B00',
  text: '#FFFFFF',
  textSoft: 'rgba(255,255,255,0.72)',
  ink: '#2B1360',
  danger: '#FF4B5C',
} as const;

/** Each seat's colour as a light/base/dark set, so surfaces can be shaded. */
export const SEAT_TONES = [
  { light: '#FF8A8F', base: '#F8334A', dark: '#A90F2B' }, // red
  { light: '#6CF0A8', base: '#12B862', dark: '#077A3F' }, // green
  { light: '#FFE574', base: '#FFBE0B', dark: '#C07A00' }, // yellow
  { light: '#7CC4FF', base: '#1C86F2', dark: '#0A4FB0' }, // blue
  { light: '#D9A8FF', base: '#A24BF5', dark: '#6417B8' }, // purple
  { light: '#FFB877', base: '#FF7714', dark: '#B84C00' }, // orange
  { light: '#79EFE4', base: '#0FC2B4', dark: '#067A74' }, // teal
  { light: '#FF9ACB', base: '#F5388F', dark: '#AB0F5C' }, // pink
];

export const FONT = {
  semi: 'Poppins_600SemiBold',
  bold: 'Poppins_700Bold',
  heavy: 'Poppins_800ExtraBold',
  black: 'Poppins_900Black',
};

export function useLudoFonts() {
  const [loaded, error] = useFonts({
    Poppins_600SemiBold, Poppins_700Bold, Poppins_800ExtraBold, Poppins_900Black,
  });
  return loaded || !!error; // a font that fails to load falls back to the system face
}

export const NATIVE_DRIVER = Platform.OS !== 'web';
