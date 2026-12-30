// The chunky buttons, coins, avatars and sheets the Ludo screens are built from.
import React, { useRef } from 'react';
import {
  ActivityIndicator, Animated, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View,
  type StyleProp, type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Path } from 'react-native-svg';
import { FONT, LUDO, NATIVE_DRIVER } from './ludoStyle';

export const BUTTON_TONES = {
  gold: { face: ['#FFE35C', '#FFB300'] as const, lip: '#A96A00', text: '#4A2500' },
  green: { face: ['#4CF08F', '#0FB357'] as const, lip: '#066B33', text: '#FFFFFF' },
  blue: { face: ['#4FB8FF', '#1F6FEA'] as const, lip: '#0C3F9E', text: '#FFFFFF' },
  pink: { face: ['#FF77B7', '#EA2C7E'] as const, lip: '#96104A', text: '#FFFFFF' },
  violet: { face: ['#B478FF', '#7A2FE8'] as const, lip: '#45149A', text: '#FFFFFF' },
  red: { face: ['#FF7A7A', '#E5293F'] as const, lip: '#8E0C22', text: '#FFFFFF' },
  slate: { face: ['#8E86B8', '#5F5790'] as const, lip: '#37305E', text: '#FFFFFF' },
};
export type ButtonTone = keyof typeof BUTTON_TONES;

/** A raised button that sinks when pressed. */
export function GlossyButton({
  label, sub, icon, tone = 'gold', onPress, disabled, loading, big, small, style, children, accessibilityLabel,
}: {
  label?: string;
  sub?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  tone?: ButtonTone;
  onPress?: () => void;
  disabled?: boolean;
  loading?: boolean;
  big?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  accessibilityLabel?: string;
}) {
  const sink = useRef(new Animated.Value(0)).current;
  const t = BUTTON_TONES[tone];
  const depth = small ? 4 : 6;
  const radius = big ? 26 : small ? 14 : 20;
  const to = (v: number) =>
    Animated.timing(sink, { toValue: v, duration: v ? 60 : 120, useNativeDriver: NATIVE_DRIVER }).start();

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => to(depth - 1)}
      onPressOut={() => to(0)}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={[{ opacity: disabled ? 0.55 : 1 }, style]}
    >
      <View style={{ borderRadius: radius, backgroundColor: t.lip, paddingBottom: depth, flexGrow: 1 }}>
        <Animated.View style={{ transform: [{ translateY: sink }], flexGrow: 1 }}>
          <LinearGradient
            colors={t.face}
            style={[
              ui.face,
              { borderRadius: radius, paddingVertical: big ? 18 : small ? 8 : 13, paddingHorizontal: small ? 14 : 18 },
            ]}
          >
            <View style={[ui.gloss, { borderRadius: radius }]} />
            {loading ? (
              <ActivityIndicator color={t.text} />
            ) : children ? (
              children
            ) : (
              <View style={ui.row}>
                {icon && <Ionicons name={icon} size={big ? 30 : small ? 16 : 22} color={t.text} />}
                <View style={{ alignItems: icon ? 'flex-start' : 'center', flexShrink: 1 }}>
                  {!!label && (
                    <Text style={[ui.label, { color: t.text, fontSize: big ? 22 : small ? 13 : 16 }]} numberOfLines={1}>
                      {label}
                    </Text>
                  )}
                  {!!sub && <Text style={[ui.sub, { color: t.text }]} numberOfLines={1}>{sub}</Text>}
                </View>
              </View>
            )}
          </LinearGradient>
        </Animated.View>
      </View>
    </Pressable>
  );
}

export function Coin({ size = 18 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={11} fill="#C77D00" />
      <Circle cx={12} cy={11.3} r={10} fill="#FFC71F" />
      <Circle cx={12} cy={11.3} r={7} fill="#FFE27A" />
      <Path d="M12 6.4l1.45 3 3.3.45-2.4 2.3.6 3.25L12 13.85 9.05 15.4l.6-3.25-2.4-2.3 3.3-.45z" fill="#C77D00" />
    </Svg>
  );
}

