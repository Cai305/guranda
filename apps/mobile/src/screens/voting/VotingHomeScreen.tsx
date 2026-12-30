// Ballot: everything waiting for your vote, wherever in Guranda it was raised.
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import SessionHeaderActions from '../../components/SessionHeaderActions';
import { PollCard } from '../../components/cards/BallotCards';
import { ballotRequest, BallotItem, closesLabel, Inbox } from './ballotApi';

const STRUCTURE_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  HOA: 'home', CORPORATE: 'briefcase', UNION: 'people', CLUB: 'ribbon', STUDENT_BODY: 'school', OTHER: 'business',
};

const KIND: Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap; color: string }> = {
  election: { label: 'ELECTION', icon: 'checkmark-done-circle', color: '#8B5CF6' },
  stokvel: { label: 'STOKVEL MONEY REQUEST', icon: 'cash', color: '#10B981' },
  live: { label: 'LIVE POLL', icon: 'radio', color: '#EF4444' },
  challenge: { label: 'CHALLENGE', icon: 'trophy', color: '#F59E0B' },
};

type Tab = 'vote' | 'results' | 'groups';

export default function VotingHomeScreen({ navigation }: any) {
  const { theme } = useTheme();
  const { COLORS, GRADIENTS } = theme;
  const styles = useThemedStyles(({ COLORS, TYPOGRAPHY, SPACING }) => ({
    container: { flex: 1, backgroundColor: COLORS.background },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.lg, paddingVertical: 12, gap: 4 },
    headerCenter: { flex: 1 },
    headerTitle: { ...TYPOGRAPHY.h2 },
    headerSub: { color: COLORS.textMuted, fontSize: 12 },
    actions: { flexDirection: 'row', gap: 10, paddingHorizontal: SPACING.lg, marginBottom: 12 },
    action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 999, paddingVertical: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
    actionMain: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
    actionText: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
    tabs: { flexDirection: 'row', marginHorizontal: SPACING.lg, padding: 4, borderRadius: 999, backgroundColor: COLORS.surface, marginBottom: 12 },
    tab: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 999 },
    tabOn: { backgroundColor: COLORS.surfaceElevated },
    tabText: { color: COLORS.textMuted, fontSize: 13, fontWeight: '700' },
    tabTextOn: { color: COLORS.text },
    list: { paddingHorizontal: SPACING.lg, gap: 12, paddingBottom: 48 },
    card: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 12, borderWidth: 1, borderColor: COLORS.border, gap: 8 },
    kindRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    kind: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
    title: { color: COLORS.text, fontSize: 15, fontWeight: '700' },
    sub: { color: COLORS.textMuted, fontSize: 12 },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    button: { flexGrow: 1, alignItems: 'center', borderRadius: 999, paddingVertical: 10, paddingHorizontal: 14, backgroundColor: COLORS.primary },
    buttonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
    chip: { borderRadius: 999, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 14, paddingVertical: 9 },
    chipText: { color: COLORS.text, fontSize: 13, fontWeight: '600' },
    group: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: COLORS.surface, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: COLORS.border },
    groupIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: `${COLORS.primary}22`, justifyContent: 'center', alignItems: 'center' },
    empty: { alignItems: 'center', paddingVertical: 48, gap: 10 },
    emptyText: { color: COLORS.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
    error: { color: COLORS.error, fontSize: 12 },
  }));

  const [tab, setTab] = useState<Tab>('vote');
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [groups, setGroups] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  /** Requests answered just now, so the card says what happened instead of vanishing. */
  const [answered, setAnswered] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    try {
      const [next, mine] = await Promise.all([
        ballotRequest<Inbox>('/voting/inbox'),
        ballotRequest<any[]>('/voting/structures/mine'),
      ]);
      setInbox(next);
      setGroups(Array.isArray(mine) ? mine : []);
      setAnswered({});
      setError('');
    } catch (e: any) {
      setError(e.message);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const answer = async (item: BallotItem, path: string, body: unknown, said: string) => {
    setBusy(item.id);
    setError('');
    try {
      await ballotRequest(path, body);
      setAnswered((a) => ({ ...a, [item.id]: said }));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  // Approving can release group money, so it is confirmed first.
  const decide = (item: BallotItem, choice: 'APPROVE' | 'REJECT') => {
    const verb = choice === 'APPROVE' ? 'Approve' : 'Reject';
    Alert.alert(`${verb} this request?`, `${item.title} · ${item.amountXrp} XRP from ${item.context}. A vote cannot be changed.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: verb, onPress: () => answer(item, `/finance/requests/${item.id}/vote`, { choice }, `You voted to ${verb.toLowerCase()} it`) },
    ]);
  };

  const openItem = (item: BallotItem) => {
    if (item.kind === 'election') navigation.navigate('ElectionDetail', { electionId: item.id });
    else if (item.kind === 'challenge') navigation.navigate('ChallengeDetail', { challengeId: item.id });
    else if (item.kind === 'stokvel') navigation.navigate('FundingRequestDetail', { requestId: item.id });
  };

  const renderItem = (item: BallotItem) => {
    if (item.kind === 'poll') {
      return <PollCard key={`poll-${item.id}`} pollId={item.id} initial={item.poll} navigation={navigation} />;
    }
    const kind = KIND[item.kind];
    return (
      <View key={`${item.kind}-${item.id}`} style={styles.card}>
        <View style={styles.kindRow}>
          <Ionicons name={kind.icon} size={15} color={kind.color} />
          <Text style={[styles.kind, { color: kind.color }]}>{kind.label}</Text>
        </View>
        <Text style={styles.title}>{item.title}</Text>
        <Text style={styles.sub}>
          {[item.context, item.detail, closesLabel(item.closesAt)].filter(Boolean).join(' · ')}
        </Text>

        {answered[item.id] ? (
          <Text style={styles.sub}>✓ {answered[item.id]}</Text>
        ) : item.kind === 'live' ? (
          <View style={styles.row}>
            {(item.options ?? []).map((option, i) => (
              <Pressable
                key={i}
                style={styles.chip}
                accessibilityRole="button"
                disabled={busy === item.id}
                onPress={() => answer(item, `/live/poll/${item.id}/vote`, { optionIndex: i }, `You voted ${option}`)}
              >
                <Text style={styles.chipText}>{option}</Text>
              </Pressable>
            ))}
          </View>
        ) : item.kind === 'stokvel' ? (
          <>
            <View style={styles.row}>
              <Pressable style={[styles.button, { backgroundColor: '#16A34A' }]} disabled={busy === item.id} onPress={() => decide(item, 'APPROVE')} accessibilityRole="button">
                <Text style={styles.buttonText}>Approve</Text>
              </Pressable>
              <Pressable style={[styles.button, { backgroundColor: '#DC2626' }]} disabled={busy === item.id} onPress={() => decide(item, 'REJECT')} accessibilityRole="button">
                <Text style={styles.buttonText}>Reject</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => openItem(item)} accessibilityRole="button">
              <Text style={[styles.sub, { textAlign: 'center' }]}>See the request</Text>
            </Pressable>
          </>
        ) : (
          <Pressable style={styles.button} onPress={() => openItem(item)} accessibilityRole="button">
            <Text style={styles.buttonText}>{item.kind === 'challenge' ? 'Rate the entries' : 'Open ballot'}</Text>
          </Pressable>
        )}
      </View>
    );
  };

  const empty = (icon: keyof typeof Ionicons.glyphMap, text: string) => (
    <View style={styles.empty}>
      <Ionicons name={icon} size={44} color={COLORS.textMuted} />
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );

  const waiting = inbox?.pending.length ?? 0;
  // A poll of yours you haven't voted on is already under "To vote".
  const decided = inbox?.polls.filter((p) => p.closed || p.myChoices) ?? [];

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <SessionHeaderActions
          navigation={navigation}
          session={{ id: 'voting', label: 'Ballot', icon: 'checkmark-done-circle', gradient: GRADIENTS.aurora, route: { name: 'Main', params: { screen: 'Life', params: { screen: 'VotingHome' } } } }}
        />
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Ballot</Text>
          <Text style={styles.headerSub}>Every vote in Guranda</Text>
        </View>
      </View>

      <View style={styles.actions}>
        <Pressable style={[styles.action, styles.actionMain]} onPress={() => navigation.navigate('CreatePoll')} accessibilityRole="button">
          <Ionicons name="stats-chart" size={16} color="#fff" />
          <Text style={[styles.actionText, { color: '#fff' }]}>New poll</Text>
        </Pressable>
        <Pressable style={styles.action} onPress={() => (groups.length ? setTab('groups') : navigation.navigate('CreateStructure'))} accessibilityRole="button">
          <Ionicons name="shield-checkmark" size={16} color={COLORS.primary} />
          <Text style={styles.actionText}>Run an election</Text>
        </Pressable>
      </View>

      <View style={styles.tabs} accessibilityRole="tablist">
        {([['vote', waiting ? `To vote (${waiting})` : 'To vote'], ['results', 'Results'], ['groups', 'Groups']] as [Tab, string][]).map(([id, label]) => (
          <Pressable key={id} style={[styles.tab, tab === id && styles.tabOn]} onPress={() => setTab(id)} accessibilityRole="tab" accessibilityState={{ selected: tab === id }}>
            <Text style={[styles.tabText, tab === id && styles.tabTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={COLORS.primary} />}
      >
        {error ? <Text style={styles.error}>{error}</Text> : null}

        {!inbox && !error ? <ActivityIndicator color={COLORS.primary} style={{ marginTop: 40 }} /> : null}

        {inbox && tab === 'vote'
          ? inbox.pending.length
            ? inbox.pending.map(renderItem)
            : empty('checkmark-done-circle-outline', 'Nothing is waiting for your vote.\nStart a poll, or post one in any chat from the + button.')
          : null}

        {inbox && tab === 'results' ? (
          decided.length || inbox.elections.length ? (
            <>
              {inbox.elections.map((item) => (
                <Pressable key={item.id} style={styles.card} onPress={() => openItem(item)} accessibilityRole="button">
                  <View style={styles.kindRow}>
                    <Ionicons name={KIND.election.icon} size={15} color={KIND.election.color} />
                    <Text style={[styles.kind, { color: KIND.election.color }]}>{KIND.election.label}</Text>
                  </View>
                  <Text style={styles.title}>{item.title}</Text>
                  <Text style={styles.sub}>{item.context} · {item.detail}</Text>
                </Pressable>
              ))}
              {decided.map((p) => <PollCard key={p.id} pollId={p.id} initial={p} navigation={navigation} />)}
            </>
          ) : (
            empty('bar-chart-outline', 'Results of the votes you take part in show up here.')
          )
        ) : null}

        {inbox && tab === 'groups' ? (
          <>
            <Text style={styles.sub}>
              Formal elections for an HOA, board, union, club or student body: a voter roll, a biometric check-in and an XRPL receipt for every vote.
            </Text>
            {groups.map((s: any) => {
              const open = (s.elections || []).filter((e: any) => e.status === 'OPEN').length;
              return (
                <Pressable key={s.id} style={styles.group} onPress={() => navigation.navigate('StructureDetail', { structureId: s.id })} accessibilityRole="button">
                  <View style={styles.groupIcon}>
                    <Ionicons name={STRUCTURE_ICONS[s.type] || 'business'} size={20} color={COLORS.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.title} numberOfLines={1}>{s.name}</Text>
                    <Text style={styles.sub} numberOfLines={1}>
                      {[`${s._count?.members ?? 0} on roll`, s.myRole === 'ADMIN' ? 'You run it' : '', open ? `${open} open` : ''].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
                </Pressable>
              );
            })}
            <Pressable style={styles.button} onPress={() => navigation.navigate('CreateStructure')} accessibilityRole="button">
              <Text style={styles.buttonText}>Create a group</Text>
            </Pressable>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
