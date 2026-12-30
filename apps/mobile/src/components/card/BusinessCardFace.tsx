import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { BusinessCard, CARD_THEMES } from '../../data/businessCardApi';

const shortAddress = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

/** The card itself: what is on screen is also what gets shared as a picture. */
export default function BusinessCardFace({ card }: { card: BusinessCard }) {
  const t = CARD_THEMES[card.theme] ?? CARD_THEMES.violet;
  const rows = [
    card.phone && { icon: 'call' as const, value: card.phone },
    card.email && { icon: 'mail' as const, value: card.email },
    card.website && { icon: 'globe-outline' as const, value: shortAddress(card.website) },
    card.location && { icon: 'location' as const, value: card.location },
  ].filter(Boolean) as { icon: React.ComponentProps<typeof Ionicons>['name']; value: string }[];
  const initial = (card.displayName || card.username).charAt(0).toUpperCase();

  return (
    <LinearGradient colors={[t.from, t.to]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
      <View style={styles.who}>
        <View style={[styles.photo, { borderColor: t.accent }]}>
          {card.avatarUrl
            ? <Image source={{ uri: card.avatarUrl }} style={styles.photoImg} />
            : <Text style={[styles.initial, { color: t.text }]}>{initial}</Text>}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.name, { color: t.text }]} numberOfLines={2}>{card.displayName}</Text>
          {!!card.headline && <Text style={[styles.role, { color: t.text }]} numberOfLines={1}>{card.headline}</Text>}
          {!!card.company && <Text style={[styles.company, { color: t.muted }]} numberOfLines={1}>{card.company}</Text>}
        </View>
      </View>

      <View style={[styles.rule, { backgroundColor: t.muted }]} />

      <View style={styles.bottom}>
        <View style={styles.contacts}>
          {rows.map((r) => (
            <View key={r.icon} style={styles.row}>
              <Ionicons name={r.icon} size={14} color={t.accent} />
              <Text style={[styles.rowText, { color: t.text }]} numberOfLines={1}>{r.value}</Text>
            </View>
          ))}
          {!rows.length && (
            <Text style={[styles.rowText, { color: t.muted }]} numberOfLines={3}>{card.bio || 'Scan to connect with me on Guranda.'}</Text>
          )}
        </View>
        {/* Always dark on white, whatever the card colour, so any camera reads it. */}
        <View style={styles.qr}>
          <QRCode value={card.url} size={82} color="#000000" backgroundColor="#FFFFFF" />
        </View>
      </View>

      <View style={styles.foot}>
        <Text style={[styles.handle, { color: t.accent }]} numberOfLines={1}>@{card.username}</Text>
        <Text style={[styles.brand, { color: t.muted }]}>Guranda</Text>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 22, padding: 20, width: '100%', overflow: 'hidden' },
  who: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  photo: { width: 66, height: 66, borderRadius: 33, borderWidth: 3, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  photoImg: { width: '100%', height: '100%' },
  initial: { fontSize: 26, fontWeight: '900' },
  name: { fontSize: 21, fontWeight: '900', lineHeight: 25 },
  role: { fontSize: 14, fontWeight: '700', marginTop: 2 },
  company: { fontSize: 13, marginTop: 1 },
  rule: { height: StyleSheet.hairlineWidth, opacity: 0.5, marginVertical: 14 },
  bottom: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  contacts: { flex: 1, minWidth: 0, gap: 7 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowText: { flex: 1, fontSize: 12.5, fontWeight: '600' },
  qr: { backgroundColor: '#FFFFFF', padding: 7, borderRadius: 12 },
  foot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, gap: 10 },
  handle: { flex: 1, fontSize: 13, fontWeight: '800' },
  brand: { fontSize: 12, fontWeight: '900', letterSpacing: 1.5 },
});
