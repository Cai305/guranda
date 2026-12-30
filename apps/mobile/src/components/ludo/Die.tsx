import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { LUDO_DICE_SKINS } from '@mxit2/types';
import { NATIVE_DRIVER } from './ludoStyle';

// Which of the 3×3 positions hold a pip for each face.
const PIPS: Record<number, number[]> = {
  1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
};
export const ROLL_MS = 620;

export function skinOf(id?: string) {
  return LUDO_DICE_SKINS.find((s) => s.id === id) ?? LUDO_DICE_SKINS[0];
}

/** A die that tumbles through faces whenever `rollKey` changes, then lands on `value`. */
export default function Die({ value, rollKey, skin, size }: {
  value: number | null;
  rollKey?: number | string;
  skin?: string;
  size: number;
}) {
  const look = skinOf(skin);
  const spin = useRef(new Animated.Value(1)).current;
  const [tumbling, setTumbling] = useState<number | null>(null);
  const seen = useRef(rollKey);

  useEffect(() => {
    if (rollKey === undefined || rollKey === seen.current) return;
    seen.current = rollKey;
    spin.setValue(0);
    Animated.timing(spin, { toValue: 1, duration: ROLL_MS, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE_DRIVER }).start();
    let face = 1;
    setTumbling(face);
    const cycle = setInterval(() => setTumbling((face = (face % 6) + 1)), 65);
    const land = setTimeout(() => { clearInterval(cycle); setTumbling(null); }, ROLL_MS - 110);
    return () => { clearInterval(cycle); clearTimeout(land); setTumbling(null); };
  }, [rollKey]);

  const shown = tumbling ?? value; // null until this player has rolled
  const radius = size * 0.24;
  const pip = size * 0.17;

  return (
    <Animated.View
      style={{
        width: size,
        height: size,
        opacity: shown === null ? 0.6 : 1,
        transform: [
          { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['-540deg', '0deg'] }) },
          { scale: spin.interpolate({ inputRange: [0, 0.45, 0.85, 1], outputRange: [1, 1.35, 0.92, 1] }) },
        ],
      }}
    >
      <View style={{ position: 'absolute', left: 0, right: 0, top: size * 0.08, bottom: -size * 0.08, borderRadius: radius, backgroundColor: look.edge }} />
      <LinearGradient
        colors={[look.face, look.face, look.edge]}
        locations={[0, 0.66, 1]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.8, y: 1 }}
        style={{ width: size, height: size, borderRadius: radius, padding: size * 0.12, flexDirection: 'row', flexWrap: 'wrap' }}
      >
        {shown === null ? (
          <View style={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: look.pip, fontSize: size * 0.48, fontWeight: '900' }}>?</Text>
          </View>
        ) : Array.from({ length: 9 }, (_, i) => (
          <View key={i} style={{ width: '33.33%', height: '33.33%', alignItems: 'center', justifyContent: 'center' }}>
            {PIPS[shown].includes(i) && (
              <View style={{ width: pip, height: pip, borderRadius: pip / 2, backgroundColor: look.pip }} />
            )}
          </View>
        ))}
      </LinearGradient>
    </Animated.View>
  );
}
