import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { NATIVE } from './motion';

/** Says who starts: a coin flip for a toss, a plain note when the last loser leads. */
export default function TossOverlay({ reason, starter, onDone, reduced }: {
  reason: 'toss' | 'lost'; starter: string; onDone: () => void; reduced: boolean;
}) {
  const spin = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(spin, { toValue: 1, duration: reduced ? 0 : 900, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE }).start();
    const timer = setTimeout(onDone, 1900);
    return () => clearTimeout(timer);
  }, []);

  const rotateY = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', reason === 'toss' ? '1080deg' : '0deg'] });
  const you = starter === 'You';

  return (
    <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={onDone} accessibilityLabel="Dismiss" accessibilityLiveRegion="polite">
      <Animated.View style={[styles.coin, { transform: [{ perspective: 600 }, { rotateY }] }]}>
        <Text style={styles.coinFace}>{you ? '★' : starter.replace(/^Bot /, '').charAt(0).toUpperCase()}</Text>
      </Animated.View>
      <Text style={styles.title}>{you ? 'You start' : `${starter} starts`}</Text>
      <Text style={styles.sub}>
        {reason === 'toss' ? 'Decided by the toss' : you ? 'You lost the last game, so you lead' : 'Lost the last game, so leads this one'}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(3,20,14,0.82)', alignItems: 'center', justifyContent: 'center', gap: 10, zIndex: 10 },
  coin: { width: 84, height: 84, borderRadius: 42, backgroundColor: '#F4C95D', borderWidth: 5, borderColor: '#C2902A', alignItems: 'center', justifyContent: 'center' },
  coinFace: { fontSize: 34, fontWeight: '900', color: '#5C3D07' },
  title: { color: '#fff', fontSize: 22, fontWeight: '900' },
  sub: { color: 'rgba(255,255,255,0.75)', fontSize: 13 },
});
