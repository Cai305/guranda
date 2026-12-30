import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Rect, Circle } from 'react-native-svg';
import { LUDO, NATIVE_DRIVER, SEAT_TONES } from './ludoStyle';

export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => sub.remove();
  }, []);
  return reduced;
}

const RAYS = 16;

/** A little die face used as a floating decoration. */
function MiniDie({ color, size }: { color: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20">
      <Rect x={1} y={1} width={18} height={18} rx={5} fill={color} />
      <Circle cx={6} cy={6} r={1.8} fill="#FFF" />
      <Circle cx={10} cy={10} r={1.8} fill="#FFF" />
      <Circle cx={14} cy={14} r={1.8} fill="#FFF" />
    </Svg>
  );
}

const FLOATERS = [
  { x: 0.08, y: 0.16, size: 30, seat: 0, delay: 0 },
  { x: 0.86, y: 0.11, size: 22, seat: 2, delay: 700 },
  { x: 0.91, y: 0.46, size: 34, seat: 1, delay: 1400 },
  { x: 0.04, y: 0.6, size: 24, seat: 3, delay: 2100 },
  { x: 0.8, y: 0.83, size: 26, seat: 4, delay: 900 },
  { x: 0.16, y: 0.9, size: 20, seat: 7, delay: 1800 },
];

function Floater({ x, y, size, seat, delay, still }: (typeof FLOATERS)[number] & { still: boolean }) {
  const drift = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, { toValue: 1, duration: 2600, delay, easing: Easing.inOut(Easing.sin), useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(drift, { toValue: 0, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: NATIVE_DRIVER }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [still]);
  const translateY = drift.interpolate({ inputRange: [0, 1], outputRange: [0, -18] });
  const rotate = drift.interpolate({ inputRange: [0, 1], outputRange: ['-14deg', '16deg'] });
  return (
    <Animated.View style={{ position: 'absolute', left: `${x * 100}%`, top: `${y * 100}%`, opacity: 0.4, transform: [{ translateY }, { rotate }] }}>
      <MiniDie color={SEAT_TONES[seat].base} size={size} />
    </Animated.View>
  );
}

/** Bright gradient sky with slowly turning light rays and floating dice. */
export default function Backdrop({ quiet }: { quiet?: boolean }) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const spin = useRef(new Animated.Value(0)).current;
  const size = Math.max(width, height) * 1.5;

  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.timing(spin, { toValue: 1, duration: 90000, easing: Easing.linear, useNativeDriver: NATIVE_DRIVER }),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced]);

  const rays = useMemo(() => {
    const c = 50;
    return Array.from({ length: RAYS }, (_, i) => {
      const a = (i / RAYS) * Math.PI * 2;
      const b = a + (Math.PI / RAYS) * 0.95;
      return `M${c} ${c} L${c + 70 * Math.cos(a)} ${c + 70 * Math.sin(a)} L${c + 70 * Math.cos(b)} ${c + 70 * Math.sin(b)} Z`;
    }).join(' ');
  }, []);

  return (
    <View style={[StyleSheet.absoluteFill, { overflow: 'hidden', pointerEvents: 'none' }]}>
      <LinearGradient colors={[LUDO.skyTop, LUDO.skyMid, LUDO.skyBottom]} style={StyleSheet.absoluteFill} />
      <Animated.View
        style={{
          position: 'absolute',
          width: size,
          height: size,
          left: (width - size) / 2,
          top: height * 0.36 - size / 2,
          transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
        }}
      >
        <Svg width="100%" height="100%" viewBox="0 0 100 100">
          <Path d={rays} fill="rgba(255,255,255,0.065)" />
        </Svg>
      </Animated.View>
      {!quiet && FLOATERS.map((f, i) => <Floater key={i} {...f} still={reduced} />)}
    </View>
  );
}
