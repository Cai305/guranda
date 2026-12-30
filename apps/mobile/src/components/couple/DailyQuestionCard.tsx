import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { Couple, RelationshipOverview, personName, relationshipApi } from '../../data/relationshipApi';

/** Today's question. Each answer stays hidden until both of them have given one. */
export default function DailyQuestionCard({ couple, onChange }: { couple: Couple; onChange: (next: RelationshipOverview) => void }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const { question, myAnswer, partnerAnswered, partnerAnswer } = couple.daily;
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const name = personName(couple.partner);
  const revealed = !!myAnswer && partnerAnswer !== null;
  const writing = !myAnswer || (editing && !revealed);

  const save = async () => {
    const answer = draft.trim();
    if (!answer || saving) return;
    setSaving(true);
    try {
      onChange(await relationshipApi.answerDaily(answer));
      setDraft('');
      setEditing(false);
    } catch (e: any) {
      Alert.alert('Not sent', e.message);
    } finally {
      setSaving(false);
    }
  };

  const styles = useThemedStyles(({ COLORS, RADIUS, SPACING }) => ({
    card: {
      backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder,
      borderRadius: RADIUS.lg, padding: SPACING.lg, marginBottom: SPACING.lg,
    },
    kickerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    kicker: { color: '#F43F5E', fontSize: 12, fontWeight: '800' },
    question: { color: COLORS.text, fontSize: 18, fontWeight: '700', lineHeight: 25, marginTop: 8, marginBottom: SPACING.md },
    note: { color: COLORS.textMuted, fontSize: 13, lineHeight: 18, marginBottom: SPACING.sm },
    input: {
      backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.glassBorder, borderRadius: RADIUS.md,
      padding: SPACING.md, color: COLORS.text, fontSize: 15, minHeight: 72, textAlignVertical: 'top',
    },
    send: { marginTop: SPACING.sm, backgroundColor: '#F43F5E', borderRadius: RADIUS.pill, paddingVertical: 12, alignItems: 'center' },
    sendOff: { opacity: 0.45 },
    sendText: { color: '#fff', fontWeight: '800', fontSize: 14 },
    answer: { borderRadius: RADIUS.md, padding: SPACING.md, marginTop: SPACING.sm, backgroundColor: COLORS.surface },
    answerTheirs: { backgroundColor: 'rgba(244,63,94,0.14)' },
    who: { color: COLORS.textMuted, fontSize: 12, fontWeight: '700', marginBottom: 2 },
    answerText: { color: COLORS.text, fontSize: 15, lineHeight: 21 },
    edit: { alignSelf: 'flex-start', paddingVertical: SPACING.sm },
    editText: { color: '#F43F5E', fontWeight: '700', fontSize: 13 },
  }));

  return (
    <View style={styles.card}>
      <View style={styles.kickerRow}>
        <Ionicons name="chatbubble-ellipses" size={14} color="#F43F5E" />
        <Text style={styles.kicker}>Today's question</Text>
      </View>
      <Text style={styles.question}>{question}</Text>

      {writing ? (
        <>
          {partnerAnswered && !myAnswer && (
            <Text style={styles.note}>{name} has answered. Send yours to see it.</Text>
          )}
          <TextInput
            style={styles.input}
            value={draft}
            onChangeText={setDraft}
            placeholder="Your answer"
            placeholderTextColor={COLORS.textMuted}
            multiline
            maxLength={500}
            accessibilityLabel="Your answer to today's question"
          />
          <TouchableOpacity style={[styles.send, (!draft.trim() || saving) && styles.sendOff]} onPress={save} disabled={!draft.trim() || saving}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.sendText}>Share answer</Text>}
          </TouchableOpacity>
        </>
      ) : (
        <Animated.View entering={FadeIn.duration(220)}>
          <View style={styles.answer}>
            <Text style={styles.who}>You</Text>
            <Text style={styles.answerText}>{myAnswer}</Text>
          </View>
          {revealed ? (
            <View style={[styles.answer, styles.answerTheirs]}>
              <Text style={styles.who}>{name}</Text>
              <Text style={styles.answerText}>{partnerAnswer}</Text>
            </View>
          ) : (
            <>
              <Text style={[styles.note, { marginTop: 10, marginBottom: 0 }]}>Waiting for {name}. Neither of you sees the other's answer early.</Text>
              <TouchableOpacity style={styles.edit} onPress={() => { setDraft(myAnswer ?? ''); setEditing(true); }}>
                <Text style={styles.editText}>Change my answer</Text>
              </TouchableOpacity>
            </>
          )}
        </Animated.View>
      )}
    </View>
  );
}
