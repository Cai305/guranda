import React from 'react';
import { View, Text, TouchableOpacity, Switch, ActivityIndicator, StyleProp, ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { PLATFORM_COLORS, WC_TYPE_BY_ID } from '../../config/watercooler';

// Small shared pieces for the Platform screens, so every screen speaks the
// same visual language (headers, cards, big pill buttons, toggles).

export const accentOf = (colorIdx: number) => PLATFORM_COLORS[colorIdx] ?? PLATFORM_COLORS[0];

export function ScreenShell({
  title, onBack, right, children, edges,
}: { title?: string; onBack?: () => void; right?: React.ReactNode; children: React.ReactNode; edges?: any }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.background }} edges={edges ?? ['top', 'bottom']}>
      {(title || onBack) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 12 }}>
          {onBack ? (
            <TouchableOpacity
              onPress={onBack}
              accessibilityLabel="Go back"
              style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="chevron-back" size={22} color={COLORS.text} />
            </TouchableOpacity>
          ) : <View style={{ width: 40 }} />}
          <Text style={{ flex: 1, color: COLORS.text, fontSize: 20, fontWeight: '800' }} numberOfLines={1}>{title}</Text>
          {right}
        </View>
      )}
      {children}
    </SafeAreaView>
  );
}

export function Card({ children, style, tint }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; tint?: string }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  return (
    <View
      style={[{
        backgroundColor: tint ? tint + '1a' : COLORS.glass,
        borderWidth: 1,
        borderColor: tint ? tint + '66' : COLORS.glassBorder,
        borderRadius: 18,
        padding: 16,
      }, style]}
    >
      {children}
    </View>
  );
}

export function Label({ children, style }: { children: React.ReactNode; style?: any }) {
  const { theme } = useTheme();
  return (
    <Text style={[{ color: theme.COLORS.textMuted, fontSize: 12, fontWeight: '800', letterSpacing: 0.7, textTransform: 'uppercase' }, style]}>
      {children}
    </Text>
  );
}

export function BigButton({
  label, onPress, tint, ink, disabled, busy, ghost, danger, icon, style,
}: {
  label: string; onPress: () => void; tint?: string; ink?: string; disabled?: boolean; busy?: boolean;
  ghost?: boolean; danger?: boolean; icon?: string; style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const bg = danger ? '#b5122c' : ghost ? COLORS.glass : tint || COLORS.primary;
  const fg = danger ? '#fff' : ghost ? COLORS.text : ink || '#fff';
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || busy}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[{
        height: 52, borderRadius: 26, backgroundColor: bg, alignItems: 'center', justifyContent: 'center',
        flexDirection: 'row', gap: 8, paddingHorizontal: 22, opacity: disabled ? 0.45 : 1,
        borderWidth: ghost ? 1 : 0, borderColor: COLORS.glassBorder,
      }, style]}
    >
      {busy ? <ActivityIndicator color={fg} /> : (
        <>
          {icon ? <Ionicons name={icon as any} size={18} color={fg} /> : null}
          <Text style={{ color: fg, fontSize: 16, fontWeight: '800' }}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

export function Row({
  title, sub, right, onPress, icon, tint, last,
}: { title: string; sub?: string; right?: React.ReactNode; onPress?: () => void; icon?: string; tint?: string; last?: boolean }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const Inner: any = onPress ? TouchableOpacity : View;
  return (
    <Inner
      onPress={onPress}
      activeOpacity={0.7}
      style={{
        flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14,
        borderBottomWidth: last ? 0 : 1, borderBottomColor: COLORS.glassBorder,
      }}
    >
      {icon ? (
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: (tint || COLORS.primary) + '33', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon as any} size={18} color={tint || COLORS.primary} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: '700' }}>{title}</Text>
        {!!sub && <Text style={{ color: COLORS.textMuted, fontSize: 13, marginTop: 2, lineHeight: 18 }}>{sub}</Text>}
      </View>
      {right}
      {onPress && !right ? <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} /> : null}
    </Inner>
  );
}

export function Toggle({ value, onChange, tint, disabled }: { value: boolean; onChange: (v: boolean) => void; tint?: string; disabled?: boolean }) {
  const { theme } = useTheme();
  return (
    <Switch
      value={value}
      onValueChange={onChange}
      disabled={disabled}
      trackColor={{ false: theme.COLORS.border, true: tint || theme.COLORS.primary }}
      thumbColor="#fff"
    />
  );
}

export function TypeBadge({ type, small }: { type?: string | null; small?: boolean }) {
  const def = type ? WC_TYPE_BY_ID[type] : undefined;
  if (!def) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: def.tint + '2b', paddingHorizontal: small ? 8 : 10, paddingVertical: small ? 3 : 5, borderRadius: 14, alignSelf: 'flex-start' }}>
      <Ionicons name={def.icon as any} size={small ? 11 : 13} color={def.tint} />
      <Text style={{ color: def.tint, fontSize: small ? 11 : 12, fontWeight: '800' }}>{def.name}</Text>
    </View>
  );
}

export function Centered({ children }: { children: React.ReactNode }) {
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 }}>{children}</View>;
}

export const ago = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86400_000);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  if (days <= 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`;
};
