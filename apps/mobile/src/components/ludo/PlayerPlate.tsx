import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { LUDO_TURN_SECONDS, LudoSeatDto } from '@mxit2/types';
import Die from './Die';
import { Avatar } from './ui';
import { FONT, LUDO, NATIVE_DRIVER, SEAT_TONES } from './ludoStyle';

/** A ring around the avatar that drains as the turn clock runs down. */
function TimerRing({ deadline, size, color, onLow }: {
  deadline: number; // ms on this device's clock
  size: number;
  color: string;
  onLow?: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  const beeped = useRef(0);
  useEffect(() => {
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(tick);
  }, [deadline]);

  const left = Math.max(0, deadline - now);
  const fraction = Math.min(1, left / (LUDO_TURN_SECONDS * 1000));
  const second = Math.ceil(left / 1000);
  useEffect(() => {
    if (second > 0 && second <= 4 && beeped.current !== second) {
      beeped.current = second;
      onLow?.();
    }
  }, [second]);

  const stroke = 4.5;
  const r = (size - stroke) / 2;
  const around = 2 * Math.PI * r;
  return (
    <Svg width={size} height={size} style={[StyleSheet.absoluteFill, { transform: [{ rotate: '-90deg' }] }]}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.18)" strokeWidth={stroke} fill="none" />
      <Circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke={fraction < 0.3 ? LUDO.danger : color}
        strokeWidth={stroke}
        fill="none"
        strokeDasharray={`${around}`}
        strokeDashoffset={around * (1 - fraction)}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export interface Bubble {
  key: number;
  text: string;
  emoji: boolean;
}

function SpeechBubble({ bubble, above }: { bubble: Bubble; above: boolean }) {
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    pop.setValue(0);
    Animated.sequence([
      Animated.spring(pop, { toValue: 1, speed: 24, bounciness: 14, useNativeDriver: NATIVE_DRIVER }),
      Animated.delay(2200),
      Animated.timing(pop, { toValue: 0, duration: 180, useNativeDriver: NATIVE_DRIVER }),
    ]).start();
  }, [bubble.key]);
  return (
    <Animated.View
      style={[styles.bubble, above ? { bottom: '100%' } : { top: '100%' }, { opacity: pop, transform: [{ scale: pop }] }]}
    >
      <Text style={bubble.emoji ? styles.bubbleEmoji : styles.bubbleText} numberOfLines={2}>{bubble.text}</Text>
    </Animated.View>
  );
}

export interface PlateProps {
  seat: LudoSeatDto;
  name: string;
  isMe: boolean;
  isTurn: boolean;
  deadline: number | null;
  homeCount: number;
  place?: number;
  die?: { value: number | null; rollKey?: number };
  canRoll: boolean;
  onRoll: () => void;
  onLowTime?: () => void;
  bubble?: Bubble;
  /** Which side of the screen, so the die faces inwards. */
  side: 'left' | 'right';
  /** Whether the plate is under the board (bubbles pop upwards). */
  below: boolean;
}

