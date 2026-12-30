// Voting wherever you are: in a chat, in the assistant's answer or in Ballot.
// A card holds only an id and loads what this person is allowed to see.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSocket } from '../../context/SocketContext';
import { useTheme } from '../../context/ThemeContext';
import { ballotRequest, closesLabel, openBallot, PollView } from '../../screens/voting/ballotApi';

const parse = (content: string | null | undefined, tag: string): any => {
  if (!content?.startsWith('{') || !content.includes(tag)) return null;
  try {
    const card = JSON.parse(content);
    return card[tag] ? card : null;
  } catch {
    return null;
  }
};

export const decodePollCard = (content?: string | null): { pollId: string; question: string } | null => {
  const card = parse(content, '__pollCard');
  return typeof card?.pollId === 'string' ? card : null;
};
export const decodeElectionCard = (content?: string | null): { electionId: string; title: string; groupName: string } | null => {
  const card = parse(content, '__electionCard');
  return typeof card?.electionId === 'string' ? card : null;
};
export interface PollDraft {
  question: string;
  options: string[];
  multiple?: boolean;
}
/** Only the server can post as the AI, so a typed-in one is just text. */
export const decodePollDraftCard = (content: string | null | undefined, fromAi: boolean): PollDraft | null => {
  const card = fromAi ? parse(content, '__pollDraftCard') : null;
  return Array.isArray(card?.options) ? card : null;
};

interface PollCardProps {
  pollId: string;
  /** Shown while it loads. */
  question?: string;
  initial?: PollView;
  navigation?: any;
  width?: number;
  onVoted?: (poll: PollView) => void;
}

export function PollCard({ pollId, question, initial, navigation, width, onVoted }: PollCardProps) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const { socket } = useSocket();
  const [poll, setPoll] = useState<PollView | null>(initial ?? null);
  const [picked, setPicked] = useState<number[]>(initial?.myChoices ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const show = useCallback((next: PollView) => {
    setPoll(next);
    setPicked(next.myChoices ?? []);
  }, []);

  const load = useCallback(() => {
    ballotRequest<PollView>(`/voting/polls/${pollId}`)
      .then((next) => { show(next); setError(''); })
      .catch((e) => { setPoll(null); setError(e.message); });
  }, [pollId, show]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!socket) return;
    const changed = (event: { pollId?: string }) => { if (event?.pollId === pollId) load(); };
    socket.on('poll_updated', changed);
    return () => { socket.off('poll_updated', changed); };
  }, [socket, pollId, load]);

  const send = async (choices: number[]) => {
    setBusy(true);
    setError('');
    try {
      const next = await ballotRequest<PollView>(`/voting/polls/${pollId}/vote`, { choices });
      show(next);
      onVoted?.(next);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const press = (index: number) => {
    if (!poll || poll.closed || busy) return;
    if (poll.multiple) {
      setPicked((p) => (p.includes(index) ? p.filter((i) => i !== index) : [...p, index]));
    } else if (!(poll.myChoices ?? []).includes(index)) {
      setPicked([index]);
      void send([index]);
    }
  };

  const box = [s.card, { backgroundColor: COLORS.surface, borderColor: COLORS.border }, width ? { width, maxWidth: '100%' as const } : null];

  if (!poll) {
    return (
      <View style={box}>
        {question ? <Text style={[s.question, { color: COLORS.text }]}>{question}</Text> : null}
        {error ? <Text style={[s.meta, { color: COLORS.textMuted }]}>{error}</Text> : <ActivityIndicator color={COLORS.primary} />}
      </View>
    );
  }

  const changedPick = poll.multiple && [...picked].sort().join() !== [...(poll.myChoices ?? [])].sort().join();
  const meta = [
    `${poll.totalVoters} voted`,
    poll.anonymous ? 'Anonymous' : '',
    closesLabel(poll.closesAt, poll.closed),
  ].filter(Boolean).join(' · ');

  return (
    <View style={box}>
      <Pressable
        disabled={!navigation}
        onPress={() => navigation.navigate('PollDetail', { pollId })}
        accessibilityRole="button"
        accessibilityLabel={`Open poll ${poll.question}`}
        style={s.head}
      >
        <Ionicons name="stats-chart" size={15} color={COLORS.primary} />
        <Text style={[s.kind, { color: COLORS.primary }]}>{poll.multiple ? 'POLL · PICK ANY' : 'POLL'}</Text>
        {navigation ? <Ionicons name="chevron-forward" size={15} color={COLORS.textMuted} style={s.open} /> : null}
      </Pressable>
      <Text style={[s.question, { color: COLORS.text }]}>{poll.question}</Text>

      {poll.options.map((option, i) => {
        const on = picked.includes(i);
        const share = poll.resultsVisible && poll.totalVoters ? (option.count ?? 0) / poll.totalVoters : 0;
        return (
          <Pressable
            key={i}
            onPress={() => press(i)}
            disabled={poll.closed || busy}
            accessibilityRole={poll.multiple ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: on }}
            accessibilityLabel={option.text}
            style={({ pressed }) => [s.option, { borderColor: on ? COLORS.primary : COLORS.border }, pressed && s.pressed]}
          >
            <View style={[s.fill, { width: `${Math.round(share * 100)}%`, backgroundColor: `${COLORS.primary}${on ? '40' : '1F'}` }]} />
            <Ionicons
              name={on ? (poll.multiple ? 'checkbox' : 'checkmark-circle') : poll.multiple ? 'square-outline' : 'ellipse-outline'}
              size={18}
              color={on ? COLORS.primary : COLORS.textMuted}
            />
            <View style={s.optionText}>
              <Text style={[s.option1, { color: COLORS.text }]}>{option.text}</Text>
              {option.voters?.length ? (
                <Text numberOfLines={1} style={[s.voters, { color: COLORS.textMuted }]}>{option.voters.join(', ')}</Text>
              ) : null}
            </View>
            {poll.resultsVisible ? <Text style={[s.count, { color: COLORS.text }]}>{option.count}</Text> : null}
          </Pressable>
        );
      })}

      {changedPick && picked.length > 0 && !poll.closed ? (
        <Pressable onPress={() => send(picked)} disabled={busy} accessibilityRole="button" style={[s.button, { backgroundColor: COLORS.primary }]}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.buttonText}>Vote</Text>}
        </Pressable>
      ) : null}
      {error ? <Text style={[s.meta, { color: COLORS.error }]}>{error}</Text> : null}
      <Text style={[s.meta, { color: COLORS.textMuted }]}>{meta}</Text>
    </View>
  );
}

