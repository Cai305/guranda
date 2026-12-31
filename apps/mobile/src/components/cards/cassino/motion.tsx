import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, ViewStyle } from 'react-native';

export const NATIVE = Platform.OS !== 'web';

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => sub.remove();
  }, []);
  return reduced;
}

/** A card arriving on the table: fades and settles into its place once. */
export function Appear({ children, reduced, style }: { children: React.ReactNode; reduced: boolean; style?: ViewStyle }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progress, { toValue: 1, duration: reduced ? 0 : 200, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE }).start();
  }, []);
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] });
  return <Animated.View style={[style, { opacity: progress, transform: [{ scale }] }]}>{children}</Animated.View>;
}
