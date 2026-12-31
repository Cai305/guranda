import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import type { Card } from '../../../games/cards/engine';

export const SUIT_GLYPH: Record<Card['suit'], string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RANK_LABEL: Record<number, string> = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };

export function cardName(card: Card): string {
  return `${RANK_LABEL[card.rank] ?? card.rank}${SUIT_GLYPH[card.suit]}`;
}

/** Cards that score on their own: the aces, 2♠, 5♠ and 10♦. */
export function isPointCard(card: Card): boolean {
  return card.rank === 1 || (card.suit === 'S' && (card.rank === 2 || card.rank === 5)) || (card.suit === 'D' && card.rank === 10);
}

export const CARD_SIZES = {
  mini: { width: 26, height: 37, corner: 11, pip: 13 },
  table: { width: 48, height: 68, corner: 15, pip: 24 },
  hand: { width: 62, height: 90, corner: 20, pip: 32 },
};

interface Props {
  card?: Card;
  size?: keyof typeof CARD_SIZES;
  /** Outline for a card the selected move would take. */
  glow?: 'target' | 'picked';
}

export default function CassinoCard({ card, size = 'table', glow }: Props) {
  const d = CARD_SIZES[size];
  const box = { width: d.width, height: d.height, borderRadius: Math.round(d.width * 0.14) };

  if (!card) {
    return (
      <LinearGradient colors={['#9F1D35', '#4C0519'] as const} style={[styles.base, styles.back, box]}>
        <View style={[styles.backInset, { borderRadius: box.borderRadius - 2 }]} />
      </LinearGradient>
    );
  }

  const color = card.suit === 'H' || card.suit === 'D' ? '#C8102E' : '#17181C';
  return (
    <View style={[styles.base, styles.face, box, glow === 'target' && styles.target, glow === 'picked' && styles.picked]}>
      {/* The corner stays readable when cards overlap in the hand. */}
      <View style={styles.corner}>
        <Text style={[styles.rank, { fontSize: d.corner, color, lineHeight: d.corner + 2 }]}>{RANK_LABEL[card.rank] ?? card.rank}</Text>
        <Text style={{ fontSize: d.corner - 3, color, lineHeight: d.corner - 1 }}>{SUIT_GLYPH[card.suit]}</Text>
      </View>
      {size !== 'mini' && <Text style={[styles.pip, { fontSize: d.pip, color }]}>{SUIT_GLYPH[card.suit]}</Text>}
      {isPointCard(card) && <View style={styles.pointDot} />}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 3,
    elevation: 3,
  },
  face: { backgroundColor: '#FDFBF5', borderColor: '#D8D2C2' },
  back: { borderColor: '#F4C95D', padding: 3 },
  backInset: { flex: 1, borderWidth: 1, borderColor: 'rgba(244,201,93,0.55)' },
  target: { borderColor: '#F4C95D', borderWidth: 2, shadowColor: '#F4C95D', shadowOpacity: 0.9, shadowRadius: 8 },
  picked: { borderColor: '#7C3AED', borderWidth: 3, backgroundColor: '#F1EBFF' },
  corner: { position: 'absolute', top: 3, left: 4, alignItems: 'center' },
  rank: { fontWeight: '900' },
  pip: { position: 'absolute', right: 6, bottom: 5 },
  pointDot: { position: 'absolute', top: 5, right: 5, width: 7, height: 7, borderRadius: 4, backgroundColor: '#E0A106' },
});
