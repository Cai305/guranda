// One poll: vote, see who voted, and run it if you started it.
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import ChatPickerSheet, { PickedChat } from '../../components/ChatPickerSheet';
import { PollCard } from '../../components/cards/BallotCards';
import { ballotRequest, PollView } from './ballotApi';

export default function PollScreen({ route, navigation }: any) {
  const { pollId } = route.params;
  const { theme } = useTheme();
  const { COLORS } = theme;
  const styles = useThemedStyles(({ COLORS, TYPOGRAPHY, SPACING }) => ({
    container: { flex: 1, backgroundColor: COLORS.background },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.lg, paddingVertical: 12 },
    headerTitle: { ...TYPOGRAPHY.h2, flex: 1, textAlign: 'center' },
    body: { padding: SPACING.lg, gap: 14 },
    hint: { color: COLORS.textMuted, fontSize: 12 },
    button: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 999, padding: 13, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
    buttonText: { color: COLORS.text, fontSize: 14, fontWeight: '700' },
  }));

  const [poll, setPoll] = useState<PollView | null>(null);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(false);
  const [notice, setNotice] = useState('');
  // Remounts the card so it shows the poll as it now is.
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    try {
      setPoll(await ballotRequest<PollView>(`/voting/polls/${pollId}`));
      setError('');
    } catch (e: any) {
      setPoll(null);
      setError(e.message);
    }
    setVersion((v) => v + 1);
  }, [pollId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const run = async (action: () => Promise<unknown>, after: () => void) => {
    setError('');
    setNotice('');
    try {
      await action();
      after();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const close = () =>
    Alert.alert('Close this poll?', 'Nobody can vote after this, and voters are told the result.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Close poll', onPress: () => run(() => ballotRequest(`/voting/polls/${pollId}/close`, {}), load) },
    ]);

  const remove = () =>
    Alert.alert('Delete this poll?', 'The poll and its votes are removed for everyone. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => run(() => ballotRequest(`/voting/polls/${pollId}`, undefined, 'DELETE'), () => navigation.goBack()) },
    ]);

  const share = (chat: PickedChat) => {
    setPicking(false);
    run(() => ballotRequest(`/voting/polls/${pollId}/share`, { chatId: chat.id }), () => setNotice(`Posted in ${chat.name}`));
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10}>
          <Ionicons name="arrow-back" size={22} color={COLORS.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Poll</Text>
        <View style={{ width: 22 }} />
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        {poll ? <PollCard key={version} pollId={pollId} initial={poll} onVoted={setPoll} /> : null}
        {!poll && !error ? <ActivityIndicator color={COLORS.primary} /> : null}
        {poll ? (
          <Text style={styles.hint}>
            Started by {poll.mine ? 'you' : poll.creatorName}
            {poll.friends ? ' · open to friends' : ''}
            {!poll.resultsVisible ? ' · vote to see the count' : ''}
          </Text>
        ) : null}
        {error ? <Text style={[styles.hint, { color: COLORS.error }]}>{error}</Text> : null}
        {notice ? <Text style={styles.hint}>{notice}</Text> : null}

        {poll?.mine && !poll.closed ? (
          <>
            <Pressable style={styles.button} onPress={() => setPicking(true)} accessibilityRole="button">
              <Ionicons name="paper-plane-outline" size={17} color={COLORS.primary} />
              <Text style={styles.buttonText}>Post in a chat</Text>
            </Pressable>
            <Pressable style={styles.button} onPress={close} accessibilityRole="button">
              <Ionicons name="lock-closed-outline" size={17} color={COLORS.text} />
              <Text style={styles.buttonText}>Close poll</Text>
            </Pressable>
          </>
        ) : null}
        {poll?.mine ? (
          <Pressable style={styles.button} onPress={remove} accessibilityRole="button">
            <Ionicons name="trash-outline" size={17} color={COLORS.error} />
            <Text style={[styles.buttonText, { color: COLORS.error }]}>Delete poll</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <ChatPickerSheet visible={picking} title="Post the poll in" onClose={() => setPicking(false)} onPick={share} />
    </SafeAreaView>
  );
}