export default function PlayerPlate({
  seat, name, isMe, isTurn, deadline, homeCount, place, die, canRoll, onRoll, onLowTime, bubble, side, below,
}: PlateProps) {
  const tone = SEAT_TONES[seat.seatIndex % SEAT_TONES.length];
  const nudge = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!canRoll) { nudge.setValue(0); return; }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(nudge, { toValue: 1, duration: 300, useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(nudge, { toValue: 0, duration: 300, useNativeDriver: NATIVE_DRIVER }),
        Animated.delay(250),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [canRoll]);

  const AVATAR = 46;
  const right = side === 'right';

  return (
    <View style={[styles.wrap, { alignItems: right ? 'flex-end' : 'flex-start' }]}>
      <LinearGradient
        colors={isTurn ? [tone.base, tone.dark] : ['rgba(10,4,48,0.5)', 'rgba(10,4,48,0.35)']}
        style={[styles.plate, { borderColor: isTurn ? '#FFFFFF' : tone.base }, isTurn && { boxShadow: `0px 0px 16px ${tone.base}` }]}
      >
        <View style={[styles.row, right && { flexDirection: 'row-reverse' }]}>
          <View style={{ width: AVATAR + 10, height: AVATAR + 10, alignItems: 'center', justifyContent: 'center' }}>
            {isTurn && deadline ? (
              <TimerRing deadline={deadline} size={AVATAR + 10} color={LUDO.gold} onLow={isMe ? onLowTime : undefined} />
            ) : null}
            <Avatar uri={seat.avatarUrl} name={name} size={AVATAR} tone={tone} />
            {seat.isAI && (
              <View style={styles.botTag}>
                <Ionicons name="hardware-chip" size={11} color="#FFF" />
              </View>
            )}
          </View>

          <Pressable
            onPress={onRoll}
            disabled={!canRoll}
            accessibilityRole="button"
            accessibilityLabel={canRoll ? 'Roll the dice' : `${name}'s dice`}
            hitSlop={10}
            style={[styles.tray, canRoll && styles.trayLive]}
          >
            <Animated.View style={{ transform: [{ translateY: nudge.interpolate({ inputRange: [0, 1], outputRange: [0, -7] }) }] }}>
              <Die value={die?.value ?? null} rollKey={die?.rollKey} skin={seat.diceSkin} size={42} />
            </Animated.View>
          </Pressable>
        </View>

        <View style={[styles.nameRow, right && { flexDirection: 'row-reverse' }]}>
          <Text style={styles.name} numberOfLines={1}>{name}</Text>
          {place ? (
            <Text style={styles.place}>{['🥇', '🥈', '🥉'][place - 1] ?? `#${place}`}</Text>
          ) : (
            <View style={styles.homeDots}>
              {[0, 1, 2, 3].map((i) => (
                <View key={i} style={[styles.homeDot, { backgroundColor: i < homeCount ? LUDO.gold : 'rgba(255,255,255,0.25)' }]} />
              ))}
            </View>
          )}
        </View>
        {canRoll && <Text style={[styles.tap, right ? { left: 8 } : { right: 8 }, below ? { top: -12 } : { bottom: -12 }]}>TAP TO ROLL</Text>}
      </LinearGradient>
      {bubble && <SpeechBubble bubble={bubble} above={below} />}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, zIndex: 5 },
  plate: { borderRadius: 18, borderWidth: 2, padding: 6, width: '100%', maxWidth: 190 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  tray: {
    width: 58, height: 58, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  trayLive: { backgroundColor: 'rgba(255,255,255,0.3)', borderWidth: 2, borderColor: LUDO.gold },
  nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 3, paddingHorizontal: 2 },
  name: { color: '#FFF', fontFamily: FONT.bold, fontSize: 12, flexShrink: 1 },
  homeDots: { flexDirection: 'row', gap: 3 },
  homeDot: { width: 7, height: 7, borderRadius: 4 },
  place: { fontSize: 14 },
  botTag: { position: 'absolute', right: 0, bottom: 0, width: 19, height: 19, borderRadius: 10, backgroundColor: LUDO.ink, borderWidth: 1.5, borderColor: '#FFF', alignItems: 'center', justifyContent: 'center' },
  tap: {
    position: 'absolute', backgroundColor: LUDO.gold, color: '#4A2500', fontFamily: FONT.black, fontSize: 9.5,
    paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, overflow: 'hidden',
  },
  bubble: {
    position: 'absolute', backgroundColor: '#FFFFFF', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6,
    marginVertical: 6, maxWidth: 180, boxShadow: '0px 4px 12px rgba(0,0,0,0.35)', zIndex: 30, pointerEvents: 'none',
  },
  bubbleText: { color: LUDO.ink, fontFamily: FONT.bold, fontSize: 13 },
  bubbleEmoji: { fontSize: 32 },
});
