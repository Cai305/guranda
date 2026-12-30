import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';

export type LudoSound =
  | 'dice' | 'hop' | 'capture' | 'home' | 'win' | 'lose' | 'turn' | 'tick' | 'arrow' | 'coin' | 'tap';

const SOURCES: Record<LudoSound, number> = {
  dice: require('../../../assets/ludo/sounds/dice.wav'),
  hop: require('../../../assets/ludo/sounds/hop.wav'),
  capture: require('../../../assets/ludo/sounds/capture.wav'),
  home: require('../../../assets/ludo/sounds/home.wav'),
  win: require('../../../assets/ludo/sounds/win.wav'),
  lose: require('../../../assets/ludo/sounds/lose.wav'),
  turn: require('../../../assets/ludo/sounds/turn.wav'),
  tick: require('../../../assets/ludo/sounds/tick.wav'),
  arrow: require('../../../assets/ludo/sounds/arrow.wav'),
  coin: require('../../../assets/ludo/sounds/coin.wav'),
  tap: require('../../../assets/ludo/sounds/tap.wav'),
};
const KEY = 'ludo.sound';

/** Game sounds with a matching buzz on phones. Silent where audio isn't available. */
export function useLudoSounds() {
  const players = useRef<Partial<Record<LudoSound, AudioPlayer>>>({});
  const on = useRef(true);
  const [soundOn, setSoundOn] = useState(true);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(KEY).then((v) => {
      if (cancelled || v !== 'off') return;
      on.current = false;
      setSoundOn(false);
    }).catch(() => {});
    return () => {
      cancelled = true;
      for (const p of Object.values(players.current)) { try { p?.remove(); } catch { /* already gone */ } }
      players.current = {};
    };
  }, []);

  const toggle = useCallback(() => {
    on.current = !on.current;
    setSoundOn(on.current);
    AsyncStorage.setItem(KEY, on.current ? 'on' : 'off').catch(() => {});
  }, []);

  const play = useCallback((kind: LudoSound) => {
    if (on.current) {
      try {
        const player = (players.current[kind] ??= createAudioPlayer(SOURCES[kind]));
        player.seekTo(0);
        player.play();
      } catch { /* no audio here */ }
    }
    if (Platform.OS === 'web') return;
    const buzz =
      kind === 'capture' ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
      : kind === 'turn' || kind === 'home' ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
      : kind === 'dice' || kind === 'tap' ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
      : kind === 'win' ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      : null;
    buzz?.catch(() => {});
  }, []);

  return { play, soundOn, toggle };
}
