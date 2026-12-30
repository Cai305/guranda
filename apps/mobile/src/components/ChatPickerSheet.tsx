// Choose one of your chats to send something to. Locked and hidden chats are
// left out by the server.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Sheet from './Sheet';
import { useTheme } from '../context/ThemeContext';
import { fetchApi } from '../utils/api';

export interface PickedChat {
  id: string;
  name: string;
}

interface Props {
  visible: boolean;
  title: string;
  onClose: () => void;
  onPick: (chat: PickedChat) => void;
}

export default function ChatPickerSheet({ visible, title, onClose, onPick }: Props) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const [chats, setChats] = useState<any[] | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!visible) return;
    setQuery('');
    fetchApi('/chats', { headers: { 'Cache-Control': 'no-cache' } })
      .then((r) => r.json())
      .then((list) => setChats(Array.isArray(list) ? list.filter((c) => c.type === 'DIRECT' || c.type === 'GROUP') : []))
      .catch(() => setChats([]));
  }, [visible]);

  const shown = (chats ?? []).filter((c) => (c.name ?? '').toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <Sheet visible={visible} onClose={onClose} disableDrag style={{ paddingTop: 16 }}>
      <Text style={[s.title, { color: COLORS.text }]}>{title}</Text>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search chats"
        placeholderTextColor={COLORS.textMuted}
        style={[s.search, { color: COLORS.text, borderColor: COLORS.border }]}
      />
      <ScrollView style={s.list} keyboardShouldPersistTaps="handled">
        {chats === null ? (
          <ActivityIndicator color={COLORS.primary} style={s.state} />
        ) : !shown.length ? (
          <Text style={[s.state, { color: COLORS.textMuted }]}>{chats.length ? 'No chat matches.' : 'You have no chats yet.'}</Text>
        ) : (
          shown.map((chat) => (
            <Pressable
              key={chat.id}
              accessibilityRole="button"
              onPress={() => onPick({ id: chat.id, name: chat.name || 'Chat' })}
              style={({ pressed }) => [s.row, pressed && { backgroundColor: COLORS.surfaceElevated }]}
            >
              <Image source={{ uri: chat.avatarUrl || `https://api.dicebear.com/7.x/avataaars/png?seed=${chat.name || chat.id}` }} style={s.avatar} />
              <Text numberOfLines={1} style={[s.name, { color: COLORS.text }]}>{chat.name || 'Chat'}</Text>
              <Ionicons name="send-outline" size={18} color={COLORS.textMuted} />
            </Pressable>
          ))
        )}
      </ScrollView>
    </Sheet>
  );
}

const s = StyleSheet.create({
  title: { fontSize: 17, fontWeight: '800', paddingHorizontal: 16, marginBottom: 10 },
  search: { marginHorizontal: 16, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 6 },
  list: { maxHeight: 340 },
  state: { textAlign: 'center', paddingVertical: 28 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  name: { flex: 1, fontSize: 15, fontWeight: '600' },
});