/** A poll @ai worded. Anyone in the chat can start it; until then nothing exists. */
export function PollDraftCard({ draft, chatId, width }: { draft: PollDraft; chatId: string; width?: number }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const [state, setState] = useState<'idle' | 'busy' | 'started'>('idle');
  const [error, setError] = useState('');

  const start = async () => {
    setState('busy');
    setError('');
    try {
      await ballotRequest('/voting/polls', { question: draft.question, options: draft.options, multiple: !!draft.multiple, chatId });
      setState('started');
    } catch (e: any) {
      setError(e.message);
      setState('idle');
    }
  };

  return (
    <View style={[s.card, { backgroundColor: COLORS.surface, borderColor: COLORS.border }, width ? { width } : null]}>
      <View style={s.head}>
        <Ionicons name="stats-chart-outline" size={15} color={COLORS.textMuted} />
        <Text style={[s.kind, { color: COLORS.textMuted }]}>POLL DRAFT</Text>
      </View>
      <Text style={[s.question, { color: COLORS.text }]}>{draft.question}</Text>
      {draft.options.map((o, i) => (
        <Text key={i} style={[s.draftLine, { color: COLORS.text }]}>• {o}</Text>
      ))}
      <Pressable
        onPress={start}
        disabled={state !== 'idle'}
        accessibilityRole="button"
        style={[s.button, { backgroundColor: state === 'started' ? COLORS.surfaceElevated : COLORS.primary }]}
      >
        {state === 'busy' ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={[s.buttonText, state === 'started' && { color: COLORS.textMuted }]}>
            {state === 'started' ? 'Started' : 'Start this poll'}
          </Text>
        )}
      </Pressable>
      {error ? <Text style={[s.meta, { color: COLORS.error }]}>{error}</Text> : null}
    </View>
  );
}

export function ElectionChatCard({ title, groupName, electionId, navigation, width }: { title: string; groupName: string; electionId: string; navigation: any; width?: number }) {
  // Back from the ballot returns to the chat it was opened from.
  const { theme } = useTheme();
  const { COLORS } = theme;
  return (
    <View style={[s.card, { backgroundColor: COLORS.surface, borderColor: COLORS.border }, width ? { width } : null]}>
      <View style={s.head}>
        <Ionicons name="checkmark-done-circle" size={15} color={COLORS.primary} />
        <Text style={[s.kind, { color: COLORS.primary }]}>ELECTION</Text>
      </View>
      <Text style={[s.question, { color: COLORS.text }]}>{title}</Text>
      {groupName ? <Text style={[s.meta, { color: COLORS.textMuted }]}>{groupName}</Text> : null}
      <Pressable
        onPress={() => openBallot(navigation, 'ElectionDetail', { electionId, fromChat: true })}
        accessibilityRole="button"
        style={[s.button, { backgroundColor: COLORS.primary }]}
      >
        <Text style={s.buttonText}>Open ballot</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: 1, padding: 12, gap: 8, alignSelf: 'stretch' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kind: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  open: { marginLeft: 'auto' },
  question: { fontSize: 15, fontWeight: '700', lineHeight: 20 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 9, minHeight: 42, overflow: 'hidden' },
  pressed: { opacity: 0.75 },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  optionText: { flex: 1 },
  option1: { fontSize: 14, fontWeight: '600' },
  voters: { fontSize: 11, marginTop: 1 },
  count: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  button: { borderRadius: 999, paddingVertical: 10, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  draftLine: { fontSize: 13, lineHeight: 19 },
  meta: { fontSize: 11 },
});
