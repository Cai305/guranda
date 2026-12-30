// Shared look and helpers for the Ride screens: a plain, high-contrast sheet
// over a map, with one solid button per step.
import React, { useMemo } from 'react';
import {
  ActivityIndicator, Image, Pressable, StyleProp, StyleSheet, Text, View, ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../../context/ThemeContext';

export interface Coord { lat: number; lng: number }
export interface Place extends Coord { address: string }
export type RideClassId = 'GO' | 'COMFORT' | 'XL';

export const RIDE_CLASS_NAMES: Record<RideClassId, string> = { GO: 'Guranda Go', COMFORT: 'Comfort', XL: 'XL' };
/** Shown before the device shares where it is. */
export const FALLBACK_CENTER: Coord = { lat: -26.2041, lng: 28.0473 };
export const EMERGENCY_NUMBER = '112';

export function useRidePalette() {
  const { theme } = useTheme();
  const { COLORS } = theme;
  return useMemo(() => {
    const hex = COLORS.background.replace('#', '');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const dark = 0.299 * r + 0.587 * g + 0.114 * b < 128;
    return {
      dark,
      ink: COLORS.text,
      paper: COLORS.background,
      card: dark ? COLORS.surface : '#F3F3F3',
      muted: COLORS.textMuted,
      line: dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.09)',
      good: COLORS.success,
      bad: COLORS.error,
      gold: COLORS.gold,
      accent: '#276EF1',
    };
  }, [COLORS]);
}
export type RidePalette = ReturnType<typeof useRidePalette>;

