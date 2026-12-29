import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { useReducedMotion } from '../../theme/motion';
import type { VoicePhase } from './useVoiceConversation';

interface Props {
  name: string;
  phase: VoicePhase;
  /** What the user is saying, what is being read out, or why the mic is off. */
  note: string | null;
  transcript: string;
  onMic: () => void;
  onType: () => void;
}

// Takes the text box's place while talking; the conversation above stays as it is.
export default function VoiceBar({ name, phase, note, transcript, onMic, onType }: Props) {
  const { theme } = useTheme();
  const { COLORS, GRADIENTS } = theme;
  const reducedMotion = useReducedMotion();
  const pulse = useRef(new Animated.Value(0)).current;
  const moving = !reducedMotion && (phase === 'listening' || phase === 'speaking');

  useEffect(() => {
    if (!moving) { pulse.setValue(0); return undefined; }
    const native = Platform.OS !== 'web';
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.ease), useNativeDriver: native }),
      Animated.timing(pulse, { toValue: 0, duration: 800, easing: Easing.inOut(Easing.ease), useNativeDriver: native }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [moving, pulse]);

  const styles = useThemedStyles(({ COLORS, SPACING, RADIUS }) => ({
    bar: { borderTopWidth: 1, borderTopColor: COLORS.glassBorder, paddingHorizontal: SPACING.md, paddingTop: 10, paddingBottom: 12, gap: 10 },
    line: { color: COLORS.text, fontSize: 14, lineHeight: 20, textAlign: 'center', minHeight: 40 },
    muted: { color: COLORS.textMuted },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    side: { width: 42, height: 42, borderRadius: RADIUS.pill, backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder, justifyContent: 'center', alignItems: 'center' },
    spacer: { width: 42 },
    micWrap: { width: 72, height: 72, justifyContent: 'center', alignItems: 'center' },
    ring: { position: 'absolute', width: 72, height: 72, borderRadius: 36, backgroundColor: COLORS.primary },
    mic: { width: 60, height: 60, borderRadius: 30, justifyContent: 'center', alignItems: 'center' },
  }));

  const line = {
    off: '',
    listening: transcript || 'Listening…',
    thinking: `${name} is thinking…`,
    speaking: note ?? '',
    paused: note ?? 'Tap the mic when you want to talk.',
  }[phase];
  const action = {
    off: 'Start talking',
    listening: 'Send what you said',
    thinking: `${name} is thinking`,
    speaking: 'Stop and talk',
    paused: 'Start talking',
  }[phase];

  return (
    <View style={styles.bar}>
      <Text
        style={[styles.line, ((phase === 'listening' && !transcript) || phase === 'thinking' || phase === 'paused') && styles.muted]}
        numberOfLines={2}
        accessibilityLiveRegion="polite"
      >
        {line}
      </Text>
      <View style={styles.row}>
        <TouchableOpacity style={styles.side} onPress={onType} accessibilityLabel="Type instead">
          <Ionicons name="keypad-outline" size={18} color={COLORS.text} />
        </TouchableOpacity>
        <View style={styles.micWrap}>
          <Animated.View
            style={[styles.ring, {
              pointerEvents: 'none',
              opacity: moving ? pulse.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.05] }) : 0,
              transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.15] }) }],
            }]}
          />
          <TouchableOpacity onPress={onMic} disabled={phase === 'thinking'} accessibilityRole="button" accessibilityLabel={action}>
            <LinearGradient
              colors={phase === 'thinking' || phase === 'paused' ? ['#6B7280', '#4B5563'] : GRADIENTS.aurora}
              start={{ x: 0.1, y: 0.1 }}
              end={{ x: 1, y: 1 }}
              style={styles.mic}
            >
              <Ionicons
                name={phase === 'speaking' ? 'volume-high' : phase === 'thinking' ? 'ellipsis-horizontal' : phase === 'paused' ? 'mic-off' : 'mic'}
                size={26}
                color="#FFF"
              />
            </LinearGradient>
          </TouchableOpacity>
        </View>
        <View style={styles.spacer} />
      </View>
    </View>
  );
}
