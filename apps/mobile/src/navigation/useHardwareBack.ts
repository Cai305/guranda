import { useCallback, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

/**
 * For screens with several steps: Android's back key goes back one step, like
 * the arrow on screen, instead of closing the whole screen. Only while this
 * screen is in front and `active` is true.
 */
export function useHardwareBack(active: boolean, onBack: () => void) {
  const latest = useRef(onBack);
  latest.current = onBack;
  useFocusEffect(useCallback(() => {
    if (!active || Platform.OS !== 'android') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { latest.current(); return true; });
    return () => sub.remove();
  }, [active]));
}