export const money = (n: number | null | undefined) => `R${Number(n ?? 0).toFixed(2)}`;
export const clock = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
export const inMinutes = (min: number) => clock(new Date(Date.now() + min * 60_000));
export const kmText = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`);
export const personName = (p: any, fallback: string) => p?.profile?.displayName || p?.username || fallback;

/** The bottom card every step sits in. */
export function RideSheet({ children, style, handle = true }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; handle?: boolean }) {
  const p = useRidePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.sheet, { backgroundColor: p.paper, borderColor: p.line, paddingBottom: 18 + insets.bottom }, style]}>
      {handle && <View style={[styles.handle, { backgroundColor: p.line }]} />}
      {children}
    </View>
  );
}

export function BigButton({
  label, onPress, disabled, busy, tone = 'solid', icon, style,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  tone?: 'solid' | 'soft' | 'danger' | 'go';
  icon?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
}) {
  const p = useRidePalette();
  const bg = tone === 'solid' ? p.ink : tone === 'go' ? p.accent : p.card;
  const fg = tone === 'solid' ? p.paper : tone === 'go' ? '#FFF' : tone === 'danger' ? p.bad : p.ink;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.85 : 1 }, style]}
    >
      {busy ? <ActivityIndicator color={fg} /> : (
        <>
          {icon && <Ionicons name={icon} size={19} color={fg} />}
          <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

/** Round button with a caption underneath: message, share, safety… */
export function ActionButton({ icon, label, onPress, tint }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; tint?: string }) {
  const p = useRidePalette();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.action, pressed && { opacity: 0.7 }]}>
      <View style={[styles.actionCircle, { backgroundColor: p.card }]}>
        <Ionicons name={icon} size={20} color={tint ?? p.ink} />
      </View>
      <Text style={[styles.actionLabel, { color: p.muted }]}>{label}</Text>
    </Pressable>
  );
}

export function RoundIcon({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  const p = useRidePalette();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={[styles.round, { backgroundColor: p.paper }]}>
      <Ionicons name={icon} size={21} color={p.ink} />
    </Pressable>
  );
}

export function PersonFace({ person, size = 52 }: { person: any; size?: number }) {
  const p = useRidePalette();
  const uri = person?.profile?.avatarUrl;
  const circle = { width: size, height: size, borderRadius: size / 2, backgroundColor: p.card };
  if (uri) return <Image source={{ uri }} style={circle} />;
  return (
    <View style={[circle, styles.center]}>
      <Text style={{ color: p.ink, fontSize: size * 0.4, fontWeight: '800' }}>{personName(person, '?').charAt(0).toUpperCase()}</Text>
    </View>
  );
}

/** A side view of the car, longer and taller for the bigger classes. */
export function CarArt({ kind, width = 68 }: { kind: RideClassId; width?: number }) {
  const p = useRidePalette();
  const body = kind === 'COMFORT' ? '#3B4252' : kind === 'XL' ? '#276EF1' : p.dark ? '#E5E7EB' : '#A7ADB8';
  const shell = kind === 'XL'
    ? 'M4 30 L6 14 Q8 8 16 8 L44 8 Q52 8 58 18 L66 20 Q70 21 70 26 L70 30 Z'
    : 'M4 30 L5 23 Q6 20 12 19 L22 10 Q24 8 29 8 L43 8 Q49 8 53 13 L58 19 L66 21 Q70 22 70 27 L70 30 Z';
  const glass = kind === 'XL'
    ? 'M16 12 L30 12 L30 19 L13 19 Z M34 12 L45 12 L52 19 L34 19 Z'
    : 'M24 12 L34 12 L34 19 L17 19 Z M38 12 L45 12 L51 19 L38 19 Z';
  return (
    <Svg width={width} height={width * 0.54} viewBox="0 0 74 40">
      <Rect x={6} y={35} width={62} height={3} rx={1.5} fill="#000" opacity={0.12} />
      <Path d={shell} fill={body} />
      <Path d={glass} fill={p.dark ? '#1F2937' : '#EEF2F7'} />
      {[19, 55].map((x) => (
        <React.Fragment key={x}>
          <Circle cx={x} cy={30} r={7} fill="#111827" />
          <Circle cx={x} cy={30} r={2.8} fill="#D1D5DB" />
        </React.Fragment>
      ))}
    </Svg>
  );
}

export function Stars({ value, onChange, size = 38 }: { value: number; onChange?: (n: number) => void; size?: number }) {
  const p = useRidePalette();
  return (
    <View style={styles.stars}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable key={n} disabled={!onChange} onPress={() => onChange?.(n)} accessibilityLabel={`${n} stars`} style={{ padding: 4 }}>
          <Ionicons name={n <= value ? 'star' : 'star-outline'} size={size} color={n <= value ? p.gold : p.muted} />
        </Pressable>
      ))}
    </View>
  );
}

/** Errors and news, shown in the sheet itself: pop-up alerts don't appear on web. */
export function Notice({ text, onClose }: { text: string | null; onClose: () => void }) {
  const p = useRidePalette();
  if (!text) return null;
  return (
    <Pressable onPress={onClose} accessibilityRole="alert" style={[styles.notice, { backgroundColor: p.ink }]}>
      <Text style={[styles.noticeText, { color: p.paper }]}>{text}</Text>
      <Ionicons name="close" size={16} color={p.paper} />
    </Pressable>
  );
}

export function ListRow({
  icon, title, sub, right, onPress,
}: { icon: keyof typeof Ionicons.glyphMap; title: string; sub?: string; right?: React.ReactNode; onPress?: () => void }) {
  const p = useRidePalette();
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole="button" accessibilityLabel={title} style={({ pressed }) => [styles.row, { borderBottomColor: p.line }, pressed && { opacity: 0.7 }]}>
      <View style={[styles.rowIcon, { backgroundColor: p.card }]}>
        <Ionicons name={icon} size={18} color={p.ink} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowTitle, { color: p.ink }]} numberOfLines={1}>{title}</Text>
        {!!sub && <Text style={[styles.rowSub, { color: p.muted }]} numberOfLines={1}>{sub}</Text>}
      </View>
      {right}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, paddingHorizontal: 18, paddingTop: 8, boxShadow: '0px -6px 24px rgba(0,0,0,0.18)', width: '100%', maxWidth: 560, alignSelf: 'center' },
  handle: { width: 38, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 10 },
  button: { height: 54, borderRadius: 12, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  buttonText: { fontSize: 17, fontWeight: '700' },
  action: { alignItems: 'center', gap: 6, minWidth: 66 },
  actionCircle: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { fontSize: 11.5, fontWeight: '600' },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', boxShadow: '0px 3px 10px rgba(0,0,0,0.25)' },
  center: { alignItems: 'center', justifyContent: 'center' },
  stars: { flexDirection: 'row', justifyContent: 'center' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 10 },
  noticeText: { flex: 1, fontSize: 13.5, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth },
  rowIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  rowSub: { fontSize: 12.5, marginTop: 1 },
});
