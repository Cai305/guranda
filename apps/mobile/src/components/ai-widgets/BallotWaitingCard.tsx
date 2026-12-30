// What the assistant found waiting for your vote. Polls are voted here; the
// rest open in Ballot, where the checks each one needs take place.
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { PollCard } from '../cards/BallotCards';
import { closesLabel, Inbox, openBallot } from '../../screens/voting/ballotApi';

export default function BallotWaitingCard({ inbox, navigation }: { inbox: Inbox; navigation: any }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const pending = inbox?.pending ?? [];
  const polls = pending.filter((i) => i.kind === 'poll').slice(0, 3);
  const others = pending.filter((i) => i.kind !== 'poll').slice(0, 5);

  return (
    <View style={s.stack}>
      {polls.map((item) => (
        <PollCard key={item.id} pollId={item.id} initial={item.poll} navigation={navigation} />
      ))}
      {others.map((item) => (
        <Pressable
          key={`${item.kind}-${item.id}`}
          accessibilityRole="button"
          onPress={() =>
            item.kind === 'election'
              ? openBallot(navigation, 'ElectionDetail', { electionId: item.id })
              : openBallot(navigation, 'VotingHome')
          }
          style={[s.row, { backgroundColor: COLORS.surface, borderColor: COLORS.border }]}
        >
          <Ionicons name="checkmark-done-circle" size={20} color={COLORS.primary} />
          <View style={s.text}>
            <Text numberOfLines={1} style={[s.title, { color: COLORS.text }]}>{item.title}</Text>
            <Text numberOfLines={1} style={[s.sub, { color: COLORS.textMuted }]}>
              {[item.context, item.detail, closesLabel(item.closesAt)].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
        </Pressable>
      ))}
      <Pressable accessibilityRole="button" onPress={() => openBallot(navigation, 'VotingHome')} style={s.all}>
        <Text style={[s.allText, { color: COLORS.primary }]}>{pending.length ? 'Open Ballot' : 'Nothing to vote on · Open Ballot'}</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  stack: { gap: 8, alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 14, padding: 12 },
  text: { flex: 1 },
  title: { fontSize: 14, fontWeight: '700' },
  sub: { fontSize: 12, marginTop: 1 },
  all: { alignItems: 'center', paddingVertical: 8 },
  allText: { fontSize: 13, fontWeight: '700' },
});
