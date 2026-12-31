import React from 'react';
import { View, Text, Image, StyleSheet, TouchableOpacity } from 'react-native';
import CassinoCard, { cardName } from './CassinoCard';
import type { Card } from '../../../games/cards/engine';

const SEAT_COLORS = ['#7C3AED', '#0891B2', '#D97706', '#DB2777'];

interface Props {
  seatIndex: number;
  name: string;
  avatarUrl?: string;
  cardsInHand: number;
  cardsTaken: number;
  active: boolean;
  partner?: boolean;
  /** Top of their captured pile: the card an opponent can take. */
  pileTop?: Card;
  pileGlow?: 'target' | 'picked';
  onPressPile?: () => void;
}

/** Another player at the table: who they are, what they hold and what they have taken. */
export default function Seat({ seatIndex, name, avatarUrl, cardsInHand, cardsTaken, active, partner, pileTop, pileGlow, onPressPile }: Props) {
  return (
    <View style={[styles.seat, active && styles.active]} accessibilityLabel={`${name}, ${cardsInHand} cards in hand, ${cardsTaken} taken${active ? ', playing now' : ''}`}>
      <View style={[styles.avatar, { backgroundColor: SEAT_COLORS[seatIndex % SEAT_COLORS.length] }]}>
        {avatarUrl ? (
          <Image source={{ uri: avatarUrl }} style={styles.avatarImage} />
        ) : (
          <Text style={styles.initial}>{name.replace(/^Bot /, '').charAt(0).toUpperCase()}</Text>
        )}
      </View>
      <Text style={styles.name} numberOfLines={1}>{name}</Text>
      {partner && <Text style={styles.partner}>PARTNER</Text>}
      <View style={styles.counts}>
        <CassinoCard size="mini" />
        <Text style={styles.count}>{cardsInHand}</Text>
      </View>
      <Text style={styles.taken}>Took {cardsTaken}</Text>
      {pileTop && (
        <TouchableOpacity onPress={onPressPile} disabled={!onPressPile} hitSlop={8} accessibilityLabel={`Top of ${name}'s pile: ${cardName(pileTop)}`}>
          <CassinoCard card={pileTop} size="mini" glow={pileGlow} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  seat: { alignItems: 'center', gap: 2, width: 68, paddingVertical: 6, borderRadius: 14, borderWidth: 2, borderColor: 'transparent' },
  active: { borderColor: '#F4C95D', backgroundColor: 'rgba(244,201,93,0.14)' },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: 36, height: 36 },
  initial: { color: '#fff', fontWeight: '900', fontSize: 16 },
  name: { color: '#fff', fontSize: 11, fontWeight: '700', maxWidth: 64 },
  partner: { color: '#F4C95D', fontSize: 8, fontWeight: '900', letterSpacing: 1 },
  counts: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  count: { color: '#fff', fontWeight: '900', fontSize: 14 },
  taken: { color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: '600' },
});