export function CoinPill({ amount, onPress }: { amount: number | null; onPress?: () => void }) {
  return (
    <Pressable style={ui.pill} onPress={onPress} accessibilityLabel={`${amount ?? 0} Ludo coins`}>
      <Coin size={22} />
      <Text style={ui.pillText}>{amount === null ? '…' : amount.toLocaleString('en-ZA')}</Text>
    </Pressable>
  );
}

export function RoundButton({ icon, label, onPress, badge }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  badge?: number | boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [ui.round, pressed && { transform: [{ scale: 0.92 }] }]}
    >
      <Ionicons name={icon} size={21} color="#FFF" />
      {!!badge && (
        <View style={ui.badge}>
          {typeof badge === 'number' && <Text style={ui.badgeText}>{badge > 9 ? '9+' : badge}</Text>}
        </View>
      )}
    </Pressable>
  );
}

export function Avatar({ uri, name, size, tone }: { uri?: string | null; name: string; size: number; tone: { base: string; dark: string } }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: tone.base, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      {uri ? (
        <Image source={{ uri }} style={{ width: size, height: size }} />
      ) : (
        <Text style={{ color: '#FFF', fontFamily: FONT.black, fontSize: size * 0.42 }}>
          {(name.trim()[0] || '?').toUpperCase()}
        </Text>
      )}
    </View>
  );
}

/** A bottom sheet with a gold ribbon title. */
export function Sheet({ visible, title, onClose, children }: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={ui.sheetRoot}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={ui.sheet}>
          <LinearGradient colors={['#4B22C9', '#24106E']} style={ui.sheetInner}>
            <LinearGradient colors={['#FFE35C', '#FFB300']} style={ui.ribbon}>
              <Text style={ui.ribbonText}>{title}</Text>
            </LinearGradient>
            <Pressable style={ui.close} onPress={onClose} hitSlop={10} accessibilityLabel="Close">
              <Ionicons name="close" size={22} color="#FFF" />
            </Pressable>
            <ScrollView contentContainerStyle={ui.sheetBody} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          </LinearGradient>
        </View>
      </View>
    </Modal>
  );
}

export const ui = StyleSheet.create({
  face: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexGrow: 1 },
  gloss: { position: 'absolute', left: 6, right: 6, top: 3, height: '42%', backgroundColor: 'rgba(255,255,255,0.26)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  label: { fontFamily: FONT.black, letterSpacing: 0.4 },
  sub: { fontFamily: FONT.semi, fontSize: 11.5, opacity: 0.85 },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(8,4,40,0.45)',
    borderRadius: 20, paddingLeft: 5, paddingRight: 13, paddingVertical: 5, borderWidth: 1.5, borderColor: 'rgba(255,210,63,0.55)',
  },
  pillText: { color: LUDO.gold, fontFamily: FONT.heavy, fontSize: 14 },
  round: {
    width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(8,4,40,0.4)', borderWidth: 1.5, borderColor: LUDO.panelLine,
  },
  badge: {
    position: 'absolute', top: -3, right: -3, minWidth: 15, height: 15, borderRadius: 8,
    backgroundColor: LUDO.danger, borderWidth: 1.5, borderColor: '#FFF', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3,
  },
  badgeText: { color: '#FFF', fontSize: 8.5, fontWeight: '800' },
  sheetRoot: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(6,2,30,0.66)' },
  sheet: { maxHeight: '86%', borderTopLeftRadius: 30, borderTopRightRadius: 30, borderWidth: 3, borderBottomWidth: 0, borderColor: LUDO.gold, overflow: 'hidden', width: '100%', maxWidth: 560, alignSelf: 'center' },
  sheetInner: { paddingTop: 16, flexShrink: 1 },
  ribbon: { alignSelf: 'center', paddingHorizontal: 30, paddingVertical: 6, borderRadius: 16, borderBottomWidth: 4, borderColor: '#A96A00' },
  ribbonText: { color: '#4A2500', fontFamily: FONT.black, fontSize: 17 },
  close: { position: 'absolute', right: 14, top: 16, width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.3)', alignItems: 'center', justifyContent: 'center' },
  sheetBody: { padding: 18, paddingBottom: 30, gap: 12 },
});
