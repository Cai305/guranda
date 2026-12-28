import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { createAudioPlayer, AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { loadSoundOn } from './chessKit';

export type ChessSound = 'move' | 'capture' | 'castle' | 'check' | 'start' | 'end' | 'lowtime';

const SOURCES: Record<ChessSound, number> = {
  move: require('../../../assets/chess/sounds/move.wav'),
  capture: require('../../../assets/chess/sounds/capture.wav'),
  castle: require('../../../assets/chess/sounds/castle.wav'),
  check: require('../../../assets/chess/sounds/check.wav'),
  start: require('../../../assets/chess/sounds/start.wav'),
  end: require('../../../assets/chess/sounds/end.wav'),
  lowtime: require('../../../assets/chess/sounds/lowtime.wav'),
};

/** Board sounds plus a light haptic on phones. Fails silently where audio isn't available. */
export function useChessSounds() {
  const players = useRef<Partial<Record<ChessSound, AudioPlayer>>>({});
  const enabled = useRef(true);

  useEffect(() => {
    let cancelled = false;
    loadSoundOn().then((on) => { if (!cancelled) enabled.current = on; });
    for (const key of Object.keys(SOURCES) as ChessSound[]) {
      try { players.current[key] = createAudioPlayer(SOURCES[key]); } catch { /* no audio here */ }
    }
    return () => {
      cancelled = true;
      for (const p of Object.values(players.current)) { try { p?.remove(); } catch { /* ignore */ } }
      players.current = {};
    };
  }, []);

  const setEnabled = useCallback((on: boolean) => { enabled.current = on; }, []);

  const play = useCallback((kind: ChessSound) => {
    if (enabled.current) {
      try {
        const p = players.current[kind];
        if (p) { p.seekTo(0); p.play(); }
      } catch { /* ignore */ }
    }
    if (Platform.OS !== 'web') {
      try {
        if (kind === 'capture' || kind === 'check') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        else if (kind === 'end') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        else if (kind === 'move' || kind === 'castle') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      } catch { /* ignore */ }
    }
  }, []);

  return { play, setEnabled };
}
