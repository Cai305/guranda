import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import type { CassinoGroupResult } from '../../../games/cards/engine';

const ROWS: { label: string; value: (r: CassinoGroupResult) => string | number }[] = [
  { label: 'Cards', value: (r) => `${r.cards}  (+${r.breakdown.mostCards})` },
  { label: 'Spades', value: (r) => `${r.spades}  (+${r.breakdown.mostSpades})` },
  { label: 'Aces', value: (r) => r.breakdown.aces },
  { label: '10♦', value: (r) => r.breakdown.tenDiamonds },
  { label: '2♠', value: (r) => r.breakdown.twoSpades },
  { label: '5♠', value: (r) => r.breakdown.fiveSpades },
];

interface Props {
  visible: boolean;
  title: string;
  subtitle: string;
  results: CassinoGroupResult[];
  groupName: (result: CassinoGroupResult) => string;
  /** Running match score of a side; only shown when a match target is set. */
  matchTotal?: (result: CassinoGroupResult) => number;
  againLabel?: string;
  onAgain?: () => void;
  onLeave: () => void;
}

export default function ResultSheet({ visible, title, subtitle, results, groupName, matchTotal, againLabel, onAgain, onLeave }: Props) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const cell = [styles.cell, { color: COLORS.text }];
  const head = [styles.label, { color: COLORS.textMuted }];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onLeave}>
      <View style={styles.scrim}>
        <View style={[styles.sheet, { backgroundColor: COLORS.surfaceElevated, borderColor: COLORS.glassBorder }]}>
          <Text style={[styles.title, { color: COLORS.text }]}>{title}</Text>
          <Text style={[styles.subtitle, { color: COLORS.textMuted }]}>{subtitle}</Text>

          <View style={styles.row}>
            <Text style={head} />
            {results.map((r) => (
              <Text key={r.groupId} style={[...cell, styles.name]} numberOfLines={2}>{groupName(r)}</Text>
            ))}
          </View>
          {ROWS.map((row) => (
            <View key={row.label} style={[styles.row, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.glassBorder }]}>
              <Text style={head}>{row.label}</Text>
              {results.map((r) => (
                <Text key={r.groupId} style={cell}>{row.value(r)}</Text>
              ))}
            </View>
          ))}
          <View style={[styles.row, styles.totalRow]}>
            <Text style={[...head, styles.total]}>Points</Text>
            {results.map((r) => (
              <Text key={r.groupId} style={[...cell, styles.total]}>{r.points}</Text>
            ))}
          </View>
          {matchTotal && (
            <View style={styles.row}>
              <Text style={head}>Match</Text>
              {results.map((r) => (
                <Text key={r.groupId} style={cell}>{matchTotal(r)}</Text>
              ))}
            </View>
          )}

          {onAgain && (
            <TouchableOpacity style={styles.again} onPress={onAgain} accessibilityRole="button">
              <Text style={styles.againText}>{againLabel}</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.leave} onPress={onLeave} accessibilityRole="button">
            <Text style={{ color: COLORS.textMuted, fontWeight: '700' }}>Back to lobby</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, padding: 18, gap: 2 },
  title: { fontSize: 24, fontWeight: '900', textAlign: 'center' },
  subtitle: { fontSize: 13, textAlign: 'center', marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5 },
  label: { width: 64, fontSize: 12, fontWeight: '700' },
  cell: { flex: 1, textAlign: 'center', fontSize: 13, fontVariant: ['tabular-nums'] },
  name: { fontWeight: '800' },
  totalRow: { borderTopWidth: 2, borderTopColor: '#F4C95D' },
  total: { fontSize: 17, fontWeight: '900' },
  again: { marginTop: 12, backgroundColor: '#F4C95D', borderRadius: 999, paddingVertical: 14, alignItems: 'center' },
  againText: { color: '#3B2604', fontWeight: '900', fontSize: 15 },
  leave: { paddingVertical: 12, alignItems: 'center' },
});
