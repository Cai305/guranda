import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useReducedMotion } from './Backdrop';
import { NATIVE_DRIVER, SEAT_TONES } from './ludoStyle';

const PIECES = 60;

function Piece({ x, delay, duration, color, size, height, turns }: {
  x: number; delay: number; duration: number; color: string; size: number; height: number; turns: number;
}) {
  const fall = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.sequence([
      Animated.delay(delay),
      Animated.loop(Animated.timing(fall, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: NATIVE_DRIVER }), { iterations: 3 }),
    ]);
    loop.start();
    return () => loop.stop();
  }, []);
  return (
    <Animated.View
      style={{
        position: 'absolute', left: x, top: -20, width: size, height: size * 1.6, borderRadius: 2, backgroundColor: color,
        transform: [
          { translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [0, height + 40] }) },
          { translateX: fall.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, 16, 0, -16, 0] }) },
          { rotate: fall.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${turns}deg`] }) },
        ],
      }}
    />
  );
}

export default function Confetti() {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const pieces = useMemo(
    () =>
      Array.from({ length: PIECES }, (_, i) => ({
        x: Math.random() * width,
        delay: Math.random() * 1600,
        duration: 2200 + Math.random() * 1800,
        color: SEAT_TONES[i % SEAT_TONES.length].base,
        size: 6 + Math.random() * 6,
        turns: (Math.random() > 0.5 ? 1 : -1) * (360 + Math.random() * 720),
      })),
    [width],
  );
  if (reduced) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { overflow: 'hidden', pointerEvents: 'none' }]}>
      {pieces.map((p, i) => <Piece key={i} {...p} height={height} />)}
    </View>
  );
}
