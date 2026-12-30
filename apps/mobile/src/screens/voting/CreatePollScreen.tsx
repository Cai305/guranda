import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import ChatPickerSheet, { PickedChat } from '../../components/ChatPickerSheet';
import { ballotRequest, PollView } from './ballotApi';

const DURATIONS: [string, number | undefined][] = [['No limit', undefined], ['1 hour', 60], ['1 day', 1440], ['1 week', 10080]];

export default function CreatePollScreen({ route, navigation }: any) {
  // Opened from a chat's + menu, the poll goes back to that chat.
  const fromChat: PickedChat | null = route.params?.chatId ? { id: route.params.chatId, name: route.params.chatName || 'this chat' } : null;
  const { theme } = useTheme();
  const { COLORS } = theme;
  const styles = useThemedStyles(({ COLORS, TYPOGRAPHY, SPACING }) => ({
    container: { flex: 1, backgroundColor: COLORS.background },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.lg, paddingVertical: 12 },
    headerTitle: { ...TYPOGRAPHY.h2, flex: 1, textAlign: 'center' },
    body: { padding: SPACING.lg, gap: 10, paddingBottom: 32 },
    label: { color: COLORS.text, fontSize: 13, fontWeight: '700', marginTop: 8 },
    input: { backgroundColor: COLORS.surface, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, padding: 13, color: COLORS.text, fontSize: 14 },
    optionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    add: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 },
    addText: { color: COLORS.primary, fontSize: 13, fontWeight: '700' },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
    chipOn: { borderColor: COLORS.primary, backgroundColor: `${COLORS.primary}22` },
    chipText: { color: COLORS.textMuted, fontSize: 13, fontWeight: '700' },
    chipTextOn: { color: COLORS.text },
    toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
    toggleTitle: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
    hint: { color: COLORS.textMuted, fontSize: 12, lineHeight: 17 },
    error: { color: COLORS.error, fontSize: 13 },
    footer: { padding: SPACING.lg, borderTopWidth: 1, borderTopColor: COLORS.border },
    save: { backgroundColor: COLORS.primary, borderRadius: 999, padding: 15, alignItems: 'center' },
    saveOff: { opacity: 0.5 },
    saveText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  }));

  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [multiple, setMultiple] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [minutes, setMinutes] = useState<number | undefined>(undefined);
  const [chat, setChat] = useState<PickedChat | null>(fromChat);
  const [friends, setFriends] = useState(false);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const filled = options.map((o) => o.trim()).filter(Boolean);
  const ready = question.trim().length > 0 && filled.length >= 2 && (!!chat || friends);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const poll = await ballotRequest<PollView>('/voting/polls', {
        question: question.trim(),
        options: filled,
        multiple,
        anonymous,
        friends,
        closesInMinutes: minutes,
        chatId: chat?.id,
      });
      if (fromChat) navigation.goBack();
      else navigation.replace('PollDetail', { pollId: poll.id });
    } catch (e: any) {
      setError(e.message);
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10}>
          <Ionicons name="arrow-back" size={22} color={COLORS.text} />
        </Pressable>
        <Text style={styles.headerTitle}>New poll</Text>
        <View style={{ width: 22 }} />
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>Question</Text>
        <TextInput style={styles.input} value={question} onChangeText={setQuestion} placeholder="Where do we meet on Saturday?" placeholderTextColor={COLORS.textMuted} maxLength={200} />

        <Text style={styles.label}>Options</Text>
        {options.map((option, i) => (
          <View key={i} style={styles.optionRow}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              value={option}
              onChangeText={(text) => setOptions((all) => all.map((o, j) => (j === i ? text : o)))}
              placeholder={`Option ${i + 1}`}
              placeholderTextColor={COLORS.textMuted}
              maxLength={100}
            />
            {options.length > 2 ? (
              <Pressable onPress={() => setOptions((all) => all.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel={`Remove option ${i + 1}`} hitSlop={8}>
                <Ionicons name="close-circle" size={22} color={COLORS.textMuted} />
              </Pressable>
            ) : null}
          </View>
        ))}
        {options.length < 10 ? (
          <Pressable style={styles.add} onPress={() => setOptions((all) => [...all, ''])} accessibilityRole="button">
            <Ionicons name="add" size={16} color={COLORS.primary} />
            <Text style={styles.addText}>Add option</Text>
          </Pressable>
        ) : null}

        <Text style={styles.label}>Who votes</Text>
        {fromChat ? (
          <Text style={styles.hint}>Everyone in this chat.</Text>
        ) : (
          <>
            <View style={styles.chips}>
              <Pressable style={[styles.chip, !!chat && styles.chipOn]} onPress={() => (chat ? setChat(null) : setPicking(true))} accessibilityRole="button">
                <Text style={[styles.chipText, !!chat && styles.chipTextOn]}>{chat ? `${chat.name}  ✕` : 'Post in a chat'}</Text>
              </Pressable>
              <Pressable style={[styles.chip, friends && styles.chipOn]} onPress={() => setFriends((f) => !f)} accessibilityRole="checkbox" accessibilityState={{ checked: friends }}>
                <Text style={[styles.chipText, friends && styles.chipTextOn]}>My friends</Text>
              </Pressable>
            </View>
            <Text style={styles.hint}>Choose a chat, your friends, or both.</Text>
          </>
        )}

        <Text style={styles.label}>Voting closes</Text>
        <View style={styles.chips}>
          {DURATIONS.map(([label, value]) => (
            <Pressable key={label} style={[styles.chip, minutes === value && styles.chipOn]} onPress={() => setMinutes(value)} accessibilityRole="radio" accessibilityState={{ checked: minutes === value }}>
              <Text style={[styles.chipText, minutes === value && styles.chipTextOn]}>{label}</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.toggle}>
          <View style={{ flex: 1 }}>
            <Text style={styles.toggleTitle}>Pick more than one</Text>
          </View>
          <Switch value={multiple} onValueChange={setMultiple} />
        </View>
        <View style={styles.toggle}>
          <View style={{ flex: 1 }}>
            <Text style={styles.toggleTitle}>Anonymous</Text>
            <Text style={styles.hint}>Nobody sees who voted for what.</Text>
          </View>
          <Switch value={anonymous} onValueChange={setAnonymous} />
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </ScrollView>

      <View style={styles.footer}>
        <Pressable style={[styles.save, !ready && styles.saveOff]} onPress={save} disabled={!ready || saving} accessibilityRole="button">
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>Start poll</Text>}
        </Pressable>
      </View>

      <ChatPickerSheet visible={picking} title="Post the poll in" onClose={() => setPicking(false)} onPick={(c) => { setChat(c); setPicking(false); }} />
    </SafeAreaView>
  );
}
